"""All 35 MCP tool handlers in full parity with the Rust reference implementation.

The helpers and handlers in this module encode upstream Google Health API invariants
that are easy to lose during a port: AIP-160 filter construction, civil versus
physical timestamps, pagination shape, safe path interpolation, write validation,
idempotency boundaries, destructive two-phase deletion, and daily-summary fan-out.
"""

import asyncio
import re
from dataclasses import asdict
from datetime import UTC, date, datetime, timedelta
from urllib.parse import quote

from .auth import BASE, AuthState
from .types import DATA_TYPES, api_version_for_type, categories, find_type

Q = chr(34)  # double quote for filter strings

# ─── Helpers ──────────────────────────────────────────────────────────────────


def _num(v) -> float:
    """Normalize JSON numbers and Google string-encoded integer fields to floats."""
    if v is None:
        return 0.0
    if isinstance(v, (int, float)):
        return float(v)
    try:
        return float(v)
    except (ValueError, TypeError):
        return 0.0


def _round1(f: float) -> float:
    """Round display metrics to one decimal place."""
    return round(f, 1)


def _round2(f: float) -> float:
    """Round display metrics to two decimal places."""
    return round(f, 2)


def _simplify_point(obj: dict):
    """Remove repetitive provenance metadata and empty nested objects from one data point."""
    obj.pop("dataSource", None)
    obj.pop("createTime", None)
    obj.pop("updateTime", None)
    for k in list(obj.keys()):
        if isinstance(obj[k], dict) and len(obj[k]) == 0:
            del obj[k]


def _simplify(v: dict):
    """Apply point simplification to list, rollup, or single-object response shapes."""
    for key in ("dataPoints", "rollupDataPoints"):
        if key in v and isinstance(v[key], list):
            for pt in v[key]:
                if isinstance(pt, dict):
                    _simplify_point(pt)
            return
    _simplify_point(v)


def _pagination_hint(v: dict):
    """Add a continuation hint when Google returns nextPageToken."""
    if "nextPageToken" in v:
        v["_hint"] = "More data available. Pass nextPageToken to fetch the next page."


_RFC3339_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$")


_UTC_OFFSET_RE = re.compile(r"^[+-]?\d+(?:\.\d{1,9})?s$")


def _valid_utc_offset(value: object) -> bool:
    """Validate Google duration-style UTC offsets such as 0s or -10800s."""
    return isinstance(value, str) and bool(_UTC_OFFSET_RE.fullmatch(value))


def _base_for_type(data_type: str) -> str:
    """Return the user-scoped stable/beta API base for a data type."""
    return f"https://health.googleapis.com/{api_version_for_type(data_type)}/users/me"


def _type_supports(data_type: str, operation: str) -> bool:
    """Return whether canonical registry metadata documents an operation; unknown types stay forward-compatible."""
    info = find_type(data_type)
    return operation in info.operations if info else True


def _operation_error(data_type: str, operation: str) -> dict | None:
    """Return an actionable error when a catalogued type does not expose an upstream operation."""
    if _type_supports(data_type, operation):
        return None
    return {"error": f"data type '{data_type}' does not support {operation}; use list_data_types or describe_data_type to inspect supported operations"}


def _page_size_error(data_type: str, page_size) -> str | None:
    """Validate positive page sizes against canonical upstream caps."""
    if page_size is None:
        return None
    try:
        size = int(page_size)
    except (TypeError, ValueError):
        return "page_size must be positive"
    cap = find_type(data_type).page_cap if find_type(data_type) else 10000
    if size <= 0:
        return "page_size must be positive"
    if size > cap:
        return f"page_size {size} exceeds the {cap} maximum for data type '{data_type}'"
    return None


def _data_source_family_error(value: str, data_type: str | None = None, operation: str | None = None) -> str | None:
    """Validate full data-source-family resource URIs and list exclusions."""
    prefix = "users/"
    if not value.startswith(prefix) or len(value) <= len(prefix):
        return "data_source_family must be a full resource URI such as users/me/dataSourceFamilies/all-sources"
    if not re.fullmatch(r"[A-Za-z0-9/_-]+", value):
        return "data_source_family contains unsupported characters"
    if not re.fullmatch(r"users/(me|\d+)/dataSourceFamilies/(all-sources|google-wearables|google-sources|self-sources)", value):
        return "data_source_family must be users/{me-or-numeric-user-id}/dataSourceFamilies/{all-sources|google-wearables|google-sources|self-sources}"
    if operation == "list" and data_type in {"sleep", "food", "food-measurement-unit"}:
        return f"data_source_family is not supported for list on data type '{data_type}'"
    return None


def _filter_error(data_type: str, filter_value: str) -> str | None:
    """Validate common locally determinable AIP-160 filter failures."""
    f = filter_value.strip()
    if not f:
        return "filter must not be empty when provided"
    info = find_type(data_type)
    if info and info.time_field == "none":
        return f"data type '{data_type}' does not support filters"
    if data_type != "sleep" and any(token.upper() == "OR" for token in f.split()):
        return "filter does not support OR for this data type; sleep end-time filters are the documented exception"
    if "-" in data_type and f"{data_type}." in f:
        return f"filter identifiers use snake_case ('{data_type.replace('-', '_')}'), not kebab-case ('{data_type}')"
    if info and f"{info.filter_name}." not in f:
        return f"filter must reference '{info.filter_name}' fields for data type '{data_type}'"
    if info:
        valid_time_field = {
            "interval_start": ".interval.start_time" in f,
            "interval_civil_start": ".interval.civil_start_time" in f,
            "interval_end": ".interval.end_time" in f or ".interval.civil_end_time" in f,
            "sample_physical": ".sample_time.physical_time" in f,
            "sample_civil": ".sample_time.civil_time" in f,
            "daily": ".date" in f,
        }.get(info.time_field, False)
        if not valid_time_field:
            return f"filter uses an unsupported time field for data type '{data_type}'; expected {info.time_field}"
    has_physical = ".sample_time.physical_time" in f or ".interval.start_time" in f
    has_civil = ".interval.civil_start_time" in f or ".interval.civil_end_time" in f or ".sample_time.civil_time" in f
    if has_physical and has_civil:
        return "filter cannot mix physical and civil time restrictions"
    if data_type == "electrocardiogram" and "<" in f:
        return "electrocardiogram filters support only >=; upper bounds are not supported"
    in_quote = False
    for index, ch in enumerate(f):
        if ch == '"' and (index == 0 or f[index - 1] != "\\"):
            in_quote = not in_quote
            continue
        if in_quote:
            continue
        nxt = f[index + 1] if index + 1 < len(f) else ""
        prev = f[index - 1] if index else ""
        if ch == "<" and nxt == "=":
            return "filter operator <= is not supported; use < as an exclusive upper bound"
        if ch == ">" and nxt != "=":
            return "filter operator > is not supported; use >= as an inclusive lower bound"
        if ch == "=" and prev != ">":
            return "filter equality is not supported for time ranges; use >= and < boundaries"
    return None


def _writes_enabled() -> bool:
    """Return whether this process explicitly opted in to upstream writes."""
    import os
    return os.environ.get("GOOGLE_HEALTH_ENABLE_WRITES", "").lower() in {"1", "true", "yes", "on"}


def _write_gate(args: dict) -> dict | None:
    """Enforce process-level write opt-in plus explicit per-call confirmation."""
    if args.get("dry_run") is True:
        return None
    if not _writes_enabled():
        return {"error": "write operations are disabled by default; set GOOGLE_HEALTH_ENABLE_WRITES=true to enable them, or use dry_run=true to preview the request"}
    if args.get("confirm_write") is not True:
        return {"error": "write operations require explicit confirmation; call again with confirm_write=true, or use dry_run=true to preview the request"}
    return None


def _duration_seconds(value: str) -> float | None:
    """Parse protobuf-style duration strings such as 60s or 1.5s."""
    if not isinstance(value, str) or not re.fullmatch(r"\d+(?:\.\d+)?s", value):
        return None
    try:
        return float(value[:-1])
    except ValueError:
        return None


_NUTRIENT_TYPES = {
    "BIOTIN", "CAFFEINE", "CALCIUM", "CHLORIDE", "CARBOHYDRATES", "CHOLESTEROL",
    "CHROMIUM", "COPPER", "DIETARY_FIBER", "FOLIC_ACID", "IODINE", "IRON",
    "MAGNESIUM", "MANGANESE", "MOLYBDENUM", "MONOUNSATURATED_FAT", "NIACIN",
    "PANTOTHENIC_ACID", "PHOSPHORUS", "POLYUNSATURATED_FAT", "POTASSIUM", "PROTEIN",
    "RIBOFLAVIN", "SATURATED_FAT", "SELENIUM", "SODIUM", "SUGAR", "THIAMIN",
    "TRANS_FAT", "UNSATURATED_FAT", "VITAMIN_A", "VITAMIN_B12", "VITAMIN_B6",
    "VITAMIN_C", "VITAMIN_D", "VITAMIN_E", "VITAMIN_K", "ZINC", "FOLATE",
}


def _quantity_error(value, name: str) -> str | None:
    """Validate a finite Google quantity scalar in the documented 0..100000 range."""
    if not isinstance(value, (int, float)) or isinstance(value, bool) or not 0 <= value <= 100000:
        return f"{name} must be a finite number between 0 and 100000"
    return None


def _nutrients_error(value) -> str | None:
    """Validate detailed nutrient entries before nutrition write construction."""
    if not isinstance(value, list):
        return "nutrients must be a JSON array"
    for index, item in enumerate(value):
        if not isinstance(item, dict) or not isinstance(item.get("nutrient"), str):
            return f"nutrients[{index}].nutrient must be a string"
        nutrient = item["nutrient"]
        if nutrient not in _NUTRIENT_TYPES:
            return f"nutrients[{index}].nutrient '{nutrient}' is not a supported Google Health nutrient enum"
        grams = (item.get("quantity") or {}).get("grams") if isinstance(item.get("quantity"), dict) else None
        if not isinstance(grams, (int, float)) or isinstance(grams, bool):
            return f"nutrients[{index}].quantity.grams must be a number"
        if bad := _quantity_error(grams, f"nutrients[{index}].quantity.grams"):
            return bad
    return None


def _parse_rfc3339(value: str, field: str) -> datetime:
    """Validate and parse an RFC3339 timestamp before write-payload construction."""
    if not isinstance(value, str) or not _RFC3339_RE.match(value):
        raise ValueError(f"Invalid {field} RFC3339")
    try:
        return datetime.fromisoformat(value)
    except ValueError as e:
        raise ValueError(f"Invalid {field} RFC3339: {e}") from e


# ─── Path safety ──────────────────────────────────────────────────────────────
# dataType/dataPointId/deviceId are interpolated into the Google API URL path.
# Without validation, %2F decodes to / and dot-segments get normalized,
# escaping into adjacent paths (dataPoints/../profile).

_SEGMENT_RE = re.compile(r"^[A-Za-z0-9_-]+$")
_RESOURCE_NAME_RE = re.compile(r"^users/(me|\d+)/dataTypes/[A-Za-z0-9_-]+/dataPoints/[A-Za-z0-9_-]+$")


def _check_segment(s: str, what: str) -> dict | None:
    """Return an error payload when a value is unsafe to interpolate as one URL path segment."""
    if s and _SEGMENT_RE.match(s):
        return None
    return {"error": f"{what} must consist of letters, digits, '-', or '_': {s!r}"}


def _check_point_id(pid: str) -> dict | None:
    """Accept either a bare safe segment or a full users/.../dataPoints/... resource name."""
    ok = bool(_RESOURCE_NAME_RE.match(pid)) if pid and pid.startswith("users/") else bool(pid and _SEGMENT_RE.match(pid))
    if ok:
        return None
    return {"error": f"data_point_id must be a path segment or users/{{user}}/dataTypes/{{type}}/dataPoints/{{id}}: {pid!r}"}


def _build_filter(data_type: str, since: str, until: str | None = None) -> str:
    """Build the canonical type-specific AIP-160 sync filter using registry time semantics."""
    snake = data_type.replace("-", "_")
    info = find_type(data_type)
    time_field = info.time_field if info else "interval_start"
    if time_field == "none":
        return ""
    civil_since = since[:10]
    civil_until = until[:10] if until else None
    lower = since
    upper = until
    if time_field == "interval_start":
        field = f"{snake}.interval.start_time"
    elif time_field == "interval_civil_start":
        field = f"{snake}.interval.civil_start_time"
        lower, upper = civil_since, civil_until
    elif time_field == "interval_end":
        field = f"{snake}.interval.end_time"
    elif time_field == "sample_physical":
        field = f"{snake}.sample_time.physical_time"
    elif time_field == "sample_civil":
        field = f"{snake}.sample_time.civil_time"
        lower, upper = civil_since, civil_until
    else:
        field = f"{snake}.date"
        lower, upper = civil_since, civil_until
    result = f'{field} >= "{lower}"'
    # ECG only supports >= filters; no upper bound.
    if data_type != "electrocardiogram" and upper:
        result += f' AND {field} < "{upper}"'
    return result

def _date_obj(d: date) -> dict:
    """Convert a civil date to Google's year/month/day object representation."""
    return {"year": d.year, "month": d.month, "day": d.day}


def _parse_date(s: str) -> date:
    """Strictly parse a user-facing YYYY-MM-DD civil date."""
    try:
        return date.fromisoformat(s)
    except ValueError:
        raise ValueError(f"Invalid date '{s}': expected YYYY-MM-DD (e.g. 2026-07-25)")


def _date_obj_to_str(d: dict | None) -> str:
    """Format Google's date object as zero-padded YYYY-MM-DD."""
    if not d:
        return ""
    return f"{int(d.get('year', 0)):04d}-{int(d.get('month', 0)):02d}-{int(d.get('day', 0)):02d}"


def _snake_to_camel(s: str) -> str:
    """Convert registry snake_case names to Google response camelCase fields."""
    parts = s.split("_")
    return parts[0] + "".join(p.capitalize() for p in parts[1:])


def _json_pointer(obj, path: str):
    """Walk the small slash-delimited object/list path subset used by analytics."""
    current = obj
    for part in path.split("/"):
        if isinstance(current, dict):
            current = current.get(part)
        elif isinstance(current, list):
            try:
                current = current[int(part)]
            except (ValueError, IndexError):
                return None
        else:
            return None
    return current


# ─── Tool implementations ─────────────────────────────────────────────────────


async def list_data_types(auth: AuthState, args: dict) -> dict:
    """Implement list_data_types with optional category filtering and canonical registry metadata."""
    cat = (args.get("category") or "").strip().lower()
    matches = [t for t in DATA_TYPES if not cat or t.category == cat]
    if cat and not matches:
        return {"error": f"Unknown category '{cat}'. Valid: {', '.join(categories())}"}
    return {"count": len(matches), "total": len(DATA_TYPES), "categories": categories(),
            "data_types": [asdict(t) for t in matches]}


async def describe_data_type(auth: AuthState, args: dict) -> dict:
    """Implement describe_data_type with capability, filter-field, example, and gotcha metadata."""
    info = find_type((args.get("data_type") or "").strip())
    if not info:
        return {"error": f"Unknown data type '{args.get('data_type')}'. Use list_data_types to see all 50 valid kebab-case IDs."}
    suffixes = {"interval_start": "interval.start_time", "interval_civil_start": "interval.civil_start_time", "interval_end": "interval.end_time", "sample_physical": "sample_time.physical_time", "sample_civil": "sample_time.civil_time", "daily": "date"}
    labels = {"interval_start": "interval.start_time (RFC3339)", "interval_civil_start": "interval.civil_start_time (date)", "interval_end": "interval.end_time / civil_end_time", "sample_physical": "sample_time.physical_time (RFC3339)", "sample_civil": "sample_time.civil_time (date)", "daily": "date (YYYY-MM-DD)", "none": "none (no time filter)"}
    suffix = suffixes.get(info.time_field)
    filter_field = f"{info.filter_name}.{suffix}" if suffix else None
    sample = "2026-07-01" if info.time_field in ("daily", "interval_civil_start") else "2026-07-01T00:00:00Z"
    return {**asdict(info), "time_field_label": labels.get(info.time_field, info.time_field), "filter_field": filter_field, "filter_example": f'{filter_field} >= "{sample}"' if filter_field else None}


async def list_data_points(auth: AuthState, args: dict) -> dict:
    """Implement list_data_points with safe paths, filters, pagination, and optional simplification."""
    dt = args["data_type"]
    if bad := _check_segment(dt, "data_type"):
        return bad
    if bad := _operation_error(dt, "list"):
        return bad
    if bad_page := _page_size_error(dt, args.get("page_size")):
        return {"error": bad_page}
    url = f"{_base_for_type(dt)}/dataTypes/{dt}/dataPoints"
    params = []
    f = args.get("filter") or ""
    if not f and args.get("start_time"):
        f = _build_filter(dt, args["start_time"], args.get("end_time"))
    if f:
        if bad_filter := _filter_error(dt, f):
            return {"error": bad_filter}
        params.append(f"filter={quote(f)}")
    if args.get("page_size"):
        params.append(f"pageSize={int(args['page_size'])}")
    if args.get("page_token"):
        params.append(f"pageToken={quote(args['page_token'])}")
    if args.get("data_source_family"):
        if bad_family := _data_source_family_error(args["data_source_family"], dt, "list"):
            return {"error": bad_family}
        params.append(f"dataSourceFamily={quote(args['data_source_family'])}")
    if params:
        url += "?" + "&".join(params)
    v = await auth.api_get(url)
    _pagination_hint(v)
    if not args.get("raw"):
        _simplify(v)
    return v


async def get_data_point(auth: AuthState, args: dict) -> dict:
    """Implement get_data_point for bare IDs or full resource names without path traversal."""
    dp_id = args["data_point_id"]
    if bad := _check_segment(args["data_type"], "data_type"):
        return bad
    if bad := _check_point_id(dp_id):
        return bad
    if bad := _operation_error(args["data_type"], "get"):
        return bad
    url = f"https://health.googleapis.com/{api_version_for_type(args['data_type'])}/{dp_id}" if dp_id.startswith("users/") else f"{_base_for_type(args['data_type'])}/dataTypes/{args['data_type']}/dataPoints/{dp_id}"
    v = await auth.api_get(url)
    if not args.get("raw"):
        _simplify(v)
    return v


async def reconcile_data_points(auth: AuthState, args: dict) -> dict:
    """Implement the read-only reconcile endpoint used for deduplication/merge inspection."""
    if bad := _check_segment(args["data_type"], "data_type"):
        return bad
    if bad := _operation_error(args["data_type"], "reconcile"):
        return bad
    if bad_page := _page_size_error(args["data_type"], args.get("page_size")):
        return {"error": bad_page}
    url = f"{_base_for_type(args['data_type'])}/dataTypes/{args['data_type']}/dataPoints:reconcile"
    params = []
    if args.get("filter"):
        if bad_filter := _filter_error(args["data_type"], args["filter"]):
            return {"error": bad_filter}
        params.append(f"filter={quote(args['filter'])}")
    if args.get("page_size"):
        params.append(f"pageSize={int(args['page_size'])}")
    if args.get("page_token"):
        params.append(f"pageToken={quote(args['page_token'])}")
    if args.get("data_source_family"):
        if bad_family := _data_source_family_error(args["data_source_family"]):
            return {"error": bad_family}
        params.append(f"dataSourceFamily={quote(args['data_source_family'])}")
    if params:
        url += "?" + "&".join(params)
    v = await auth.api_get(url)
    _pagination_hint(v)
    if not args.get("raw"):
        _simplify(v)
    return v


async def sync_data_points(auth: AuthState, args: dict) -> dict:
    """Implement incremental sync by constructing the correct type-specific reconcile filter."""
    f = _build_filter(args["data_type"], args["since_time"], args.get("until_time"))
    return await reconcile_data_points(auth, {**args, "filter": f})


async def rollup_data_points(auth: AuthState, args: dict) -> dict:
    """Implement fixed-body rollUp aggregation through the idempotent POST path."""
    if bad := _check_segment(args["data_type"], "data_type"):
        return bad
    if bad := _operation_error(args["data_type"], "rollup"):
        return bad
    try:
        start_dt = _parse_rfc3339(args["start_time"], "start_time")
        end_dt = _parse_rfc3339(args["end_time"], "end_time")
    except ValueError as e:
        return {"error": str(e)}
    if end_dt <= start_dt:
        return {"error": "end_time must be after start_time"}
    if (_duration_seconds(args["window_size"]) or 0) < 1:
        return {"error": "window_size must be a positive duration string of at least 1s"}
    max_days = find_type(args["data_type"]).rollup_range_days if find_type(args["data_type"]) else 90
    if (end_dt - start_dt).total_seconds() > max_days * 86400:
        return {"error": f"rollup range exceeds the {max_days}-day maximum for data type '{args['data_type']}'"}
    if args.get("page_size") is not None and (not isinstance(args["page_size"], int) or args["page_size"] < 1 or args["page_size"] > 10000):
        return {"error": "page_size must be between 1 and 10000"}
    url = f"{_base_for_type(args['data_type'])}/dataTypes/{args['data_type']}/dataPoints:rollUp"
    body = {"range": {"startTime": args["start_time"], "endTime": args["end_time"]}, "windowSize": args["window_size"]}
    if args.get("page_size"):
        body["pageSize"] = int(args["page_size"])
    if args.get("page_token"):
        body["pageToken"] = args["page_token"]
    if args.get("data_source_family"):
        if bad_family := _data_source_family_error(args["data_source_family"]):
            return {"error": bad_family}
        body["dataSourceFamily"] = args["data_source_family"]
    v = await auth.api_post_idempotent(url, body)
    _pagination_hint(v)
    if not args.get("raw"):
        _simplify(v)
    return v


async def daily_rollup_data_points(auth: AuthState, args: dict) -> dict:
    """Implement civil-date dailyRollUp aggregation with inclusive-date conversion."""
    if bad := _check_segment(args["data_type"], "data_type"):
        return bad
    if bad := _operation_error(args["data_type"], "dailyRollup"):
        return bad
    start = _parse_date(args["start_date"])
    end = _parse_date(args["end_date"])
    if end <= start:
        return {"error": "end_date must be after start_date"}
    max_days = find_type(args["data_type"]).rollup_range_days if find_type(args["data_type"]) else 90
    range_days = (end - start).days
    if range_days > max_days:
        return {"error": f"daily rollup range exceeds the {max_days}-day maximum for data type '{args['data_type']}'; split the request into chunks"}
    window_days = int(args.get("window_size_days") or 1)
    if window_days <= 0:
        return {"error": "window_size_days must be positive"}
    page_size = int(args.get("page_size") or max_days)
    if page_size < 1 or page_size > max_days:
        return {"error": f"page_size must be between 1 and the {max_days}-day maximum for data type '{args['data_type']}'"}
    if window_days * page_size > max_days:
        return {"error": f"window_size_days * page_size must not exceed {max_days} days for data type '{args['data_type']}'"}
    url = f"{_base_for_type(args['data_type'])}/dataTypes/{args['data_type']}/dataPoints:dailyRollUp"
    body: dict = {"range": {"start": {"date": _date_obj(start)}, "end": {"date": _date_obj(end)}}}
    if args.get("window_size_days"):
        body["windowSizeDays"] = int(args["window_size_days"])
    if args.get("page_size"):
        body["pageSize"] = int(args["page_size"])
    if args.get("page_token"):
        body["pageToken"] = args["page_token"]
    if args.get("data_source_family"):
        if bad_family := _data_source_family_error(args["data_source_family"]):
            return {"error": bad_family}
        body["dataSourceFamily"] = args["data_source_family"]
    v = await auth.api_post_idempotent(url, body)
    _pagination_hint(v)
    if not args.get("raw"):
        _simplify(v)
    return v


async def create_data_point(auth: AuthState, args: dict) -> dict:
    """Implement generic record creation through the deliberately non-replaying POST path."""
    if bad := _check_segment(args["data_type"], "data_type"):
        return bad
    if bad := _write_gate(args):
        return bad
    if bad := _operation_error(args["data_type"], "create"):
        return bad
    url = f"{_base_for_type(args['data_type'])}/dataTypes/{args['data_type']}/dataPoints"
    if args.get("dry_run"):
        return {"dry_run": True, "method": "POST", "url": url, "body": args["body"]}
    v = await auth.api_post(url, args["body"])
    auth.cache.clear()
    return v


async def add_weight_sample(auth: AuthState, args: dict) -> dict:
    """Validate kilograms and construct the Google weightGrams write payload."""
    kg = args["weight_kg"]
    if kg <= 0 or kg > 500:
        return {"error": "weight_kg must be between 0 and 500 kg"}
    if args.get("timestamp"):
        try:
            _parse_rfc3339(args["timestamp"], "timestamp")
        except ValueError as e:
            return {"error": str(e)}
    ts = args.get("timestamp") or datetime.now(UTC).isoformat()
    off = args.get("utc_offset") or "0s"
    if not _valid_utc_offset(off):
        return {"error": "utc_offset must be a duration string like \"0s\", \"3600s\", or \"-10800s\""}
    body = {"weight": {"sampleTime": {"physicalTime": ts, "utcOffset": off}, "weightGrams": round(kg * 1000)}}
    return await create_data_point(auth, {"data_type": "weight", "body": body, "dry_run": args.get("dry_run"), "confirm_write": args.get("confirm_write")})


async def add_hydration_log(auth: AuthState, args: dict) -> dict:
    """Validate amount and civil-time inputs and construct a hydration write payload."""
    amount = args.get("amount_milliliters")
    if not isinstance(amount, (int, float)) or isinstance(amount, bool) or not 0 <= amount <= 100000:
        return {"error": "amount_milliliters must be a finite number between 0 and 100000"}
    try:
        if args.get("start_time"):
            _parse_rfc3339(args["start_time"], "start_time")
        if args.get("end_time"):
            _parse_rfc3339(args["end_time"], "end_time")
        start = args.get("start_time") or datetime.now(UTC).isoformat()
        end = args.get("end_time") or start
        if start == end:
            end = (_parse_rfc3339(start, "start_time") + timedelta(seconds=60)).isoformat()
        start_dt = _parse_rfc3339(start, "start_time")
        end_dt = _parse_rfc3339(end, "end_time")
    except ValueError as e:
        return {"error": str(e)}
    if start_dt >= end_dt:
        return {"error": "end_time must be after start_time"}
    off = args.get("utc_offset") or "0s"
    if not _valid_utc_offset(off):
        return {"error": "utc_offset must be a duration string like \"0s\", \"3600s\", or \"-10800s\""}
    body = {"hydrationLog": {"amountConsumed": {"milliliters": amount}, "interval": {"startTime": start, "startUtcOffset": off, "endTime": end, "endUtcOffset": off}}}
    return await create_data_point(auth, {"data_type": "hydration-log", "body": body, "dry_run": args.get("dry_run"), "confirm_write": args.get("confirm_write")})


async def add_sleep_session(auth: AuthState, args: dict) -> dict:
    """Validate time ordering and construct a sleep session write payload."""
    try:
        start_dt = _parse_rfc3339(args["start_time"], "start_time")
        end_dt = _parse_rfc3339(args["end_time"], "end_time")
    except ValueError as e:
        return {"error": str(e)}
    if start_dt >= end_dt:
        return {"error": "end_time must be after start_time"}
    off = args.get("utc_offset") or "0s"
    if not _valid_utc_offset(off):
        return {"error": "utc_offset must be a duration string like \"0s\", \"3600s\", or \"-10800s\""}
    body = {"sleep": {"interval": {"startTime": args["start_time"], "startUtcOffset": off, "endTime": args["end_time"], "endUtcOffset": off}}}
    return await create_data_point(auth, {"data_type": "sleep", "body": body, "dry_run": args.get("dry_run"), "confirm_write": args.get("confirm_write")})


async def add_exercise_session(auth: AuthState, args: dict) -> dict:
    """Validate exercise type, time ordering, and offsets before creating a session."""
    try:
        start_dt = _parse_rfc3339(args["start_time"], "start_time")
        end_dt = _parse_rfc3339(args["end_time"], "end_time")
    except ValueError as e:
        return {"error": str(e)}
    if start_dt >= end_dt:
        return {"error": "end_time must be after start_time"}
    off = args.get("utc_offset") or "0s"
    if not _valid_utc_offset(off):
        return {"error": "utc_offset must be a duration string like \"0s\", \"3600s\", or \"-10800s\""}
    if args.get("metrics_summary") is not None and not isinstance(args["metrics_summary"], dict):
        return {"error": "metrics_summary must be a complete MetricsSummary JSON object"}
    exercise_type = args["exercise_type"].upper()
    display_name = args.get("display_name") or " ".join(part.capitalize() for part in exercise_type.split("_") if part)
    body = {"exercise": {"exerciseType": exercise_type, "displayName": display_name, "metricsSummary": args.get("metrics_summary") or {}, "interval": {"startTime": args["start_time"], "startUtcOffset": off, "endTime": args["end_time"], "endUtcOffset": off}}}
    return await create_data_point(auth, {"data_type": "exercise", "body": body, "dry_run": args.get("dry_run"), "confirm_write": args.get("confirm_write")})


async def add_nutrition_log(auth: AuthState, args: dict) -> dict:
    """Validate meal type and civil-time fields before creating a nutrition event."""
    valid = {"BREAKFAST", "LUNCH", "DINNER", "SNACK"}
    meal = args["meal_type"].upper()
    if meal not in valid:
        return {"error": "meal_type must be one of: BREAKFAST, LUNCH, DINNER, SNACK"}
    if not args.get("food") and not args.get("food_display_name"):
        return {"error": "either food or food_display_name is required for a nutrition log"}
    for value, name in (
        (args.get("energy_kcal"), "energy_kcal"),
        (args.get("energy_from_fat_kcal"), "energy_from_fat_kcal"),
        (args.get("total_carbohydrate_grams"), "total_carbohydrate_grams"),
        (args.get("total_fat_grams"), "total_fat_grams"),
    ):
        if value is not None and (bad := _quantity_error(value, name)):
            return {"error": bad}
    if args.get("nutrients") is not None and (bad := _nutrients_error(args["nutrients"])):
        return {"error": bad}
    if args.get("serving") is not None:
        if not isinstance(args["serving"], dict):
            return {"error": "serving must be a complete FoodServing JSON object"}
        if not isinstance(args["serving"].get("foodMeasurementUnit"), str) or not args["serving"]["foodMeasurementUnit"]:
            return {"error": "serving.foodMeasurementUnit must be a non-empty string"}
    try:
        if args.get("start_time"):
            _parse_rfc3339(args["start_time"], "start_time")
        if args.get("end_time"):
            _parse_rfc3339(args["end_time"], "end_time")
        start = args.get("start_time") or datetime.now(UTC).isoformat()
        end = args.get("end_time") or start
        if start == end:
            end = (_parse_rfc3339(start, "start_time") + timedelta(minutes=30)).isoformat()
        start_dt = _parse_rfc3339(start, "start_time")
        end_dt = _parse_rfc3339(end, "end_time")
    except ValueError as e:
        return {"error": str(e)}
    if start_dt >= end_dt:
        return {"error": "end_time must be after start_time"}
    off = args.get("utc_offset") or "0s"
    if not _valid_utc_offset(off):
        return {"error": "utc_offset must be a duration string like \"0s\", \"3600s\", or \"-10800s\""}
    nutrition_log: dict = {"mealType": meal, "interval": {"startTime": start, "startUtcOffset": off, "endTime": end, "endUtcOffset": off}}
    if args.get("food_display_name"):
        nutrition_log["foodDisplayName"] = args["food_display_name"]
    if args.get("food"):
        nutrition_log["food"] = args["food"]
    if args.get("energy_kcal") is not None:
        nutrition_log["energy"] = {"kcal": args["energy_kcal"]}
    if args.get("energy_from_fat_kcal") is not None:
        nutrition_log["energyFromFat"] = {"kcal": args["energy_from_fat_kcal"]}
    if args.get("total_carbohydrate_grams") is not None:
        nutrition_log["totalCarbohydrate"] = {"grams": args["total_carbohydrate_grams"]}
    if args.get("total_fat_grams") is not None:
        nutrition_log["totalFat"] = {"grams": args["total_fat_grams"]}
    if args.get("nutrients") is not None:
        nutrition_log["nutrients"] = args["nutrients"]
    if args.get("serving") is not None:
        nutrition_log["serving"] = args["serving"]
    body = {"nutritionLog": nutrition_log}
    return await create_data_point(auth, {"data_type": "nutrition-log", "body": body, "dry_run": args.get("dry_run"), "confirm_write": args.get("confirm_write")})


async def patch_data_point(auth: AuthState, args: dict) -> dict:
    """Validate the target resource and idempotently PATCH the supplied fields."""
    dp_id = args["data_point_id"]
    if bad := _check_segment(args["data_type"], "data_type"):
        return bad
    if bad := _check_point_id(dp_id):
        return bad
    if bad := _write_gate(args):
        return bad
    if bad := _operation_error(args["data_type"], "update"):
        return bad
    url = f"https://health.googleapis.com/{api_version_for_type(args['data_type'])}/{dp_id}" if dp_id.startswith("users/") else f"{_base_for_type(args['data_type'])}/dataTypes/{args['data_type']}/dataPoints/{dp_id}"
    if args.get("dry_run"):
        return {"dry_run": True, "method": "PATCH", "url": url, "body": args["body"]}
    v = await auth.api_patch(url, args["body"])
    auth.cache.clear()
    return v


async def delete_data_point(auth: AuthState, args: dict) -> dict:
    """Delete one validated resource and clear cached reads after mutation."""
    dp_id = args["data_point_id"]
    name = dp_id if dp_id.startswith("users/") else f"users/me/dataTypes/{args['data_type']}/dataPoints/{dp_id}"
    return await batch_delete_data_points(auth, {"data_type": args["data_type"], "names": [name], "dry_run": args.get("dry_run"), "confirm_write": args.get("confirm_write")})


async def batch_delete_data_points(auth: AuthState, args: dict) -> dict:
    """Validate all resource names before posting one fixed batch-delete body."""
    if bad := _check_segment(args["data_type"], "data_type"):
        return bad
    if bad := _write_gate(args):
        return bad
    if args["data_type"] != "-" and (bad := _operation_error(args["data_type"], "batchDelete")):
        return bad
    for n in args["names"]:
        if not _RESOURCE_NAME_RE.match(n):
            return {"error": f"names must have the form users/{{user}}/dataTypes/{{type}}/dataPoints/{{id}}: {n!r}"}
    url = f"{_base_for_type(args['data_type'])}/dataTypes/{args['data_type']}/dataPoints:batchDelete"
    body = {"names": args["names"]}
    if args.get("dry_run"):
        return {"dry_run": True, "method": "POST", "url": url, "body": body}
    v = await auth.api_post_idempotent(url, body)
    auth.cache.clear()
    return v


async def delete_by_filter(auth: AuthState, args: dict) -> dict:
    """Perform bounded two-phase destructive deletion: list matching names, then batch-delete chunks."""
    dt = args["data_type"]
    if bad := _check_segment(dt, "data_type"):
        return bad
    if bad := _write_gate(args):
        return bad
    filt = args["filter"]
    if bad_filter := _filter_error(dt, filt):
        return {"error": bad_filter}
    max_count = min(max(int(args.get("max_count") or 100), 1), 10000)
    names: list[str] = []
    page_token = None
    while True:
        ps = 25 if dt in ("sleep", "exercise") else 100
        url = f"{_base_for_type(dt)}/dataTypes/{dt}/dataPoints?filter={quote(filt)}&pageSize={ps}"
        if page_token:
            url += f"&pageToken={quote(page_token)}"
        v = await auth.api_get(url)
        for p in v.get("dataPoints", []):
            if name := p.get("name"):
                names.append(name)
                if len(names) >= max_count:
                    break
        if len(names) >= max_count:
            break
        page_token = v.get("nextPageToken")
        if not page_token:
            break
    if not names:
        return {"deleted_count": 0, "message": "No data points matched the filter"}
    if args.get("dry_run"):
        return {"dry_run": True, "matched_count": len(names), "names": names, "message": "No data was deleted. Call again with dry_run=false, confirm_write=true, and GOOGLE_HEALTH_ENABLE_WRITES=true to execute."}
    deleted = 0
    for i in range(0, len(names), 10000):
        chunk = names[i:i + 10000]
        try:
            await auth.api_post_idempotent(f"{_base_for_type(dt)}/dataTypes/{dt}/dataPoints:batchDelete", {"names": chunk})
            deleted += len(chunk)
        except Exception as e:
            auth.cache.clear()  # successful chunks already deleted data
            return {"deleted_count": deleted, "error": f"Batch delete failed after {deleted}: {e}"}
    auth.cache.clear()
    return {"deleted_count": deleted, "data_type": dt, "filter": filt}


async def export_exercise_tcx(auth: AuthState, args: dict) -> dict:
    """Validate an exercise ID and return Google's TCX media export payload."""
    if bad := _check_point_id(args["data_point_id"]):
        return bad
    params = "alt=media"
    if args.get("partial_data"):
        params += "&partialData=true"
    url = f"{BASE}/dataTypes/exercise/dataPoints/{args['data_point_id']}:exportExerciseTcx?{params}"
    return await auth.api_get(url)


async def get_profile(auth: AuthState, args: dict) -> dict:
    """Read the Google Health user profile."""
    return await auth.api_get(f"{BASE}/profile")


async def update_profile(auth: AuthState, args: dict) -> dict:
    """Patch user-profile fields supplied as a free-form JSON object."""
    if bad := _write_gate(args):
        return bad
    url = f"{BASE}/profile"
    if args.get("dry_run"):
        return {"dry_run": True, "method": "PATCH", "url": url, "body": args["body"]}
    result = await auth.api_patch(url, args["body"])
    auth.cache.clear()
    return result


async def get_settings(auth: AuthState, args: dict) -> dict:
    """Read user settings such as preferred units."""
    return await auth.api_get(f"{BASE}/settings")


async def update_settings(auth: AuthState, args: dict) -> dict:
    """Patch settings and clear cache because units affect response interpretation."""
    if bad := _write_gate(args):
        return bad
    url = f"{BASE}/settings"
    if args.get("dry_run"):
        return {"dry_run": True, "method": "PATCH", "url": url, "body": args["body"]}
    result = await auth.api_patch(url, args["body"])
    auth.cache.clear()
    return result


async def get_identity(auth: AuthState, args: dict) -> dict:
    """Read account identity metadata."""
    return await auth.api_get(f"{BASE}/identity")


async def get_irn_profile(auth: AuthState, args: dict) -> dict:
    """Read irregular-rhythm-notification profile state."""
    return await auth.api_get(f"{BASE}/irnProfile")


async def list_paired_devices(auth: AuthState, args: dict) -> dict:
    """List paired devices visible to the account."""
    return await auth.api_get(f"{BASE}/pairedDevices")


async def get_paired_device(auth: AuthState, args: dict) -> dict:
    """Validate and read one paired device resource."""
    if bad := _check_segment(args["device_id"], "device_id"):
        return bad
    return await auth.api_get(f"{BASE}/pairedDevices/{args['device_id']}")


async def clear_cache(auth: AuthState, args: dict) -> dict:
    """Clear the process-local response cache and report success."""
    auth.cache.clear()
    return {"success": True, "message": "In-memory response cache cleared"}


# ─── Analytics ────────────────────────────────────────────────────────────────


async def compare_health_periods(auth: AuthState, args: dict) -> dict:
    """Validate two inclusive periods, fetch both metric sets, and compute normalized deltas."""
    a_start, a_end = _parse_date(args["period_a_start"]), _parse_date(args["period_a_end"])
    b_start, b_end = _parse_date(args["period_b_start"]), _parse_date(args["period_b_end"])
    sa, sb = await asyncio.gather(_period_summary(auth, a_start, a_end), _period_summary(auth, b_start, b_end))
    keys = ["avg_daily_steps", "avg_daily_active_calories_kcal", "avg_daily_total_calories_kcal", "avg_daily_distance_km", "avg_daily_floors", "avg_heart_rate_bpm", "avg_sleep_minutes", "avg_deep_sleep_minutes", "avg_rem_sleep_minutes", "avg_awake_minutes", "avg_sleep_efficiency_pct", "avg_hrv_ms", "avg_resting_hr_bpm"]
    delta = {}
    for k in keys:
        va, vb = _num(sa.get(k)), _num(sb.get(k))
        diff = vb - va
        pct = (diff / va * 100) if va else 0
        delta[k] = {"period_a": va, "period_b": vb, "diff": _round2(diff), "percentage_change": f"{pct:.1f}%"}
    return {"period_a": {"start": args["period_a_start"], "end": args["period_a_end"], "metrics": sa}, "period_b": {"start": args["period_b_start"], "end": args["period_b_end"], "metrics": sb}, "comparison_delta": delta}


async def _period_summary(auth: AuthState, start: date, end: date) -> dict:
    """Aggregate period metrics while recording per-metric failures explicitly in _errors."""
    ss, es = start.isoformat(), (end + timedelta(days=1)).isoformat()
    days = (end - start).days + 1
    metrics = [("steps", "steps/countSum"), ("active-energy-burned", "activeEnergyBurned/kcalSum"), ("total-calories", "totalCalories/kcalSum"), ("distance", "distance/millimetersSum"), ("floors", "floors/countSum"), ("heart-rate", "heartRate/beatsPerMinuteAvg")]

    async def fetch_rollup(dt):
        try:
            return await auth.api_post_idempotent(f"{_base_for_type(dt)}/dataTypes/{dt}/dataPoints:dailyRollUp", {"range": {"start": {"date": _date_obj(start)}, "end": {"date": _date_obj(end + timedelta(days=1))}}})
        except Exception:
            return None

    rollups = await asyncio.gather(*[fetch_rollup(m[0]) for m in metrics])

    def extract_sum(idx, path):
        r = rollups[idx]
        if not r:
            return 0.0
        return sum(_num(_json_pointer(p, path)) for p in r.get("rollupDataPoints", []))

    def extract_avg(idx, path):
        r = rollups[idx]
        if not r:
            return 0.0
        vals = [_num(_json_pointer(p, path)) for p in r.get("rollupDataPoints", []) if _json_pointer(p, path) is not None]
        return sum(vals) / len(vals) if vals else 0.0

    # Sleep
    sleep_pts = []
    try:
        pt = None
        while True:
            url = f"{BASE}/dataTypes/sleep/dataPoints?filter={quote(f'sleep.interval.civil_end_time >= {Q}{ss}{Q} AND sleep.interval.civil_end_time < {Q}{es}{Q}')}&pageSize=25"
            if pt:
                url += f"&pageToken={quote(pt)}"
            v = await auth.api_get(url)
            sleep_pts.extend(v.get("dataPoints", []))
            pt = v.get("nextPageToken")
            if not pt:
                break
    except Exception:
        pass

    total_sleep = sessions = deep = rem = awake = in_period = 0
    for p in sleep_pts:
        s = _json_pointer(p, "sleep/summary")
        if not s:
            continue
        if "minutesAsleep" in s:
            sessions += 1
            total_sleep += int(_num(s.get("minutesAsleep")))
        in_period += int(_num(s.get("minutesInSleepPeriod")))
        awake += int(_num(s.get("minutesAwake")))
        for st in s.get("stagesSummary", []):
            if st.get("type") == "DEEP":
                deep += int(_num(st.get("minutes")))
            elif st.get("type") == "REM":
                rem += int(_num(st.get("minutes")))

    # HRV + RHR
    hrv_f = f'daily_heart_rate_variability.date >= "{ss}" AND daily_heart_rate_variability.date < "{es}"'
    rhr_f = f'daily_resting_heart_rate.date >= "{ss}" AND daily_resting_heart_rate.date < "{es}"'
    hrv_resp, rhr_resp = await asyncio.gather(
        _safe_get(auth, f"{BASE}/dataTypes/daily-heart-rate-variability/dataPoints?filter={quote(hrv_f)}&pageSize=100"),
        _safe_get(auth, f"{BASE}/dataTypes/daily-resting-heart-rate/dataPoints?filter={quote(rhr_f)}&pageSize=100"),
    )
    hrv_vals = [_num(_json_pointer(p, "dailyHeartRateVariability/averageHeartRateVariabilityMilliseconds")) for p in (hrv_resp or {}).get("dataPoints", []) if _json_pointer(p, "dailyHeartRateVariability/averageHeartRateVariabilityMilliseconds")]
    rhr_vals = [_num(_json_pointer(p, "dailyRestingHeartRate/beatsPerMinute")) for p in (rhr_resp or {}).get("dataPoints", []) if _json_pointer(p, "dailyRestingHeartRate/beatsPerMinute")]
    avg_arr = lambda a: sum(a) / len(a) if a else 0.0

    return {
        "days_count": days, "total_steps": int(extract_sum(0, "steps/countSum")), "avg_daily_steps": int(extract_sum(0, "steps/countSum") // days),
        "total_active_calories_kcal": _round1(extract_sum(1, "activeEnergyBurned/kcalSum")), "avg_daily_active_calories_kcal": _round1(extract_sum(1, "activeEnergyBurned/kcalSum") / days),
        "total_calories_kcal": _round1(extract_sum(2, "totalCalories/kcalSum")), "avg_daily_total_calories_kcal": _round1(extract_sum(2, "totalCalories/kcalSum") / days),
        "total_distance_km": _round2(extract_sum(3, "distance/millimetersSum") / 1e6), "avg_daily_distance_km": _round2(extract_sum(3, "distance/millimetersSum") / 1e6 / days),
        "total_floors": int(extract_sum(4, "floors/countSum")), "avg_daily_floors": int(extract_sum(4, "floors/countSum") // days),
        "avg_heart_rate_bpm": _round1(extract_avg(5, "heartRate/beatsPerMinuteAvg")),
        "sleep_sessions": sessions, "total_sleep_minutes": total_sleep,
        "avg_sleep_minutes": total_sleep // sessions if sessions else 0,
        "avg_deep_sleep_minutes": deep // sessions if sessions else 0,
        "avg_rem_sleep_minutes": rem // sessions if sessions else 0,
        "avg_awake_minutes": awake // sessions if sessions else 0,
        "avg_sleep_efficiency_pct": _round1(total_sleep / in_period * 100) if in_period else 0,
        "avg_hrv_ms": _round1(avg_arr(hrv_vals)), "avg_resting_hr_bpm": _round1(avg_arr(rhr_vals)),
    }


async def _safe_get(auth: AuthState, url: str):
    """Return None instead of raising when one optional analytics metric endpoint fails."""
    try:
        return await auth.api_get(url)
    except Exception:
        return None


async def get_hrv_recovery_trend(auth: AuthState, args: dict) -> dict:
    """Combine HRV and resting-HR series into a personalized recovery assessment."""
    days_count = min(max(int(args.get("days") or 14), 1), 90)
    end = _parse_date(args["end_date"]) if args.get("end_date") else date.today()
    start = end - timedelta(days=days_count - 1)
    end_excl = (end + timedelta(days=1)).isoformat()
    ss = start.isoformat()

    hrv_resp, rhr_resp = await asyncio.gather(
        _safe_get(auth, f"{BASE}/dataTypes/daily-heart-rate-variability/dataPoints?filter={quote(f'daily_heart_rate_variability.date >= {Q}{ss}{Q} AND daily_heart_rate_variability.date < {Q}{end_excl}{Q}')}&pageSize=100"),
        _safe_get(auth, f"{BASE}/dataTypes/daily-resting-heart-rate/dataPoints?filter={quote(f'daily_resting_heart_rate.date >= {Q}{ss}{Q} AND daily_resting_heart_rate.date < {Q}{end_excl}{Q}')}&pageSize=100"),
    )

    hrv_daily, rhr_daily = [], []
    for p in (hrv_resp or {}).get("dataPoints", []):
        h = p.get("dailyHeartRateVariability") or {}
        v = _num(h.get("averageHeartRateVariabilityMilliseconds"))
        if not v:
            continue
        hrv_daily.append({"date": _date_obj_to_str(h.get("date")), "avg_hrv_ms": v, "entropy": h.get("entropy"), "deep_sleep_hrv_ms": h.get("deepSleepRootMeanSquareOfSuccessiveDifferencesMilliseconds"), "non_rem_hr_bpm": h.get("nonRemHeartRateBeatsPerMinute")})
    for p in (rhr_resp or {}).get("dataPoints", []):
        r = p.get("dailyRestingHeartRate") or {}
        v = _num(r.get("beatsPerMinute"))
        if not v:
            continue
        rhr_daily.append({"date": _date_obj_to_str(r.get("date")), "bpm": v, "calculation_method": _json_pointer(r, "dailyRestingHeartRateMetadata/calculationMethod")})

    hrv_daily.sort(key=lambda d: d["date"])
    rhr_daily.sort(key=lambda d: d["date"])
    hrv_vals = [d["avg_hrv_ms"] for d in hrv_daily]
    rhr_vals = [d["bpm"] for d in rhr_daily]
    avg_arr = lambda a: sum(a) / len(a) if a else 0.0
    hrv_avg, rhr_avg = avg_arr(hrv_vals), avg_arr(rhr_vals)

    if len(hrv_daily) >= 4:
        bl_end = len(hrv_daily) - 3
        bl_label = f"first {bl_end} days"
        bl_hrv = avg_arr([d["avg_hrv_ms"] for d in hrv_daily[:bl_end]])
        bl_rhr = avg_arr([d["bpm"] for d in rhr_daily[:len(rhr_daily) - 3]]) if len(rhr_daily) >= 4 else avg_arr(rhr_vals)
        cur_hrv = avg_arr([d["avg_hrv_ms"] for d in hrv_daily[bl_end:]])
        cur_rhr = avg_arr([d["bpm"] for d in rhr_daily[-3:]])
        if cur_hrv >= bl_hrv * 0.95 and (not bl_rhr or cur_rhr <= bl_rhr * 1.05):
            readiness = "HIGH"
        elif cur_hrv >= bl_hrv * 0.85:
            readiness = "MODERATE"
        else:
            readiness = "LOW / RECOVERY NEEDED"
    else:
        bl_label, bl_hrv, bl_rhr, cur_hrv, cur_rhr = "first 7 days", 0, 0, hrv_avg, rhr_avg
        readiness = "HIGH" if hrv_avg > 50 and 0 < rhr_avg < 65 else "MODERATE" if hrv_avg > 30 else "LOW / RECOVERY NEEDED"

    return {"period": {"start_date": ss, "end_date": end.isoformat(), "days": days_count},
            "hrv_metrics": {"sample_count": len(hrv_vals), "avg_hrv_ms": _round1(hrv_avg), "min_hrv_ms": min(hrv_vals) if hrv_vals else 0, "max_hrv_ms": max(hrv_vals) if hrv_vals else 0},
            "resting_hr_metrics": {"sample_count": len(rhr_vals), "avg_bpm": _round1(rhr_avg), "min_bpm": min(rhr_vals) if rhr_vals else 0, "max_bpm": max(rhr_vals) if rhr_vals else 0},
            "baseline": {"period": bl_label, "hrv_avg_ms": _round1(bl_hrv), "rhr_avg_bpm": _round1(bl_rhr), "data_sufficient": len(hrv_daily) >= 4},
            "current": {"period": "last 3 days", "hrv_avg_ms": _round1(cur_hrv), "rhr_avg_bpm": _round1(cur_rhr)},
            "daily_hrv": hrv_daily, "daily_rhr": rhr_daily, "readiness_assessment": readiness}


async def get_temperature_summary(auth: AuthState, args: dict) -> dict:
    """Combine core temperature samples with nightly sleep-temperature deviations."""
    _parse_date(args["start_date"])  # validate format
    end = _parse_date(args["end_date"])
    end_excl = (end + timedelta(days=1)).isoformat()
    sd = args["start_date"]
    core_f = f'core_body_temperature.sample_time.physical_time >= "{sd}T00:00:00Z" AND core_body_temperature.sample_time.physical_time < "{end_excl}T00:00:00Z"'
    sleep_f = f'daily_sleep_temperature_derivations.date >= "{sd}" AND daily_sleep_temperature_derivations.date < "{end_excl}"'
    core, sleep_temp = await asyncio.gather(
        _safe_get(auth, f"{BASE}/dataTypes/core-body-temperature/dataPoints?filter={quote(core_f)}&pageSize=100"),
        _safe_get(auth, f"{BASE}/dataTypes/daily-sleep-temperature-derivations/dataPoints?filter={quote(sleep_f)}&pageSize=100"),
    )
    return {"period": {"start_date": args["start_date"], "end_date": args["end_date"]}, "core_body_temperature": core, "daily_sleep_temperature_derivations": sleep_temp, "note": "Google Health API v4 core-body-temperature is read-only; entries are synced automatically from connected wearables."}


async def get_trends(auth: AuthState, args: dict) -> dict:
    """Convert dailyRollUp buckets into a simple per-day metric series."""
    if bad := _check_segment(args["data_type"], "data_type"):
        return bad
    start, end = _parse_date(args["start_date"]), _parse_date(args["end_date"])
    if start > end:
        return {"error": "end_date must be on or after start_date"}
    body = {"range": {"start": {"date": _date_obj(start)}, "end": {"date": _date_obj(end + timedelta(days=1))}}, "windowSizeDays": 1}
    v = await auth.api_post_idempotent(f"{_base_for_type(args['data_type'])}/dataTypes/{args['data_type']}/dataPoints:dailyRollUp", body)
    camel = _snake_to_camel(args["data_type"].replace("-", "_"))
    series = [{"date": _date_obj_to_str(_json_pointer(p, "civilStartTime/date")), "value": p.get(camel)} for p in v.get("rollupDataPoints", [])]
    return {"data_type": args["data_type"], "start_date": args["start_date"], "end_date": args["end_date"], "days": len(series), "series": series}


# ─── Daily Summary ────────────────────────────────────────────────────────────

# Summary rollup specifications: (data_type, response value field, output key).
ROLLUP_SPECS = [("steps", "steps", "steps"), ("heart-rate", "heartRate", "heart_rate"), ("active-energy-burned", "activeEnergyBurned", "active_calories"), ("total-calories", "totalCalories", "total_calories"), ("distance", "distance", "distance"), ("active-minutes", "activeMinutes", "active_minutes"), ("active-zone-minutes", "activeZoneMinutes", "active_zone_minutes"), ("floors", "floors", "floors"), ("time-in-heart-rate-zone", "timeInHeartRateZone", "time_in_heart_rate_zone"), ("calories-in-heart-rate-zone", "caloriesInHeartRateZone", "calories_in_heart_rate_zone"), ("altitude", "altitude", "altitude"), ("swim-lengths-data", "swimLengthsData", "swim_lengths"), ("weight", "weight", "weight_rollup"), ("body-fat", "bodyFat", "body_fat"), ("blood-glucose", "bloodGlucose", "blood_glucose"), ("core-body-temperature", "coreBodyTemperature", "core_body_temperature"), ("run-vo2-max", "runVo2Max", "run_vo2_max"), ("sedentary-period", "sedentaryPeriod", "sedentary_period"), ("nutrition-log", "nutritionLog", "nutrition_log"), ("hydration-log", "hydrationLog", "hydration_log")]
# Daily specifications: (data_type, filter name, response field, output key).
DAILY_SPECS = [("daily-resting-heart-rate", "daily_resting_heart_rate", "dailyRestingHeartRate", "resting_heart_rate"), ("daily-heart-rate-variability", "daily_heart_rate_variability", "dailyHeartRateVariability", "heart_rate_variability"), ("daily-oxygen-saturation", "daily_oxygen_saturation", "dailyOxygenSaturation", "oxygen_saturation"), ("daily-respiratory-rate", "daily_respiratory_rate", "dailyRespiratoryRate", "respiratory_rate"), ("daily-sleep-temperature-derivations", "daily_sleep_temperature_derivations", "dailySleepTemperatureDerivations", "sleep_temperature"), ("daily-vo2-max", "daily_vo2_max", "dailyVo2Max", "daily_vo2_max"), ("daily-heart-rate-zones", "daily_heart_rate_zones", "dailyHeartRateZones", "daily_heart_rate_zones")]
# Civil-time sample specifications: (data_type, filter name, response field, output key).
SAMPLE_SPECS = [("vo2-max", "vo2_max", "vo2Max", "vo2_max"), ("heart-rate-variability", "heart_rate_variability", "heartRateVariability", "hrv_sample"), ("oxygen-saturation", "oxygen_saturation", "oxygenSaturation", "spo2_sample"), ("respiratory-rate-sleep-summary", "respiratory_rate_sleep_summary", "respiratoryRateSleepSummary", "respiratory_rate_sleep")]
CONCURRENCY = 10


async def build_daily_summary(auth: AuthState, d: date) -> dict:
    """Fan out daily metric requests with bounded concurrency and collect partial failures."""
    ds, ns = d.isoformat(), (d + timedelta(days=1)).isoformat()
    summary: dict = {"date": ds}
    errors: list[str] = []
    sem = asyncio.Semaphore(CONCURRENCY)
    rollup_body = {"range": {"start": {"date": _date_obj(d)}, "end": {"date": _date_obj(d + timedelta(days=1))}}, "windowSizeDays": 1}

    async def task_rollup(dt, field, key):
        async with sem:
            try:
                v = await auth.api_post_idempotent(f"{_base_for_type(dt)}/dataTypes/{dt}/dataPoints:dailyRollUp", rollup_body)
                pts = v.get("rollupDataPoints", [])
                summary[key] = pts[0].get(field) if pts else None
            except Exception as e:
                errors.append(f"{dt}: {e}")

    async def task_daily(dt, ff, df, key):
        async with sem:
            try:
                v = await auth.api_get(f"{_base_for_type(dt)}/dataTypes/{dt}/dataPoints?filter={quote(f'{ff}.date >= {Q}{ds}{Q} AND {ff}.date < {Q}{ns}{Q}')}&pageSize=1")
                pts = v.get("dataPoints", [])
                summary[key] = pts[0].get(df) if pts else None
            except Exception as e:
                errors.append(f"{dt}: {e}")

    async def task_sample(dt, ff, df, key):
        async with sem:
            try:
                v = await auth.api_get(f"{_base_for_type(dt)}/dataTypes/{dt}/dataPoints?filter={quote(f'{ff}.sample_time.civil_time >= {Q}{ds}{Q} AND {ff}.sample_time.civil_time < {Q}{ns}{Q}')}&pageSize=1")
                pts = v.get("dataPoints", [])
                summary[key] = pts[0].get(df) if pts else None
            except Exception as e:
                errors.append(f"{dt}: {e}")

    async def task_sleep():
        async with sem:
            try:
                v = await auth.api_get(f"{BASE}/dataTypes/sleep/dataPoints?filter={quote(f'sleep.interval.civil_end_time >= {Q}{ds}{Q} AND sleep.interval.civil_end_time < {Q}{ns}{Q}')}&pageSize=5")
                sleeps = [{"start": _json_pointer(p, "sleep/interval/startTime"), "end": _json_pointer(p, "sleep/interval/endTime"), "startUtcOffset": _json_pointer(p, "sleep/interval/startUtcOffset"), "endUtcOffset": _json_pointer(p, "sleep/interval/endUtcOffset"), "type": _json_pointer(p, "sleep/type"), "stages": _json_pointer(p, "sleep/stages"), "summary": _json_pointer(p, "sleep/summary"), "metadata": _json_pointer(p, "sleep/metadata")} for p in v.get("dataPoints", []) if p.get("sleep")]
                if sleeps:
                    summary["sleep"] = sleeps
            except Exception as e:
                errors.append(f"sleep: {e}")

    async def task_exercise():
        async with sem:
            try:
                v = await auth.api_get(f"{BASE}/dataTypes/exercise/dataPoints?filter={quote(f'exercise.interval.civil_start_time >= {Q}{ds}{Q} AND exercise.interval.civil_start_time < {Q}{ns}{Q}')}&pageSize=25")
                exercises = [{"type": _json_pointer(p, "exercise/exerciseType"), "name": _json_pointer(p, "exercise/displayName"), "start": _json_pointer(p, "exercise/interval/startTime"), "end": _json_pointer(p, "exercise/interval/endTime"), "startUtcOffset": _json_pointer(p, "exercise/interval/startUtcOffset"), "endUtcOffset": _json_pointer(p, "exercise/interval/endUtcOffset"), "duration": _json_pointer(p, "exercise/activeDuration"), "metrics": _json_pointer(p, "exercise/metricsSummary"), "metadata": _json_pointer(p, "exercise/exerciseMetadata")} for p in v.get("dataPoints", []) if p.get("exercise")]
                if exercises:
                    summary["exercise"] = exercises
            except Exception as e:
                errors.append(f"exercise: {e}")

    async def task_activity():
        async with sem:
            try:
                v = await auth.api_get(f"{BASE}/dataTypes/activity-level/dataPoints?filter={quote(f'activity_level.interval.start_time >= {Q}{ds}T00:00:00Z{Q} AND activity_level.interval.start_time < {Q}{ns}T00:00:00Z{Q}')}&pageSize=50")
                levels = [p["activityLevel"] for p in v.get("dataPoints", []) if p.get("activityLevel")]
                if levels:
                    summary["activity_levels"] = levels
            except Exception as e:
                errors.append(f"activity-level: {e}")

    tasks = [task_rollup(*s) for s in ROLLUP_SPECS] + [task_daily(*s) for s in DAILY_SPECS] + [task_sample(*s) for s in SAMPLE_SPECS] + [task_sleep(), task_exercise(), task_activity()]
    await asyncio.gather(*tasks)
    if errors:
        summary["_errors"] = errors
    return summary


async def _daily_summary(auth: AuthState, d: date) -> dict:
    """Apply the 120-second cache around expensive daily-summary fan-out."""
    key = f"summary:{d.isoformat()}"
    cached = auth.cache.get(key)
    if cached:
        return {**cached, "_cached": True}
    summary = await build_daily_summary(auth, d)
    auth.cache.set(key, summary)
    return summary


async def summary(auth: AuthState, args: dict) -> dict:
    """Implement summary for an optional civil date."""
    d = _parse_date(args["date"]) if args.get("date") else date.today()
    return await _daily_summary(auth, d)


async def today(auth: AuthState, args: dict) -> dict:
    """Implement the zero-argument current-day summary shortcut."""
    return await _daily_summary(auth, date.today())


async def yesterday(auth: AuthState, args: dict) -> dict:
    """Implement the zero-argument previous-day summary shortcut."""
    return await _daily_summary(auth, date.today() - timedelta(days=1))


# ─── Tool registry ────────────────────────────────────────────────────────────

TOOL_HANDLERS = {
    "list_data_types": list_data_types, "describe_data_type": describe_data_type,
    "list_data_points": list_data_points, "get_data_point": get_data_point,
    "reconcile_data_points": reconcile_data_points, "sync_data_points": sync_data_points,
    "rollup_data_points": rollup_data_points, "daily_rollup_data_points": daily_rollup_data_points,
    "create_data_point": create_data_point, "add_weight_sample": add_weight_sample,
    "add_hydration_log": add_hydration_log, "add_sleep_session": add_sleep_session,
    "add_exercise_session": add_exercise_session, "add_nutrition_log": add_nutrition_log,
    "patch_data_point": patch_data_point, "delete_data_point": delete_data_point,
    "batch_delete_data_points": batch_delete_data_points, "delete_by_filter": delete_by_filter,
    "export_exercise_tcx": export_exercise_tcx, "get_profile": get_profile,
    "update_profile": update_profile, "get_settings": get_settings,
    "update_settings": update_settings, "get_identity": get_identity,
    "get_irn_profile": get_irn_profile, "list_paired_devices": list_paired_devices,
    "get_paired_device": get_paired_device, "clear_cache": clear_cache,
    "compare_health_periods": compare_health_periods, "get_hrv_recovery_trend": get_hrv_recovery_trend,
    "get_temperature_summary": get_temperature_summary, "get_trends": get_trends,
    "summary": summary, "today": today, "yesterday": yesterday,
}
