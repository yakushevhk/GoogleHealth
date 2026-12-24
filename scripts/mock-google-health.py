#!/usr/bin/env python3
"""Isolated synthetic Google Health API gateway for local demos and conformance tests.

This server is deliberately not a Google API emulator of record. It implements the
small, documented response surface needed by this repository's smoke tests with
self-contained fictional data. It never contacts Google and never accepts real
credentials. Runtime writes are stored only in memory and are intended solely to
prove request/response wiring; the MCP write safety gates remain upstream of it.
"""

import json
import os
import re
import sys
import threading
import time
from copy import deepcopy
from datetime import date, datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

ROOT = Path(__file__).resolve().parent.parent
FIXTURE_PATH = Path(os.environ.get("GOOGLE_HEALTH_MOCK_FIXTURES", ROOT / "demo" / "synthetic-fixtures.json"))
if not FIXTURE_PATH.exists() and Path("/demo/synthetic-fixtures.json").exists():
    FIXTURE_PATH = Path("/demo/synthetic-fixtures.json")
FIXTURES = json.loads(FIXTURE_PATH.read_text())


def kebab_to_camel(value: str) -> str:
    parts = value.split("-")
    return parts[0] + "".join(part.capitalize() for part in parts[1:])


def error_payload(status: int, code: str, message: str) -> dict:
    return {"error": {"code": status, "status": code, "message": message, "synthetic": True}}


def parse_civil(value):
    if isinstance(value, dict):
        try:
            return date(int(value.get("year")), int(value.get("month")), int(value.get("day")))
        except (TypeError, ValueError):
            return None
    if isinstance(value, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        try:
            return date.fromisoformat(value)
        except ValueError:
            return None
    return None


def scale_numbers(value, factor: float):
    """Scale numeric synthetic measurements while preserving response structure."""
    if isinstance(value, bool) or value is None or isinstance(value, str):
        return value
    if isinstance(value, int):
        return int(round(value * factor))
    if isinstance(value, float):
        return round(value * factor, 3)
    if isinstance(value, list):
        return [scale_numbers(item, factor) for item in value]
    if isinstance(value, dict):
        return {key: scale_numbers(item, factor) for key, item in value.items()}
    return value


BASE_DATE = date(2026, 1, 2)
SERIES_FACTORS = [0.72, 0.84, 0.91, 1.06, 0.78, 1.12, 1.0]


def series_factor(field: str, day: date):
    offset = (day - BASE_DATE).days
    if offset > 0 or offset < -29:
        return None
    if offset >= -6:
        factor = SERIES_FACTORS[offset + 6]
    else:
        # Deterministic continuation for longer synthetic ranges. The final/base
        # day always remains exactly the checked-in fixture value.
        factor = 0.82 + ((abs(offset) * 17) % 31) / 100
    stable_fields = {
        "weight", "bodyFat", "coreBodyTemperature", "heartRate", "heartRateVariability",
        "oxygenSaturation", "respiratoryRateSleepSummary", "vo2Max", "runVo2Max",
        "dailyRestingHeartRate", "dailyHeartRateVariability", "dailyOxygenSaturation",
        "dailyRespiratoryRate", "dailySleepTemperatureDerivations", "dailyVo2Max",
    }
    if field in stable_fields:
        # Physiological and body measurements do not plausibly swing by 20-30%
        # overnight; activity totals may. Keep variation visible but realistic.
        return 1 + (factor - 1) * 0.15
    return factor


def scaled_fixture_value(field: str, day: date):
    base = FIXTURES["dailyValues"].get(field, FIXTURES["rollupValues"].get(field))
    factor = series_factor(field, day)
    if base is None or factor is None:
        return None
    return scale_numbers(deepcopy(base), factor)


def quoted_filter_bounds(query):
    expression = (query.get("filter") or [""])[0]
    quoted = re.findall(r'"([^"<>]+)"', expression)
    if len(quoted) < 2:
        return None, None
    return quoted[0][:10], quoted[1][:10]


def in_requested_dates(point_date, query) -> bool:
    start, end = quoted_filter_bounds(query)
    if not start or not end or not point_date:
        return True
    return start <= point_date < end


def utc_iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def parse_iso(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def synthetic_sleep_series() -> list:
    """Deterministic multi-night synthetic series derived from the checked-in base record."""
    if not FIXTURES.get("sleep"):
        return []
    base = deepcopy(FIXTURES["sleep"][0])
    sessions = [base]
    factors = [0.86, 1.08, 0.93, 1.04, 0.9, 1.12]
    for index, offset in enumerate(range(-6, 0)):
        item = deepcopy(base)
        sleep = item["sleep"]
        interval = sleep["interval"]
        base_end = parse_iso(interval["endTime"]) + timedelta(days=offset)
        base_minutes = sum(int(stage.get("minutes", 0)) for stage in sleep.get("stages", []))
        factor = factors[index]
        total_minutes = max(240, int(round(base_minutes * factor)))
        ratio = total_minutes / max(1, base_minutes)
        cursor = base_end - timedelta(minutes=total_minutes)
        asleep = 0
        awake = 0
        for stage in sleep.get("stages", []):
            minutes = max(1, int(round(int(stage.get("minutes", 0)) * ratio)))
            start = cursor
            cursor += timedelta(minutes=minutes)
            stage["startTime"] = utc_iso(start)
            stage["endTime"] = utc_iso(cursor)
            stage["minutes"] = minutes
            if str(stage.get("type", stage.get("stage", ""))).upper() in {"AWAKE", "OUT_OF_BED"}:
                awake += minutes
            else:
                asleep += minutes
        # Keep the wake time fixed and absorb rounding in the final light segment.
        if sleep.get("stages"):
            sleep["stages"][-1]["endTime"] = utc_iso(base_end)
        start = parse_iso(sleep["stages"][0]["startTime"])
        interval["startTime"] = utc_iso(start)
        interval["endTime"] = utc_iso(base_end)
        interval["civilStartTime"] = start.date().isoformat()
        interval["civilEndTime"] = base_end.date().isoformat()
        summary = sleep.setdefault("summary", {})
        summary["minutesAsleep"] = asleep
        summary["minutesAwake"] = awake
        summary["minutesInSleepPeriod"] = asleep + awake
        item["name"] = f'{item["name"]}-{base_end.date().isoformat()}'
        sessions.append(item)
    return sessions


def synthetic_exercise_series() -> list:
    if not FIXTURES.get("exercise"):
        return []
    base = deepcopy(FIXTURES["exercise"][0])
    base["exercise"].setdefault("metricsSummary", {})["caloriesKcal"] = 214.5
    sessions = [base]
    variants = [
        (-1, "WALKING", "Evening Walk", 32),
        (-3, "RUNNING", "Tempo Run", 28),
        (-5, "STRENGTH_TRAINING", "Strength Training", 41),
    ]
    for offset, exercise_type, title, minutes in variants:
        item = deepcopy(base)
        exercise = item["exercise"]
        interval = exercise["interval"]
        start = parse_iso(interval["startTime"]) + timedelta(days=offset)
        end = start + timedelta(minutes=minutes)
        interval["startTime"] = utc_iso(start)
        interval["endTime"] = utc_iso(end)
        interval["civilStartTime"] = start.date().isoformat()
        interval["civilEndTime"] = end.date().isoformat()
        exercise["exerciseType"] = exercise_type
        exercise["displayName"] = title
        exercise["activeDuration"] = f"PT{minutes}M"
        metrics = {"caloriesKcal": round(minutes * (8.5 if exercise_type == "RUNNING" else 4.8 if exercise_type == "WALKING" else 5.2), 1)}
        if exercise_type == "RUNNING":
            metrics["distanceMillimeters"] = int(minutes * 155_000)
        elif exercise_type == "WALKING":
            metrics["distanceMillimeters"] = int(minutes * 82_000)
        exercise["metricsSummary"] = metrics
        item["name"] = f'{item["name"]}-{start.date().isoformat()}'
        sessions.append(item)
    return sessions


class MockState:
    def __init__(self):
        self.lock = threading.Lock()
        self.token_counter = 0
        self.token_requests = 0
        self.api_requests = []
        self.fail_next = []
        self.created = []

    def issue_token(self) -> dict:
        with self.lock:
            self.token_counter += 1
            self.token_requests += 1
            body = dict(FIXTURES["token"])
            body["access_token"] = f"synthetic-access-token-{self.token_counter}"
            return body

    def next_failure(self, path: str):
        with self.lock:
            for index, rule in enumerate(self.fail_next):
                if rule["path"] in path:
                    return self.fail_next.pop(index)
        return None

    def record_api(self, method: str, path: str, body=None):
        with self.lock:
            entry = {"method": method, "path": path, "at": time.time()}
            if body is not None:
                entry["body"] = body
            self.api_requests.append(entry)


STATE = MockState()


class Handler(BaseHTTPRequestHandler):
    server_version = "SyntheticGoogleHealthMock/0.2"

    def log_message(self, fmt, *args):  # keep CI logs deterministic and credential-free
        return

    def send_json(self, body: dict, status: int = 200, headers=None):
        raw = json.dumps(body, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        for key, value in (headers or {}).items():
            self.send_header(key, value)
        self.end_headers()
        self.wfile.write(raw)

    def send_text(self, body: str, status: int = 200, content_type="text/plain"):
        raw = body.encode()
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def read_json(self) -> dict:
        # POST/PATCH bodies are recorded once for diagnostics and then reused by
        # route handlers. Re-reading the finite HTTP stream would otherwise
        # deadlock the mock on write endpoints.
        cached = getattr(self, "_cached_json_body", None)
        if cached is not None:
            return dict(cached)
        length = int(self.headers.get("content-length", "0") or 0)
        if length == 0:
            return {}
        try:
            body = json.loads(self.rfile.read(length).decode())
        except json.JSONDecodeError:
            body = {}
        self._cached_json_body = body
        return dict(body)

    def authenticated(self, parsed) -> bool:
        if not (parsed.path.startswith("/v4/") or parsed.path.startswith("/v4beta/")):
            return True
        token = self.headers.get("authorization", "")
        if token.startswith("Bearer synthetic-access-token-"):
            return True
        self.send_json(error_payload(401, "UNAUTHENTICATED", "synthetic bearer token is missing, invalid, or expired"), 401)
        return False

    def maybe_inject_failure(self, method: str, parsed) -> bool:
        rule = STATE.next_failure(parsed.path)
        if not rule:
            return False
        status = int(rule.get("status", 500))
        headers = {}
        if rule.get("retry_after") is not None:
            headers["Retry-After"] = str(rule["retry_after"])
        self.send_json(error_payload(status, "RESOURCE_EXHAUSTED" if status == 429 else "UNAVAILABLE", "injected synthetic failure"), status, headers)
        return True

    def handle_token(self):
        form = self.rfile.read(int(self.headers.get("content-length", "0") or 0)).decode(errors="replace")
        values = parse_qs(form)
        refresh = values.get("refresh_token", [""])[0]
        if "invalid" in refresh:
            self.send_json({"error": "invalid_grant", "error_description": "synthetic invalid refresh token"}, 400)
            return
        if "insufficient-scope" in refresh:
            self.send_json({"error": "invalid_scope", "error_description": "synthetic insufficient scope"}, 400)
            return
        self.send_json(STATE.issue_token())

    def static_resource(self, resource: str) -> bool:
        mapping = {
            "profile": FIXTURES["profile"],
            "settings": FIXTURES["settings"],
            "identity": FIXTURES["identity"],
            "irnProfile": FIXTURES["irnProfile"],
            "pairedDevices": FIXTURES["pairedDevices"],
        }
        if resource not in mapping:
            return False
        self.send_json(mapping[resource])
        return True

    def type_points(self, data_type: str) -> list:
        if data_type in FIXTURES["betaPoints"]:
            return list(FIXTURES["betaPoints"][data_type])
        if data_type == "sleep":
            return synthetic_sleep_series()
        if data_type == "exercise":
            return synthetic_exercise_series()
        if data_type == "activity-level":
            return list(FIXTURES["activityLevel"])
        field = kebab_to_camel(data_type)
        if data_type.startswith("daily-"):
            points = []
            for offset in range(-6, 1):
                day = BASE_DATE + timedelta(days=offset)
                value = scaled_fixture_value(field, day)
                if value is None:
                    continue
                points.append({
                    "name": f"users/synthetic-demo-user/dataTypes/{data_type}/dataPoints/synthetic-{data_type}-{day.isoformat()}",
                    "dataType": data_type,
                    "date": day.isoformat(),
                    field: value,
                })
            return points
        if field in FIXTURES["dailyValues"]:
            value = FIXTURES["dailyValues"][field]
        elif field in FIXTURES["sampleValues"]:
            value = FIXTURES["sampleValues"][field]
        elif field in FIXTURES["rollupValues"]:
            value = FIXTURES["rollupValues"][field]
        else:
            value = {"synthetic": True}
        point = {
            "name": f"users/synthetic-demo-user/dataTypes/{data_type}/dataPoints/synthetic-{data_type}-1",
            "dataType": data_type,
            field: value,
        }
        point["sampleTime"] = {"physicalTime": "2026-01-02T12:00:00Z", "civilTime": "2026-01-02"}
        point["interval"] = {
            "startTime": "2026-01-02T12:00:00Z",
            "endTime": "2026-01-02T12:30:00Z",
            "startUtcOffset": "0s",
            "endUtcOffset": "0s",
            "civilStartTime": "2026-01-02",
            "civilEndTime": "2026-01-02",
        }
        return [point]

    def list_points(self, data_type: str, query):
        points = self.type_points(data_type)
        if data_type.startswith("daily-"):
            points = [point for point in points if in_requested_dates(point.get("date"), query)]
        elif data_type in {"sleep", "exercise"}:
            key = "sleep" if data_type == "sleep" else "exercise"
            date_key = "civilEndTime" if data_type == "sleep" else "civilStartTime"
            points = [
                point for point in points
                if in_requested_dates((point.get(key, {}).get("interval") or {}).get(date_key), query)
            ]
        try:
            page_size = int((query.get("pageSize") or ["1440"])[0])
        except ValueError:
            page_size = 1440
        page_size = max(1, min(page_size, 10000))
        try:
            offset = int((query.get("pageToken") or ["0"])[0] or 0)
        except ValueError:
            self.send_json(error_payload(400, "INVALID_ARGUMENT", "invalid synthetic pageToken"), 400)
            return
        page = points[offset:offset + page_size]
        body = {"dataPoints": page}
        next_offset = offset + page_size
        if next_offset < len(points):
            body["nextPageToken"] = str(next_offset)
        self.send_json(body)

    def rollup(self, data_type: str, body=None):
        field = kebab_to_camel(data_type)
        body = body or {}
        range_body = body.get("range") or {}
        start = parse_civil((range_body.get("start") or {}).get("date"))
        end = parse_civil((range_body.get("end") or {}).get("date"))
        if not start or not end or end <= start:
            start = BASE_DATE
            end = BASE_DATE + timedelta(days=1)
        points = []
        day = start
        while day < end:
            value = scaled_fixture_value(field, day)
            if value is not None:
                points.append({
                    "dataType": data_type,
                    field: value,
                    "startTime": f"{day.isoformat()}T00:00:00Z",
                    "endTime": f"{(day + timedelta(days=1)).isoformat()}T00:00:00Z",
                })
            day += timedelta(days=1)
        self.send_json({"rollupDataPoints": points})

    def handle_api(self, method: str):
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        query = parse_qs(parsed.query)
        if not self.authenticated(parsed):
            return
        if self.maybe_inject_failure(method, parsed):
            return
        request_body = self.read_json() if method in {"POST", "PATCH"} else None
        STATE.record_api(method, path + (("?" + parsed.query) if parsed.query else ""), request_body)

        match = re.fullmatch(r"/v4(?:beta)?/users/me/([^/]+)", path)
        if match and method == "GET" and self.static_resource(match.group(1)):
            return

        match = re.fullmatch(r"/v4(?:beta)?/users/me/dataTypes/([^/]+)/dataPoints(?::(dailyRollUp|rollUp|reconcile))?", path)
        if match:
            data_type, action = match.groups()
            if method == "GET" and not action:
                self.list_points(data_type, query)
                return
            if method == "POST" and action in {"dailyRollUp", "rollUp"}:
                self.rollup(data_type, request_body)
                return
            if method == "POST" and action == "reconcile":
                self.list_points(data_type, query)
                return
            if method == "POST" and not action:
                body = self.read_json()
                STATE.created.append({"dataType": data_type, "body": body})
                body.setdefault("name", f"users/synthetic-demo-user/dataTypes/{data_type}/dataPoints/synthetic-created-{len(STATE.created)}")
                self.send_json(body, 200)
                return

        match = re.fullmatch(r"/v4(?:beta)?/(users/[^/]+/dataTypes/[^/]+/dataPoints/[^/:]+)(:exportExerciseTcx)?", path)
        if match:
            resource, export = match.groups()
            if export and method == "GET":
                self.send_text('<?xml version="1.0" encoding="UTF-8"?><TrainingCenterDatabase><Activities><Activity Sport="Other"><Id>2026-01-02T18:00:00Z</Id></Activity></Activities></TrainingCenterDatabase>', content_type="application/xml")
                return
            if method == "GET":
                data_type = resource.split("/dataTypes/", 1)[1].split("/dataPoints/", 1)[0]
                point = self.type_points(data_type)[0]
                point["name"] = resource
                self.send_json(point)
                return
            if method == "PATCH":
                body = self.read_json()
                body["name"] = resource
                self.send_json(body)
                return
            if method == "DELETE":
                self.send_json({"deleted": True, "name": resource, "synthetic": True})
                return

        match = re.fullmatch(r"/v4(?:beta)?/users/me/dataTypes/([^/]+)/dataPoints/([^/:]+)", path)
        if match and method == "GET":
            data_type, point_id = match.groups()
            point = self.type_points(data_type)[0]
            point["name"] = f"users/synthetic-demo-user/dataTypes/{data_type}/dataPoints/{point_id}"
            self.send_json(point)
            return

        self.send_json(error_payload(404, "NOT_FOUND", f"synthetic mock route not implemented: {method} {path}"), 404)

    def handle_control(self, method: str):
        parsed = urlparse(self.path)
        if parsed.path == "/health" and method == "GET":
            self.send_json({"status": "ok", "synthetic": True})
            return True
        if parsed.path == "/__mock/fail-next" and method == "POST":
            rule = self.read_json()
            STATE.fail_next.append(rule)
            self.send_json({"ok": True, "rule": {k: v for k, v in rule.items() if k != "secret"}})
            return True
        if parsed.path == "/__mock/stats" and method == "GET":
            with STATE.lock:
                self.send_json({
                    "tokenRequests": STATE.token_requests,
                    "apiRequests": list(STATE.api_requests),
                    "createdCount": len(STATE.created),
                })
            return True
        if parsed.path == "/__mock/reset" and method == "POST":
            with STATE.lock:
                STATE.fail_next.clear()
                STATE.api_requests.clear()
                STATE.created.clear()
            self.send_json({"ok": True})
            return True
        return False

    def dispatch(self, method: str):
        parsed = urlparse(self.path)
        if self.handle_control(method):
            return
        if parsed.path in {"/token", "/oauth2/token"} and method == "POST":
            self.handle_token()
            return
        self.handle_api(method)

    def do_GET(self):
        self.dispatch("GET")

    def do_POST(self):
        self.dispatch("POST")

    def do_PATCH(self):
        self.dispatch("PATCH")

    def do_DELETE(self):
        self.dispatch("DELETE")


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 4100
    host = sys.argv[2] if len(sys.argv) > 2 else "127.0.0.1"
    server = ThreadingHTTPServer((host, port), Handler)
    print(f"synthetic Google Health mock listening on http://{host}:{port}", file=sys.stderr)
    server.serve_forever()


if __name__ == "__main__":
    main()
