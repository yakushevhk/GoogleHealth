/** Complete table-driven TypeScript tool registry for Google Health API v4.
 *
 * Each `reg(...)` entry is part of the wire-visible MCP contract. The surrounding comments
 * document the upstream invariants that cannot be inferred from the compact registration
 * literals: path safety, civil/physical time semantics, idempotency, pagination, destructive
 * two-phase deletion, and daily-summary fan-out.
 */

import { AuthState, BASE } from "./auth.ts";
import { DATA_TYPES, findType, categories, apiVersionForType, type DataTypeInfo } from "./types.ts";
import { TOOL_METADATA } from "./tool-metadata.ts";

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Percent-encode one query component used in AIP-160 filters and page tokens. */
export const enc = (s: string) => encodeURIComponent(s);

/** Base URL for user-scoped endpoints in the correct stable/beta channel. */
export const baseForType = (dataType: string) => `https://health.googleapis.com/${apiVersionForType(dataType)}/users/me`;

/** Remove repetitive provenance and empty nested objects from one API data point. */
export function simplifyPoint(obj: any) {
  delete obj.dataSource; delete obj.createTime; delete obj.updateTime;
  for (const [k, v] of Object.entries(obj)) {
    if (v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 0) delete obj[k];
  }
}

/** Apply response simplification to list, rollup, or single-point payload shapes. */
export function simplify(v: any) {
  for (const key of ["dataPoints", "rollupDataPoints"]) {
    if (Array.isArray(v[key])) { v[key].forEach((p: any) => simplifyPoint(p)); return; }
  }
  simplifyPoint(v);
}

/** Add a machine-visible continuation hint whenever Google returns `nextPageToken`. */
export function paginationHint(v: any) {
  if (v.nextPageToken) v._hint = "More data available. Pass nextPageToken to fetch the next page.";
}

/** Build the canonical type-specific AIP-160 incremental-sync filter.
 *
 * This mapping is parity-critical: interval, physical sample, civil-time, daily, sleep-end,
 * and ECG records deliberately use different clocks. Do not “simplify” it into one field.
 */
export function buildFilter(dataType: string, since: string, until?: string): string {
  const snake = dataType.replace(/-/g, "_");
  const timeField = findType(dataType)?.time_field ?? "interval_start";
  if (timeField === "none") return "";
  const civilSince = since.slice(0, 10);
  const civilUntil = until?.slice(0, 10);
  let field: string;
  let lower = since;
  let upper = until;
  if (timeField === "interval_start") field = `${snake}.interval.start_time`;
  else if (timeField === "interval_civil_start") { field = `${snake}.interval.civil_start_time`; lower = civilSince; upper = civilUntil; }
  else if (timeField === "interval_end") field = `${snake}.interval.end_time`;
  else if (timeField === "sample_physical") field = `${snake}.sample_time.physical_time`;
  else if (timeField === "sample_civil") { field = `${snake}.sample_time.civil_time`; lower = civilSince; upper = civilUntil; }
  else field = `${snake}.date`;
  if (timeField === "daily") { lower = civilSince; upper = civilUntil; }
  let filter = `${field} >= "${lower}"`;
  // ECG only supports >= filters; no upper bound.
  if (dataType !== "electrocardiogram" && upper) filter += ` AND ${field} < "${upper}"`;
  return filter;
}
/** Convert a UTC-midnight civil date to Google's `{year, month, day}` object. */
export function dateObj(d: Date) { return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() }; }

// Civil dates are represented as UTC-midnight Date objects. Using local midnight
// plus toISOString() shifts the date in every non-UTC timezone.
export function parseDate(s: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) throw new Error(`Invalid date '${s}': expected YYYY-MM-DD`);
  const year = Number(m[1]), month = Number(m[2]), day = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    throw new Error(`Invalid date '${s}': expected YYYY-MM-DD`);
  }
  return d;
}

/** Return the current local civil day represented safely as UTC midnight. */
export function todayCivil(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

/** Add whole civil days without local timezone or DST mutation side effects. */
export function addDays(d: Date, n: number) {
  const r = new Date(d);
  r.setUTCDate(r.getUTCDate() + n);
  return r;
}
/** Format a civil date as `YYYY-MM-DD`. */
export function fmt(d: Date) { return d.toISOString().slice(0, 10); }

const RFC3339_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
/** Validate both RFC3339 shape and real calendar/time ranges before writes. */
export function validRfc3339(value: string): boolean {
  const m = RFC3339_RE.exec(value);
  if (!m) return false;
  const [, ys, ms, ds, hh, mm, ss] = m;
  if (Number(hh) > 23 || Number(mm) > 59 || Number(ss) > 59) return false;
  try {
    parseDate(`${ys}-${ms}-${ds}`);
  } catch {
    return false;
  }
  return !Number.isNaN(Date.parse(value));
}

/** Validate Google's duration-style UTC offset, for example `0s` or `-10800s`. */
export function validUtcOffset(s: unknown): s is string {
  return typeof s === "string" && /^[+-]?\d+(?:\.\d{1,9})?s$/.test(s);
}

/** Whether the canonical registry documents an operation for a data type. */
export function typeSupports(dataType: string, operation: string): boolean {
  return findType(dataType)?.operations.includes(operation) ?? true;
}

/** Return a tool error when a catalogued type does not expose an upstream operation. */
export function operationErr(dataType: string, operation: string): ToolResult | null {
  return typeSupports(dataType, operation) ? null : err(`data type '${dataType}' does not support ${operation}; use list_data_types or describe_data_type to inspect supported operations`);
}

/** Validate positive list/reconcile page sizes against the catalogued upstream cap. */
export function pageSizeErr(dataType: string, pageSize?: number): string | null {
  if (pageSize === undefined || pageSize === null) return null;
  const cap = findType(dataType)?.page_cap ?? 10000;
  if (!Number.isInteger(pageSize) || pageSize <= 0) return "page_size must be positive";
  if (pageSize > cap) return `page_size ${pageSize} exceeds the ${cap} maximum for data type '${dataType}'`;
  return null;
}

/** Validate the full resource URI form required for data-source-family filtering. */
export function dataSourceFamilyErr(value: string, dataType?: string, operation?: string): string | null {
  if (!value.startsWith("users/") || value.length <= "users/".length) return "data_source_family must be a full resource URI such as users/me/dataSourceFamilies/all-sources";
  if (!/^[A-Za-z0-9/_-]+$/.test(value)) return "data_source_family contains unsupported characters";
  if (!/^users\/(me|\d+)\/dataSourceFamilies\/(all-sources|google-wearables|google-sources|self-sources)$/.test(value)) return "data_source_family must be users/{me-or-numeric-user-id}/dataSourceFamilies/{all-sources|google-wearables|google-sources|self-sources}";
  if (operation === "list" && ["sleep", "food", "food-measurement-unit"].includes(dataType ?? "")) return `data_source_family is not supported for list on data type '${dataType}'`;
  return null;
}

/** Validate common locally determinable AIP-160 filter failures. */
export function filterErr(dataType: string, filter: string): string | null {
  const f = filter.trim();
  if (!f) return "filter must not be empty when provided";
  const info = findType(dataType);
  if (info?.time_field === "none") return `data type '${dataType}' does not support filters`;
  if (dataType !== "sleep" && f.split(/\s+/).some((tok) => tok.toUpperCase() === "OR")) return "filter does not support OR for this data type; sleep end-time filters are the documented exception";
  if (dataType.includes("-") && f.includes(`${dataType}.`)) return `filter identifiers use snake_case ('${dataType.replaceAll("-", "_")}'), not kebab-case ('${dataType}')`;
  if (info && !f.includes(`${info.filter_name}.`)) return `filter must reference '${info.filter_name}' fields for data type '${dataType}'`;
  if (info) {
    const validTimeField =
      info.time_field === "interval_start" ? f.includes(".interval.start_time") :
      info.time_field === "interval_civil_start" ? f.includes(".interval.civil_start_time") :
      info.time_field === "interval_end" ? (f.includes(".interval.end_time") || f.includes(".interval.civil_end_time")) :
      info.time_field === "sample_physical" ? f.includes(".sample_time.physical_time") :
      info.time_field === "sample_civil" ? f.includes(".sample_time.civil_time") :
      info.time_field === "daily" ? f.includes(".date") : false;
    if (!validTimeField) return `filter uses an unsupported time field for data type '${dataType}'; expected ${info.time_field}`;
  }
  const hasPhysical = f.includes(".sample_time.physical_time") || f.includes(".interval.start_time");
  const hasCivil = f.includes(".interval.civil_start_time") || f.includes(".interval.civil_end_time") || f.includes(".sample_time.civil_time");
  if (hasPhysical && hasCivil) return "filter cannot mix physical and civil time restrictions";
  if (dataType === "electrocardiogram" && f.includes("<")) return "electrocardiogram filters support only >=; upper bounds are not supported";
  let inQuote = false;
  for (let i = 0; i < f.length; i++) {
    const ch = f[i];
    if (ch === '"' && f[i - 1] !== "\\") { inQuote = !inQuote; continue; }
    if (inQuote) continue;
    if (ch === "<" && f[i + 1] === "=") return "filter operator <= is not supported; use < as an exclusive upper bound";
    if (ch === ">" && f[i + 1] !== "=") return "filter operator > is not supported; use >= as an inclusive lower bound";
    if (ch === "=" && f[i - 1] !== ">") return "filter equality is not supported for time ranges; use >= and < boundaries";
  }
  return null;
}

/** Whether this process explicitly opted in to upstream write operations. */
export function writesEnabled(): boolean {
  return ["1", "true", "yes", "on"].includes((process.env.GOOGLE_HEALTH_ENABLE_WRITES || "").toLowerCase());
}

/** Enforce process-level write opt-in plus explicit per-call confirmation. */
export function writeGate(args: any): ToolResult | null {
  if (args?.dry_run === true) return null;
  if (!writesEnabled()) return err("write operations are disabled by default; set GOOGLE_HEALTH_ENABLE_WRITES=true to enable them, or use dry_run=true to preview the request");
  if (args?.confirm_write !== true) return err("write operations require explicit confirmation; call again with confirm_write=true, or use dry_run=true to preview the request");
  return null;
}

/** Parse protobuf-style duration strings such as 60s or 1.5s. */
export function durationSeconds(value: string): number | null {
  if (!/^\d+(?:\.\d+)?s$/.test(value)) return null;
  const parsed = Number(value.slice(0, -1));
  return Number.isFinite(parsed) ? parsed : null;
}

const NUTRIENT_TYPES = new Set(["BIOTIN","CAFFEINE","CALCIUM","CHLORIDE","CARBOHYDRATES","CHOLESTEROL","CHROMIUM","COPPER","DIETARY_FIBER","FOLIC_ACID","IODINE","IRON","MAGNESIUM","MANGANESE","MOLYBDENUM","MONOUNSATURATED_FAT","NIACIN","PANTOTHENIC_ACID","PHOSPHORUS","POLYUNSATURATED_FAT","POTASSIUM","PROTEIN","RIBOFLAVIN","SATURATED_FAT","SELENIUM","SODIUM","SUGAR","THIAMIN","TRANS_FAT","UNSATURATED_FAT","VITAMIN_A","VITAMIN_B12","VITAMIN_B6","VITAMIN_C","VITAMIN_D","VITAMIN_E","VITAMIN_K","ZINC","FOLATE"]);

/** Validate a 0..100000 Google quantity scalar. */
export function quantityErr(value: number, name: string): string | null {
  return Number.isFinite(value) && value >= 0 && value <= 100000 ? null : `${name} must be a finite number between 0 and 100000`;
}

/** Validate detailed nutrient entries before constructing a nutrition write. */
export function nutrientsErr(value: any): string | null {
  if (!Array.isArray(value)) return "nutrients must be a JSON array";
  for (const [index, item] of value.entries()) {
    if (typeof item?.nutrient !== "string") return `nutrients[${index}].nutrient must be a string`;
    if (!NUTRIENT_TYPES.has(item.nutrient)) return `nutrients[${index}].nutrient '${item.nutrient}' is not a supported Google Health nutrient enum`;
    const grams = item?.quantity?.grams;
    if (typeof grams !== "number") return `nutrients[${index}].quantity.grams must be a number`;
    const bad = quantityErr(grams, `nutrients[${index}].quantity.grams`);
    if (bad) return bad;
  }
  return null;
}

function round1(n: number) { return Math.round(n * 10) / 10; }
function round2(n: number) { return Math.round(n * 100) / 100; }
/** Normalize JSON numbers and Google's string-encoded integer fields to numbers. */
export const num = (v: any): number => typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) || 0 : 0;

// ─── Tool result type ────────────────────────────────────────────────────────

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean; structuredContent?: Record<string, any> };
// structuredContent must be an object; arrays/scalars are text-only.
/** Return a successful tool payload as text and, for objects, MCP structured content. */
export const ok = (v: any): ToolResult => ({
  content: [{ type: "text", text: JSON.stringify(v, null, 2) }],
  ...(v && typeof v === "object" && !Array.isArray(v) ? { structuredContent: v } : {}),
});
/** Return a tool-level error without failing the outer JSON-RPC request. */
export const err = (msg: string): ToolResult => ({ content: [{ type: "text", text: `ERROR: ${msg}` }], isError: true });

// ─── Path safety ────────────────────────────────────────────────────────────
// dataType/dataPointId/deviceId are interpolated into the Google API URL path.
// Without validation, %2F decodes to / and dot-segments get normalized,
// escaping into adjacent paths (dataPoints/../profile).

export const SEGMENT_RE = /^[A-Za-z0-9_-]+$/;
export const RESOURCE_NAME_RE = /^users\/(me|\d+)\/dataTypes\/[A-Za-z0-9_-]+\/dataPoints\/[A-Za-z0-9_-]+$/;

export const segErr = (s: string, what: string): ToolResult | null =>
  SEGMENT_RE.test(s) ? null : err(`${what} must consist of letters, digits, '-', or '_': ${JSON.stringify(s)}`);

export const pointIdErr = (id: string): ToolResult | null => {
  const valid = id.startsWith("users/") ? RESOURCE_NAME_RE.test(id) : SEGMENT_RE.test(id);
  return valid ? null : err(`data_point_id must be a path segment or users/{user}/dataTypes/{type}/dataPoints/{id}: ${JSON.stringify(id)}`);
};

/** Classify common upstream failures and attach actionable recovery steps. */
function apiErr(e: string): ToolResult {
  const lower = e.toLowerCase();
  const steps = (msg: string, s: string[]) => ({ content: [{ type: "text" as const, text: JSON.stringify({ error: msg, next_steps: s }, null, 2) }], isError: true });
  if (e.includes("HTTP 403") || lower.includes("forbidden") || lower.includes("permission")) return steps(e, ["Check OAuth scopes include the required permission", "Run oauth_health.py to re-authorize"]);
  if (lower.includes("filter")) return steps(e, ["Call describe_data_type for the correct filter syntax", "Use start_time/end_time params instead of manual filter"]);
  if (e.includes("HTTP 404") || lower.includes("not found")) return steps(e, ["Call list_data_types to see all 50 supported types", "Check the type ID is kebab-case (e.g. heart-rate, not heartRate)"]);
  if (e.includes("HTTP 400")) return steps(e, ["Check the request body format", "Call describe_data_type for field names"]);
  return err(e);
}

// ─── Tool handlers ───────────────────────────────────────────────────────────

type Handler = (auth: AuthState, args: any) => Promise<ToolResult>;

export const tools: Record<string, { description: string; inputSchema: any; handler: Handler }> = {};

/** Register one wire-visible tool definition.
 *
 * The registration object is the single source used for both `tools/list` and dispatch,
 * which prevents schema drift between discovery and execution.
 */
function reg(name: string, description: string, inputSchema: any, handler: Handler) {
  const canonical = TOOL_METADATA[name];
  tools[name] = {
    description: canonical?.description ?? description,
    inputSchema: canonical?.inputSchema ?? inputSchema,
    handler,
  };
}

// ─── Tool metadata (title + annotations) ────────────────────────────────────

export const toolMeta: Record<string, { title: string; annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } }> = Object.fromEntries(
  Object.entries(TOOL_METADATA).map(([name, meta]) => [name, { title: meta.title, annotations: meta.annotations }]),
);

// Discovery
reg("list_data_types", "List all 50 supported Google Health API v4/v4beta data types with their categories, supported operations, and key fields. Use this to discover what data is available before calling other tools.", {"properties": {"category": {"description": "Optional category filter (activity, cardiac, body, sleep, nutrition, respiratory, oxygen, temperature, clinical)","type": ["string","null"]}},"type": "object"}, async (_auth, { category }) => {
  const cat = (category || "").toLowerCase().trim();
  const matches = DATA_TYPES.filter((t) => !cat || t.category === cat);
  if (cat && matches.length === 0) return err(`Unknown category '${cat}'. Valid: ${categories().join(", ")}`);
  return ok({ count: matches.length, total: DATA_TYPES.length, categories: categories(), data_types: matches });
});

reg("describe_data_type", "Get detailed information about a specific data type: supported operations, filter syntax, page limits, rollup range, key response fields, and gotchas.", {"properties": {"data_type": {"description": "Data type ID (kebab-case, e.g. \"heart-rate\", \"daily-resting-heart-rate\")","type": "string"}},"required": ["data_type"],"type": "object"}, async (_auth, { data_type }) => {
  const info = findType(data_type?.trim());
  if (!info) return err(`Unknown data type '${data_type}'. Use list_data_types to see all 50 valid kebab-case IDs.`);
  const labels: Record<string, string> = {
    interval_start: "interval.start_time (RFC3339)", interval_civil_start: "interval.civil_start_time (date)",
    interval_end: "interval.end_time / civil_end_time", sample_physical: "sample_time.physical_time (RFC3339)",
    sample_civil: "sample_time.civil_time (date)", daily: "date (YYYY-MM-DD)", none: "none (no time filter)",
  };
  const suffixes: Record<string, string> = {
    interval_start: "interval.start_time", interval_civil_start: "interval.civil_start_time",
    interval_end: "interval.end_time", sample_physical: "sample_time.physical_time",
    sample_civil: "sample_time.civil_time", daily: "date",
  };
  const suffix = suffixes[info.time_field];
  const filterField = suffix ? `${info.filter_name}.${suffix}` : null;
  const sample = (info.time_field === "daily" || info.time_field === "interval_civil_start") ? "2026-07-01" : "2026-07-01T00:00:00Z";
  return ok({ ...info, time_field_label: labels[info.time_field] || info.time_field, filter_field: filterField, filter_example: filterField ? `${filterField} >= "${sample}"` : null });
});

// Data
reg("list_data_points", "List data points for any Google Health data type. Filter syntax depends on record type: Interval types use '{type}.interval.start_time >= \"RFC3339\" AND {type}.interval.start_time < \"RFC3339\"'; Sample types use '{type}.sample_time.physical_time >= \"RFC3339\"'; Daily types use '{type}.date >= \"YYYY-MM-DD\"'; Sleep uses 'sleep.interval.end_time'; Exercise/hydration-log/nutrition-log/irregular-rhythm-notification use '{type}.interval.civil_start_time >= \"YYYY-MM-DD\"'; ECG uses 'electrocardiogram.interval.start_time >= \"RFC3339\"' (only >=). In filters use snake_case (heart_rate), in data_type use kebab-case (heart-rate). Types without list support: floors, calories-in-heart-rate-zone, total-calories (use rollup instead). food and food-measurement-unit do not support filters. TIP: Use list_data_types to discover available types. Use dailyRollUp for steps/distance/floors totals (list returns intervals without values).", {"properties": {"data_type": {"description": "Data type ID (kebab-case): steps, sleep, heart-rate, active-energy-burned, oxygen-saturation, distance, exercise, weight, height, body-fat, blood-glucose, core-body-temperature, heart-rate-variability, daily-resting-heart-rate, daily-heart-rate-variability, daily-heart-rate-zones, daily-oxygen-saturation, daily-respiratory-rate, daily-sleep-temperature-derivations, daily-vo2-max, vo2-max, run-vo2-max, active-minutes, active-zone-minutes, activity-level, altitude, electrocardiogram, food, food-measurement-unit, hydration-log, irregular-rhythm-notification, nutrition-log, respiratory-rate-sleep-summary, sedentary-period, swim-lengths-data, time-in-heart-rate-zone","type": "string"},"end_time": {"description": "Optional end time (RFC3339 or YYYY-MM-DD). Used with start_time.","type": ["string","null"]},"filter": {"description": "Filter expression (AIP-160 syntax). Leave empty for types that don't support filters (food, food-measurement-unit). If provided, overrides any auto-built filter from start_time/end_time.","type": ["string","null"]},"page_size": {"description": "Page size (default 1440, max 10000; exercise/sleep max 25)","type": ["integer","null"]},"page_token": {"description": "Page token for pagination","type": ["string","null"]},"raw": {"description": "If true, return the full raw API response. Default false returns simplified output (strips dataSource/createTime/updateTime and empty objects from each point).","type": ["boolean","null"]},"start_time": {"description": "Optional start time (RFC3339 or YYYY-MM-DD). If provided with end_time, builds the filter automatically.","type": ["string","null"]}},"required": ["data_type"],"type": "object"}, async (auth, a) => {
  const bad = segErr(a.data_type, "data_type");
  if (bad) return bad;
  const unsupported = operationErr(a.data_type, "list");
  if (unsupported) return unsupported;
  const badPage = pageSizeErr(a.data_type, a.page_size);
  if (badPage) return err(badPage);
  let url = `${baseForType(a.data_type)}/dataTypes/${a.data_type}/dataPoints`;
  const params: string[] = [];
  const f = a.filter || (a.start_time ? buildFilter(a.data_type, a.start_time, a.end_time) : "");
  if (f) {
    const badFilter = filterErr(a.data_type, f);
    if (badFilter) return err(badFilter);
    params.push(`filter=${enc(f)}`);
  }
  if (a.page_size) params.push(`pageSize=${a.page_size}`);
  if (a.page_token) params.push(`pageToken=${enc(a.page_token)}`);
  if (a.data_source_family) {
    const badFamily = dataSourceFamilyErr(a.data_source_family, a.data_type, "list");
    if (badFamily) return err(badFamily);
    params.push(`dataSourceFamily=${enc(a.data_source_family)}`);
  }
  if (params.length) url += "?" + params.join("&");
  try {
    const v = await auth.apiGet(url);
    paginationHint(v); if (!a.raw) simplify(v);
    return ok(v);
  } catch (e: any) { return apiErr(e.message); }
});

reg("get_data_point", "Get a single data point by its ID.", {"properties": {"data_point_id": {"description": "Data point ID (from the name field of a listed data point)","type": "string"},"data_type": {"description": "Data type ID (kebab-case)","type": "string"},"raw": {"description": "If true, return the full raw API response. Default false returns simplified output.","type": ["boolean","null"]}},"required": ["data_type","data_point_id"],"type": "object"}, async (auth, a) => {
  const bad = segErr(a.data_type, "data_type") || pointIdErr(a.data_point_id);
  if (bad) return bad;
  const unsupported = operationErr(a.data_type, "get");
  if (unsupported) return unsupported;
  const url = a.data_point_id.startsWith("users/")
    ? `https://health.googleapis.com/${apiVersionForType(a.data_type)}/${a.data_point_id}`
    : `${baseForType(a.data_type)}/dataTypes/${a.data_type}/dataPoints/${a.data_point_id}`;
  try { const v = await auth.apiGet(url); if (!a.raw) simplify(v); return ok(v); }
  catch (e: any) { return apiErr(e.message); }
});

reg("reconcile_data_points", "Reconcile (deduplicate/merge) data points for a data type. Same filter syntax as list. Supports dataSourceFamily filter. This is a read-only operation (GET request).", {"properties": {"data_source_family": {"description": "Data source family: users/me/dataSourceFamilies/all-sources (default), users/me/dataSourceFamilies/google-wearables, users/me/dataSourceFamilies/google-sources","type": ["string","null"]},"data_type": {"description": "Data type ID (kebab-case)","type": "string"},"filter": {"description": "Filter expression (same syntax as list)","type": ["string","null"]},"page_size": {"description": "Page size","type": ["integer","null"]},"page_token": {"description": "Page token","type": ["string","null"]},"raw": {"description": "If true, return the full raw API response. Default false returns simplified output.","type": ["boolean","null"]}},"required": ["data_type"],"type": "object"}, async (auth, a) => {
  const bad = segErr(a.data_type, "data_type");
  if (bad) return bad;
  const unsupported = operationErr(a.data_type, "reconcile");
  if (unsupported) return unsupported;
  const badPage = pageSizeErr(a.data_type, a.page_size);
  if (badPage) return err(badPage);
  let url = `${baseForType(a.data_type)}/dataTypes/${a.data_type}/dataPoints:reconcile`;
  const params: string[] = [];
  if (a.filter) {
    const badFilter = filterErr(a.data_type, a.filter);
    if (badFilter) return err(badFilter);
    params.push(`filter=${enc(a.filter)}`);
  }
  if (a.page_size) params.push(`pageSize=${a.page_size}`);
  if (a.page_token) params.push(`pageToken=${enc(a.page_token)}`);
  if (a.data_source_family) {
    const badFamily = dataSourceFamilyErr(a.data_source_family);
    if (badFamily) return err(badFamily);
    params.push(`dataSourceFamily=${enc(a.data_source_family)}`);
  }
  if (params.length) url += "?" + params.join("&");
  try { const v = await auth.apiGet(url); paginationHint(v); if (!a.raw) simplify(v); return ok(v); }
  catch (e: any) { return apiErr(e.message); }
});

reg("sync_data_points", "Perform incremental synchronization (Delta Sync) for a data type using the reconcile endpoint. Automatically builds time filter for data created or updated after `since_time`. This is a read-only operation.", {"properties": {"data_source_family": {"description": "Data source family filter (optional)","type": ["string","null"]},"data_type": {"description": "Data type ID (kebab-case), e.g. steps, heart-rate, sleep, weight","type": "string"},"page_size": {"description": "Page size for pagination","type": ["integer","null"]},"page_token": {"description": "Page token for pagination","type": ["string","null"]},"raw": {"description": "If true, return the full raw API response. Default false returns simplified output.","type": ["boolean","null"]},"since_time": {"description": "Start timestamp for incremental sync (RFC3339, e.g. 2026-07-26T00:00:00Z or YYYY-MM-DD for daily types)","type": "string"},"until_time": {"description": "Optional end timestamp for sync window (RFC3339 or YYYY-MM-DD)","type": ["string","null"]}},"required": ["data_type","since_time"],"type": "object"}, async (auth, a) => {
  const bad = segErr(a.data_type, "data_type");
  if (bad) return bad;
  const unsupported = operationErr(a.data_type, "reconcile");
  if (unsupported) return unsupported;
  const badPage = pageSizeErr(a.data_type, a.page_size);
  if (badPage) return err(badPage);
  const f = buildFilter(a.data_type, a.since_time, a.until_time);
  let url = `${baseForType(a.data_type)}/dataTypes/${a.data_type}/dataPoints:reconcile?filter=${enc(f)}`;
  if (a.page_size) url += `&pageSize=${a.page_size}`;
  if (a.page_token) url += `&pageToken=${enc(a.page_token)}`;
  if (a.data_source_family) {
    const badFamily = dataSourceFamilyErr(a.data_source_family);
    if (badFamily) return err(badFamily);
    url += `&dataSourceFamily=${enc(a.data_source_family)}`;
  }
  try { const v = await auth.apiGet(url); paginationHint(v); if (!a.raw) simplify(v); return ok(v); }
  catch (e: any) { return apiErr(e.message); }
});

reg("rollup_data_points", "Aggregate data points into time buckets. Body: range (Interval with startTime/endTime RFC3339), windowSize (duration e.g. '3600s', '86400s'). Max range: 14 days for heart-rate/active-minutes/total-calories/calories-in-heart-rate-zone, 90 days for others. Response field: rollupDataPoints. Note: heart-rate, active-minutes, total-calories, calories-in-heart-rate-zone have a 14-day range limit.", {"properties": {"data_source_family": {"description": "Data source family (optional)","type": ["string","null"]},"data_type": {"description": "Data type ID (kebab-case): steps, heart-rate, active-energy-burned, distance, weight, altitude, body-fat, floors, total-calories, active-zone-minutes, sedentary-period, run-vo2-max, calories-in-heart-rate-zone, activity-level, nutrition-log, hydration-log, time-in-heart-rate-zone, active-minutes, swim-lengths-data, core-body-temperature, blood-glucose","type": "string"},"end_time": {"description": "Range end time (RFC3339, e.g. 2026-07-22T00:00:00Z)","type": "string"},"page_size": {"description": "Page size (default 1440, max 10000)","type": ["integer","null"]},"page_token": {"description": "Page token","type": ["string","null"]},"raw": {"description": "If true, return the full raw API response. Default false returns simplified output.","type": ["boolean","null"]},"start_time": {"description": "Range start time (RFC3339, e.g. 2026-07-15T00:00:00Z)","type": "string"},"window_size": {"description": "Window size as duration string (e.g. 3600s for hourly, 86400s for daily)","type": "string"}},"required": ["data_type","start_time","end_time","window_size"],"type": "object"}, async (auth, a) => {
  const bad = segErr(a.data_type, "data_type");
  if (bad) return bad;
  const unsupported = operationErr(a.data_type, "rollup");
  if (unsupported) return unsupported;
  if (!validRfc3339(a.start_time)) return err("Invalid start_time RFC3339");
  if (!validRfc3339(a.end_time)) return err("Invalid end_time RFC3339");
  const startMs = Date.parse(a.start_time), endMs = Date.parse(a.end_time);
  if (endMs <= startMs) return err("end_time must be after start_time");
  if ((durationSeconds(a.window_size) ?? 0) < 1) return err("window_size must be a positive duration string of at least 1s");
  const maxDays = findType(a.data_type)?.rollup_range_days ?? 90;
  if (endMs - startMs > maxDays * 86400000) return err(`rollup range exceeds the ${maxDays}-day maximum for data type '${a.data_type}'`);
  if (a.page_size !== undefined && (!Number.isInteger(a.page_size) || a.page_size < 1 || a.page_size > 10000)) return err("page_size must be between 1 and 10000");
  const body: any = { range: { startTime: a.start_time, endTime: a.end_time }, windowSize: a.window_size };
  if (a.page_size) body.pageSize = a.page_size;
  if (a.page_token) body.pageToken = a.page_token;
  if (a.data_source_family) {
    const badFamily = dataSourceFamilyErr(a.data_source_family);
    if (badFamily) return err(badFamily);
    body.dataSourceFamily = a.data_source_family;
  }
  try { const v = await auth.apiPostIdempotent(`${baseForType(a.data_type)}/dataTypes/${a.data_type}/dataPoints:rollUp`, body); paginationHint(v); if (!a.raw) simplify(v); return ok(v); }
  catch (e: any) { return apiErr(e.message); }
});

reg("daily_rollup_data_points", "Aggregate data points into daily buckets using civil (local) time. Range uses date objects: start/end with year/month/day. Response field: rollupDataPoints with civilStartTime/civilEndTime. Note: heart-rate, active-minutes, total-calories, calories-in-heart-rate-zone have a 14-day range limit.", {"properties": {"data_source_family": {"description": "Data source family (optional)","type": ["string","null"]},"data_type": {"description": "Data type ID (kebab-case): same as rollup","type": "string"},"end_date": {"description": "End date (YYYY-MM-DD, exclusive)","type": "string"},"page_size": {"description": "Page size","type": ["integer","null"]},"page_token": {"description": "Page token","type": ["string","null"]},"raw": {"description": "If true, return the full raw API response. Default false returns simplified output.","type": ["boolean","null"]},"start_date": {"description": "Start date (YYYY-MM-DD)","type": "string"},"window_size_days": {"description": "Window size in days (default 1)","type": ["integer","null"]}},"required": ["data_type","start_date","end_date"],"type": "object"}, async (auth, a) => {
  const bad = segErr(a.data_type, "data_type");
  if (bad) return bad;
  try {
    const unsupported = operationErr(a.data_type, "dailyRollup");
    if (unsupported) return unsupported;
    const start = parseDate(a.start_date), end = parseDate(a.end_date);
    if (end <= start) return err("end_date must be after start_date");
    const maxDays = findType(a.data_type)?.rollup_range_days ?? 90;
    const rangeDays = Math.round((end.getTime() - start.getTime()) / 86400000);
    if (rangeDays > maxDays) return err(`daily rollup range exceeds the ${maxDays}-day maximum for data type '${a.data_type}'; split the request into chunks`);
    const windowDays = a.window_size_days ?? 1;
    if (!Number.isInteger(windowDays) || windowDays <= 0) return err("window_size_days must be positive");
    const pageSize = a.page_size ?? maxDays;
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > maxDays) return err(`page_size must be between 1 and the ${maxDays}-day maximum for data type '${a.data_type}'`);
    if (windowDays * pageSize > maxDays) return err(`window_size_days * page_size must not exceed ${maxDays} days for data type '${a.data_type}'`);
    const body: any = { range: { start: { date: dateObj(start) }, end: { date: dateObj(end) } } };
    if (a.window_size_days) body.windowSizeDays = a.window_size_days;
    if (a.page_size) body.pageSize = a.page_size;
    if (a.page_token) body.pageToken = a.page_token;
    if (a.data_source_family) {
      const badFamily = dataSourceFamilyErr(a.data_source_family);
      if (badFamily) return err(badFamily);
      body.dataSourceFamily = a.data_source_family;
    }
    const v = await auth.apiPostIdempotent(`${baseForType(a.data_type)}/dataTypes/${a.data_type}/dataPoints:dailyRollUp`, body);
    paginationHint(v); if (!a.raw) simplify(v);
    return ok(v);
  } catch (e: any) { return e.message.includes("Invalid date") ? err(e.message) : apiErr(e.message); }
});

// Write
reg("create_data_point", "Create a new data point. Supported types: sleep, exercise, weight, height, body-fat, hydration-log, nutrition-log. Provide the DataPoint body as a JSON object. Example for weight: {\"weight\":{\"sampleTime\":{\"physicalTime\":\"2026-07-22T08:00:00Z\",\"utcOffset\":\"0s\"},\"weightGrams\":70000}}", {"properties": {"body": {"description": "The DataPoint body as JSON"},"data_type": {"description": "Data type ID (kebab-case): sleep, exercise, weight, height, body-fat, hydration-log, nutrition-log","type": "string"},"dry_run": {"description": "If true, show the API request that would be made without executing it.","type": ["boolean","null"]}},"required": ["data_type","body"],"type": "object"}, async (auth, a) => {
  const bad = segErr(a.data_type, "data_type");
  if (bad) return bad;
  const gate = writeGate(a);
  if (gate) return gate;
  const unsupported = operationErr(a.data_type, "create");
  if (unsupported) return unsupported;
  const url = `${baseForType(a.data_type)}/dataTypes/${a.data_type}/dataPoints`;
  if (a.dry_run) return ok({ dry_run: true, method: "POST", url, body: a.body });
  try { const v = await auth.apiPost(url, a.body); auth.cache.clear(); return ok(v); }
  catch (e: any) { return apiErr(e.message); }
});

reg("add_weight_sample", "Add a weight measurement in kg.", {"properties": {"dry_run": {"description": "If true, show the API request that would be made without executing it.","type": ["boolean","null"]},"timestamp": {"description": "Timestamp in RFC3339 format (defaults to current time if omitted)","type": ["string","null"]},"utc_offset": {"description": "UTC offset string (e.g. \"0s\", \"3600s\"). Default \"0s\".","type": ["string","null"]},"weight_kg": {"description": "Weight in kilograms (e.g. 70.0)","type": "number"}},"required": ["weight_kg"],"type": "object"}, async (auth, a) => {
  const gate = writeGate(a);
  if (gate) return gate;
  if (a.weight_kg <= 0 || a.weight_kg > 500) return err("weight_kg must be between 0 and 500 kg");
  if (a.timestamp && !validRfc3339(a.timestamp)) return err("Invalid timestamp RFC3339");
  const ts = a.timestamp || new Date().toISOString();
  const off = a.utc_offset || "0s";
  if (!validUtcOffset(off)) return err("utc_offset must be a duration string like \"0s\", \"3600s\", or \"-10800s\"");
  const body = { weight: { sampleTime: { physicalTime: ts, utcOffset: off }, weightGrams: Math.round(a.weight_kg * 1000) } };
  const url = `${BASE}/dataTypes/weight/dataPoints`;
  if (a.dry_run) return ok({ dry_run: true, method: "POST", url, body });
  try { const v = await auth.apiPost(url, body); auth.cache.clear(); return ok(v); }
  catch (e: any) { return apiErr(e.message); }
});

reg("add_hydration_log", "Log a hydration event (time of drinking). Note: Google Health API v4 does not support recording volume.", {"properties": {"dry_run": {"description": "If true, show the API request that would be made without executing it.","type": ["boolean","null"]},"end_time": {"description": "End timestamp in RFC3339 format (defaults to start_time)","type": ["string","null"]},"start_time": {"description": "Start timestamp in RFC3339 format (defaults to current time)","type": ["string","null"]},"utc_offset": {"description": "UTC offset string (e.g. \"0s\", \"3600s\"). Default \"0s\".","type": ["string","null"]}},"type": "object"}, async (auth, a) => {
  const gate = writeGate(a);
  if (gate) return gate;
  if (!Number.isFinite(a.amount_milliliters) || a.amount_milliliters < 0 || a.amount_milliliters > 100000) return err("amount_milliliters must be a finite number between 0 and 100000");
  if (a.start_time && !validRfc3339(a.start_time)) return err("Invalid start_time RFC3339");
  if (a.end_time && !validRfc3339(a.end_time)) return err("Invalid end_time RFC3339");
  const start = a.start_time || new Date().toISOString();
  let end = a.end_time || start;
  if (start === end) end = new Date(new Date(start).getTime() + 60000).toISOString();
  if (new Date(start) >= new Date(end)) return err("end_time must be after start_time");
  const off = a.utc_offset || "0s";
  if (!validUtcOffset(off)) return err("utc_offset must be a duration string like \"0s\", \"3600s\", or \"-10800s\"");
  const body = { hydrationLog: { amountConsumed: { milliliters: a.amount_milliliters }, interval: { startTime: start, startUtcOffset: off, endTime: end, endUtcOffset: off } } };
  const url = `${BASE}/dataTypes/hydration-log/dataPoints`;
  if (a.dry_run) return ok({ dry_run: true, method: "POST", url, body });
  try { const v = await auth.apiPost(url, body); auth.cache.clear(); return ok(v); }
  catch (e: any) { return apiErr(e.message); }
});

reg("add_sleep_session", "Log a sleep session specifying start and end times. The API does not support titles/notes on sleep sessions.", {"properties": {"dry_run": {"description": "If true, show the API request without executing it.","type": ["boolean","null"]},"end_time": {"description": "End timestamp in RFC3339 format (e.g. 2026-07-26T07:00:00Z)","type": "string"},"start_time": {"description": "Start timestamp in RFC3339 format (e.g. 2026-07-25T23:00:00Z)","type": "string"},"utc_offset": {"description": "UTC offset string (e.g. \"0s\", \"3600s\"). Default \"0s\".","type": ["string","null"]}},"required": ["start_time","end_time"],"type": "object"}, async (auth, a) => {
  const gate = writeGate(a);
  if (gate) return gate;
  if (!validRfc3339(a.start_time)) return err("Invalid start_time RFC3339");
  if (!validRfc3339(a.end_time)) return err("Invalid end_time RFC3339");
  if (new Date(a.start_time) >= new Date(a.end_time)) return err("end_time must be after start_time");
  const off = a.utc_offset || "0s";
  if (!validUtcOffset(off)) return err("utc_offset must be a duration string like \"0s\", \"3600s\", or \"-10800s\"");
  const body = { sleep: { interval: { startTime: a.start_time, startUtcOffset: off, endTime: a.end_time, endUtcOffset: off } } };
  const url = `${BASE}/dataTypes/sleep/dataPoints`;
  if (a.dry_run) return ok({ dry_run: true, method: "POST", url, body });
  try { const v = await auth.apiPost(url, body); auth.cache.clear(); return ok(v); }
  catch (e: any) { return apiErr(e.message); }
});

reg("add_exercise_session", "Log an exercise session (workout). Exercise types: RUNNING, WALKING, CYCLING, STRENGTH_TRAINING, SWIMMING, YOGA, TREADMILL, HIIT, etc. The API does not support titles/notes on exercise sessions.", {"properties": {"dry_run": {"description": "If true, show the API request without executing it.","type": ["boolean","null"]},"end_time": {"description": "End timestamp in RFC3339 format (e.g. 2026-07-26T10:30:00Z)","type": "string"},"exercise_type": {"description": "Exercise type (e.g. RUNNING, WALKING, CYCLING, STRENGTH_TRAINING, SWIMMING)","type": "string"},"start_time": {"description": "Start timestamp in RFC3339 format (e.g. 2026-07-26T10:00:00Z)","type": "string"},"utc_offset": {"description": "UTC offset string (e.g. \"0s\", \"3600s\"). Default \"0s\".","type": ["string","null"]}},"required": ["exercise_type","start_time","end_time"],"type": "object"}, async (auth, a) => {
  const gate = writeGate(a);
  if (gate) return gate;
  if (!validRfc3339(a.start_time)) return err("Invalid start_time RFC3339");
  if (!validRfc3339(a.end_time)) return err("Invalid end_time RFC3339");
  if (new Date(a.start_time) >= new Date(a.end_time)) return err("end_time must be after start_time");
  const off = a.utc_offset || "0s";
  if (!validUtcOffset(off)) return err("utc_offset must be a duration string like \"0s\", \"3600s\", or \"-10800s\"");
  if (a.metrics_summary !== undefined && a.metrics_summary !== null && (typeof a.metrics_summary !== "object" || Array.isArray(a.metrics_summary))) return err("metrics_summary must be a complete MetricsSummary JSON object");
  const exerciseType = a.exercise_type.toUpperCase();
  const displayName = a.display_name || exerciseType.split("_").filter(Boolean).map((part: string) => part[0] + part.slice(1).toLowerCase()).join(" ");
  const body = { exercise: { exerciseType, displayName, metricsSummary: a.metrics_summary ?? {}, interval: { startTime: a.start_time, startUtcOffset: off, endTime: a.end_time, endUtcOffset: off } } };
  const url = `${BASE}/dataTypes/exercise/dataPoints`;
  if (a.dry_run) return ok({ dry_run: true, method: "POST", url, body });
  try { const v = await auth.apiPost(url, body); auth.cache.clear(); return ok(v); }
  catch (e: any) { return apiErr(e.message); }
});

reg("add_nutrition_log", "Log a meal by type and time. The API only supports mealType and interval; nutrient details and food names are not supported.", {"properties": {"dry_run": {"description": "If true, show the API request without executing it.","type": ["boolean","null"]},"end_time": {"description": "End timestamp in RFC3339 format (defaults to start_time + 30min)","type": ["string","null"]},"meal_type": {"description": "Meal type: BREAKFAST, LUNCH, DINNER, SNACK","type": "string"},"start_time": {"description": "Start timestamp in RFC3339 format (defaults to current time)","type": ["string","null"]},"utc_offset": {"description": "UTC offset string (e.g. \"0s\", \"3600s\"). Default \"0s\".","type": ["string","null"]}},"required": ["meal_type"],"type": "object"}, async (auth, a) => {
  const gate = writeGate(a);
  if (gate) return gate;
  const valid = ["BREAKFAST","LUNCH","DINNER","SNACK"];
  if (!valid.includes(a.meal_type?.toUpperCase())) return err("meal_type must be one of: BREAKFAST, LUNCH, DINNER, SNACK");
  if (!a.food && !a.food_display_name) return err("either food or food_display_name is required for a nutrition log");
  for (const [value, name] of [[a.energy_kcal,"energy_kcal"],[a.energy_from_fat_kcal,"energy_from_fat_kcal"],[a.total_carbohydrate_grams,"total_carbohydrate_grams"],[a.total_fat_grams,"total_fat_grams"]] as const) {
    if (value !== undefined && value !== null) {
      const badQuantity = quantityErr(value, name);
      if (badQuantity) return err(badQuantity);
    }
  }
  if (a.nutrients !== undefined && a.nutrients !== null) {
    const badNutrients = nutrientsErr(a.nutrients);
    if (badNutrients) return err(badNutrients);
  }
  if (a.serving !== undefined && a.serving !== null) {
    if (typeof a.serving !== "object" || Array.isArray(a.serving)) return err("serving must be a complete FoodServing JSON object");
    if (typeof a.serving.foodMeasurementUnit !== "string" || a.serving.foodMeasurementUnit.length === 0) return err("serving.foodMeasurementUnit must be a non-empty string");
  }
  if (a.start_time && !validRfc3339(a.start_time)) return err("Invalid start_time RFC3339");
  if (a.end_time && !validRfc3339(a.end_time)) return err("Invalid end_time RFC3339");
  const start = a.start_time || new Date().toISOString();
  let end = a.end_time || start;
  if (start === end) end = new Date(new Date(start).getTime() + 1800000).toISOString();
  if (new Date(start) >= new Date(end)) return err("end_time must be after start_time");
  const off = a.utc_offset || "0s";
  if (!validUtcOffset(off)) return err("utc_offset must be a duration string like \"0s\", \"3600s\", or \"-10800s\"");
  const nutritionLog: any = { mealType: a.meal_type.toUpperCase(), interval: { startTime: start, startUtcOffset: off, endTime: end, endUtcOffset: off } };
  if (a.food_display_name) nutritionLog.foodDisplayName = a.food_display_name;
  if (a.food) nutritionLog.food = a.food;
  if (a.energy_kcal !== undefined && a.energy_kcal !== null) nutritionLog.energy = { kcal: a.energy_kcal };
  if (a.energy_from_fat_kcal !== undefined && a.energy_from_fat_kcal !== null) nutritionLog.energyFromFat = { kcal: a.energy_from_fat_kcal };
  if (a.total_carbohydrate_grams !== undefined && a.total_carbohydrate_grams !== null) nutritionLog.totalCarbohydrate = { grams: a.total_carbohydrate_grams };
  if (a.total_fat_grams !== undefined && a.total_fat_grams !== null) nutritionLog.totalFat = { grams: a.total_fat_grams };
  if (a.nutrients !== undefined && a.nutrients !== null) nutritionLog.nutrients = a.nutrients;
  if (a.serving !== undefined && a.serving !== null) nutritionLog.serving = a.serving;
  const body = { nutritionLog };
  const url = `${BASE}/dataTypes/nutrition-log/dataPoints`;
  if (a.dry_run) return ok({ dry_run: true, method: "POST", url, body });
  try { const v = await auth.apiPost(url, body); auth.cache.clear(); return ok(v); }
  catch (e: any) { return apiErr(e.message); }
});

reg("patch_data_point", "Update an existing data point. Provide data type, data point ID, and the fields to update as a JSON object.", {"properties": {"body": {"description": "Fields to update as JSON (DataPoint structure)"},"data_point_id": {"description": "Data point ID","type": "string"},"data_type": {"description": "Data type ID (kebab-case)","type": "string"}},"required": ["data_type","data_point_id","body"],"type": "object"}, async (auth, a) => {
  const bad = segErr(a.data_type, "data_type") || pointIdErr(a.data_point_id);
  if (bad) return bad;
  const gate = writeGate(a);
  if (gate) return gate;
  const unsupported = operationErr(a.data_type, "update");
  if (unsupported) return unsupported;
  const url = a.data_point_id.startsWith("users/")
    ? `https://health.googleapis.com/${apiVersionForType(a.data_type)}/${a.data_point_id}`
    : `${baseForType(a.data_type)}/dataTypes/${a.data_type}/dataPoints/${a.data_point_id}`;
  if (a.dry_run) return ok({ dry_run: true, method: "PATCH", url, body: a.body });
  try { const v = await auth.apiPatch(url, a.body); auth.cache.clear(); return ok(v); }
  catch (e: any) { return apiErr(e.message); }
});

// Delete
reg("delete_data_point", "Delete a single data point by its data type and data point ID.", {"properties": {"data_point_id": {"description": "Data point ID (from listed data point name or ID)","type": "string"},"data_type": {"description": "Data type ID (kebab-case)","type": "string"}},"required": ["data_type","data_point_id"],"type": "object"}, async (auth, a) => {
  const bad = segErr(a.data_type, "data_type") || pointIdErr(a.data_point_id);
  if (bad) return bad;
  const gate = writeGate(a);
  if (gate) return gate;
  const name = a.data_point_id.startsWith("users/") ? a.data_point_id : `users/me/dataTypes/${a.data_type}/dataPoints/${a.data_point_id}`;
  const url = `${baseForType(a.data_type)}/dataTypes/${a.data_type}/dataPoints:batchDelete`;
  const body = { names: [name] };
  if (a.dry_run) return ok({ dry_run: true, method: "POST", url, body });
  try { const v = await auth.apiPostIdempotent(url, body); auth.cache.clear(); return ok(v); }
  catch (e: any) { return apiErr(e.message); }
});

reg("batch_delete_data_points", "Delete multiple data points by their full resource names. Max 10000 per request. Supported types: sleep, exercise, weight, height, body-fat, hydration-log, nutrition-log.", {"properties": {"data_type": {"description": "Data type ID (kebab-case), or '-' for cross-type delete","type": "string"},"names": {"description": "List of full resource names to delete (e.g. [\"users/me/dataTypes/weight/dataPoints/123456\"])","items": {"type": "string"},"type": "array"}},"required": ["data_type","names"],"type": "object"}, async (auth, a) => {
  const bad = segErr(a.data_type, "data_type");
  if (bad) return bad;
  const gate = writeGate(a);
  if (gate) return gate;
  if (a.data_type !== "-") {
    const unsupported = operationErr(a.data_type, "batchDelete");
    if (unsupported) return unsupported;
  }
  for (const n of a.names || []) {
    if (!RESOURCE_NAME_RE.test(n)) return err(`names must have the form users/{user}/dataTypes/{type}/dataPoints/{id}: ${JSON.stringify(n)}`);
  }
  const url = `${baseForType(a.data_type)}/dataTypes/${a.data_type}/dataPoints:batchDelete`;
  const body = { names: a.names };
  if (a.dry_run) return ok({ dry_run: true, method: "POST", url, body });
  try { const v = await auth.apiPostIdempotent(url, body); auth.cache.clear(); return ok(v); }
  catch (e: any) { return apiErr(e.message); }
});

reg("delete_by_filter", "Delete all data points matching a filter. Use with caution - this is destructive.", {"properties": {"data_type": {"description": "Data type (kebab-case)","type": "string"},"filter": {"description": "AIP-160 filter expression","type": "string"},"max_count": {"description": "Maximum number of points to delete (default 100, max 10000)","type": ["integer","null"]}},"required": ["data_type","filter"],"type": "object"}, async (auth, a) => {
  const bad = segErr(a.data_type, "data_type");
  if (bad) return bad;
  const gate = writeGate(a);
  if (gate) return gate;
  const badFilter = filterErr(a.data_type, a.filter);
  if (badFilter) return err(badFilter);
  const maxCount = Math.min(Math.max(a.max_count || 100, 1), 10000);
  const names: string[] = [];
  let pageToken: string | undefined;
  while (true) {
    const ps = ["sleep","exercise"].includes(a.data_type) ? 25 : 100;
    let url = `${baseForType(a.data_type)}/dataTypes/${a.data_type}/dataPoints?filter=${enc(a.filter)}&pageSize=${ps}`;
    if (pageToken) url += `&pageToken=${enc(pageToken)}`;
    let v: any;
    try { v = await auth.apiGet(url); } catch (e: any) { return apiErr(e.message); }
    for (const p of v.dataPoints || []) { if (p.name) { names.push(p.name); if (names.length >= maxCount) break; } }
    if (names.length >= maxCount || !v.nextPageToken) break;
    pageToken = v.nextPageToken;
  }
  if (!names.length) return ok({ deleted_count: 0, message: "No data points matched the filter" });
  if (a.dry_run) return ok({ dry_run: true, matched_count: names.length, names, message: "No data was deleted. Call again with dry_run=false, confirm_write=true, and GOOGLE_HEALTH_ENABLE_WRITES=true to execute." });
  let deleted = 0;
  for (let i = 0; i < names.length; i += 10000) {
    const chunk = names.slice(i, i + 10000);
    try { await auth.apiPostIdempotent(`${baseForType(a.data_type)}/dataTypes/${a.data_type}/dataPoints:batchDelete`, { names: chunk }); deleted += chunk.length; }
    catch (e: any) { return ok({ deleted_count: deleted, error: `Batch delete failed after ${deleted}: ${e.message}` }); }
  }
  auth.cache.clear();
  return ok({ deleted_count: deleted, data_type: a.data_type, filter: a.filter });
});

// Export
reg("export_exercise_tcx", "Export an exercise data point as TCX (Training Center XML). Requires both activity_and_fitness.readonly and location.readonly scopes. Add ?alt=media for raw TCX download.", {"properties": {"data_point_id": {"description": "Data point ID of the exercise (numeric)","type": "string"},"partial_data": {"description": "Include partial data when GPS unavailable (default false)","type": ["boolean","null"]}},"required": ["data_point_id"],"type": "object"}, async (auth, a) => {
  const bad = pointIdErr(a.data_point_id);
  if (bad) return bad;
  let url = `${BASE}/dataTypes/exercise/dataPoints/${a.data_point_id}:exportExerciseTcx?alt=media`;
  if (a.partial_data) url += "&partialData=true";
  try { return ok(await auth.apiGet(url)); } catch (e: any) { return apiErr(e.message); }
});

// Profile & devices
for (const [name, path, desc] of [
  ["get_profile", "profile", "Get the user's Google Health profile (name, birthdate, gender, etc)."],
  ["get_settings", "settings", "Get the user's Google Health settings (units, preferences)."],
  ["get_identity", "identity", "Get the user's Google Health identity information."],
  ["get_irn_profile", "irnProfile", "Get the user's Irregular Rhythm Notification profile."],
  ["list_paired_devices", "pairedDevices", "List all devices paired with the user's Google Health account."],
] as const) {
  reg(name, desc, { type: "object", properties: {} }, async (auth) => {
    try { return ok(await auth.apiGet(`${BASE}/${path}`)); } catch (e: any) { return apiErr(e.message); }
  });
}

reg("get_paired_device", "Get details of a specific paired device.", {"properties": {"device_id": {"description": "Device ID","type": "string"}},"required": ["device_id"],"type": "object"}, async (auth, a) => {
  const bad = segErr(a.device_id, "device_id");
  if (bad) return bad;
  try { return ok(await auth.apiGet(`${BASE}/pairedDevices/${a.device_id}`)); } catch (e: any) { return apiErr(e.message); }
});

reg("update_profile", "Update the user's Google Health profile fields. Provide fields as a JSON object.", {"properties": {"body": {"description": "Profile fields to update as JSON"}},"required": ["body"],"type": "object"}, async (auth, a) => {
  const gate = writeGate(a);
  if (gate) return gate;
  const url = `${BASE}/profile`;
  if (a.dry_run) return ok({ dry_run: true, method: "PATCH", url, body: a.body });
  try { const v = await auth.apiPatch(url, a.body); auth.cache.clear(); return ok(v); } catch (e: any) { return apiErr(e.message); }
});

reg("update_settings", "Update the user's Google Health settings. Provide fields as a JSON object.", {"properties": {"body": {"description": "Settings fields to update as JSON"}},"required": ["body"],"type": "object"}, async (auth, a) => {
  const gate = writeGate(a);
  if (gate) return gate;
  const url = `${BASE}/settings`;
  if (a.dry_run) return ok({ dry_run: true, method: "PATCH", url, body: a.body });
  try { const v = await auth.apiPatch(url, a.body); auth.cache.clear(); return ok(v); } catch (e: any) { return apiErr(e.message); }
});

// Analytics
reg("clear_cache", "Clear in-memory response cache to force fresh live API fetches on subsequent queries.", {"properties": {},"type": "object"}, async (auth) => {
  auth.cache.clear();
  return ok({ success: true, message: "In-memory response cache cleared" });
});

reg("get_temperature_summary", "Get core body temperature and daily sleep temperature derivations for a period.", {"properties": {"end_date": {"description": "End date (YYYY-MM-DD)","type": "string"},"start_date": {"description": "Start date (YYYY-MM-DD)","type": "string"}},"required": ["start_date","end_date"],"type": "object"}, async (auth, a) => {
  try {
    const start = parseDate(a.start_date), endExcl = fmt(addDays(parseDate(a.end_date), 1));
    const [core, sleepTemp] = await Promise.all([
      auth.apiGet(`${BASE}/dataTypes/core-body-temperature/dataPoints?filter=${enc(`core_body_temperature.sample_time.physical_time >= "${a.start_date}T00:00:00Z" AND core_body_temperature.sample_time.physical_time < "${endExcl}T00:00:00Z"`)}&pageSize=100`).catch(() => null),
      auth.apiGet(`${BASE}/dataTypes/daily-sleep-temperature-derivations/dataPoints?filter=${enc(`daily_sleep_temperature_derivations.date >= "${a.start_date}" AND daily_sleep_temperature_derivations.date < "${endExcl}"`)}&pageSize=100`).catch(() => null),
    ]);
    return ok({ period: { start_date: a.start_date, end_date: a.end_date }, core_body_temperature: core, daily_sleep_temperature_derivations: sleepTemp, note: "Google Health API v4 core-body-temperature is read-only; entries are synced automatically from connected wearables." });
  } catch (e: any) { return e.message.includes("Invalid date") ? err(e.message) : apiErr(e.message); }
});

reg("get_trends", "Get daily time series for a health metric over a date range. Returns per-day aggregated values. Only works with dailyRollUp-compatible types. Use list_data_types to check.", {"properties": {"data_type": {"description": "Data type (e.g. steps, heart-rate, active-energy-burned, distance, floors)","type": "string"},"end_date": {"description": "End date (YYYY-MM-DD)","type": "string"},"start_date": {"description": "Start date (YYYY-MM-DD)","type": "string"}},"required": ["data_type","start_date","end_date"],"type": "object"}, async (auth, a) => {
  const badType = segErr(a.data_type, "data_type");
  if (badType) return badType;
  try {
    const start = parseDate(a.start_date), end = parseDate(a.end_date);
    if (start > end) return err("end_date must be on or after start_date");
    const body = { range: { start: { date: dateObj(start) }, end: { date: dateObj(addDays(end, 1)) } }, windowSizeDays: 1 };
    const v = await auth.apiPostIdempotent(`${baseForType(a.data_type)}/dataTypes/${a.data_type}/dataPoints:dailyRollUp`, body);
    const camel = a.data_type.replace(/-/g, "_").replace(/_([a-z])/g, (_: any, c: string) => c.toUpperCase());
    const series = (v.rollupDataPoints || []).map((p: any) => ({
      date: p.civilStartTime?.date ? `${p.civilStartTime.date.year}-${String(p.civilStartTime.date.month).padStart(2,"0")}-${String(p.civilStartTime.date.day).padStart(2,"0")}` : "",
      value: p[camel],
    }));
    return ok({ data_type: a.data_type, start_date: a.start_date, end_date: a.end_date, days: series.length, series });
  } catch (e: any) { return e.message.includes("Invalid date") ? err(e.message) : apiErr(e.message); }
});

reg("compare_health_periods", "Compare health metrics (steps, active calories, etc.) between two date ranges (Period A vs Period B).", {"properties": {"period_a_end": {"description": "End date for Period A (YYYY-MM-DD)","type": "string"},"period_a_start": {"description": "Start date for Period A (YYYY-MM-DD)","type": "string"},"period_b_end": {"description": "End date for Period B (YYYY-MM-DD)","type": "string"},"period_b_start": {"description": "Start date for Period B (YYYY-MM-DD)","type": "string"}},"required": ["period_a_start","period_a_end","period_b_start","period_b_end"],"type": "object"}, async (auth, a) => {
  try {
    const [sa, sb] = await Promise.all([
      periodSummary(auth, parseDate(a.period_a_start), parseDate(a.period_a_end)),
      periodSummary(auth, parseDate(a.period_b_start), parseDate(a.period_b_end)),
    ]);
    const keys = ["avg_daily_steps","avg_daily_active_calories_kcal","avg_daily_total_calories_kcal","avg_daily_distance_km","avg_daily_floors","avg_heart_rate_bpm","avg_sleep_minutes","avg_deep_sleep_minutes","avg_rem_sleep_minutes","avg_awake_minutes","avg_sleep_efficiency_pct","avg_hrv_ms","avg_resting_hr_bpm"];
    const delta: any = {};
    for (const k of keys) {
      const va = num(sa[k]), vb = num(sb[k]), diff = vb - va;
      delta[k] = { period_a: va, period_b: vb, diff: round2(diff), percentage_change: `${(va ? (diff/va)*100 : 0).toFixed(1)}%` };
    }
    return ok({ period_a: { start: a.period_a_start, end: a.period_a_end, metrics: sa }, period_b: { start: a.period_b_start, end: a.period_b_end, metrics: sb }, comparison_delta: delta });
  } catch (e: any) { return e.message.includes("Invalid date") ? err(e.message) : apiErr(e.message); }
});

async function periodSummary(auth: AuthState, start: Date, end: Date): Promise<any> {
  const ss = fmt(start), es = fmt(addDays(end, 1));
  const days = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
  const metrics = [["steps","countSum"],["active-energy-burned","kcalSum"],["total-calories","kcalSum"],["distance","millimetersSum"],["floors","countSum"],["heart-rate","beatsPerMinuteAvg"]];
  const rollups = await Promise.all(metrics.map(([dt]) =>
    auth.apiPostIdempotent(`${baseForType(dt)}/dataTypes/${dt}/dataPoints:dailyRollUp`, { range: { start: { date: dateObj(start) }, end: { date: dateObj(addDays(end, 1)) } } }).catch(() => null)
  ));
  const sum = (i: number, path: string) => (rollups[i]?.rollupDataPoints || []).reduce((s: number, p: any) => s + num(getPath(p, path)), 0);
  const avg = (i: number, path: string) => { const pts = rollups[i]?.rollupDataPoints || []; const vals = pts.map((p: any) => num(getPath(p, path))).filter((v: number) => v > 0); return vals.length ? vals.reduce((a: number, b: number) => a + b, 0) / vals.length : 0; };

  // Sleep
  let sleepPts: any[] = [];
  try {
    let pt: string | undefined;
    while (true) {
      let url = `${BASE}/dataTypes/sleep/dataPoints?filter=${enc(`sleep.interval.civil_end_time >= "${ss}" AND sleep.interval.civil_end_time < "${es}"`)}&pageSize=25`;
      if (pt) url += `&pageToken=${enc(pt)}`;
      const v = await auth.apiGet(url);
      sleepPts.push(...(v.dataPoints || []));
      if (!v.nextPageToken) break;
      pt = v.nextPageToken;
    }
  } catch {}

  let totalSleep = 0, sessions = 0, deep = 0, rem = 0, awake = 0, inPeriod = 0;
  for (const p of sleepPts) {
    const s = p.sleep?.summary;
    if (!s) continue;
    sessions++;
    totalSleep += num(s.minutesAsleep);
    inPeriod += num(s.minutesInSleepPeriod);
    awake += num(s.minutesAwake);
    for (const st of s.stagesSummary || []) { if (st.type === "DEEP") deep += num(st.minutes); if (st.type === "REM") rem += num(st.minutes); }
  }

  // HRV + RHR
  const [hrvResp, rhrResp] = await Promise.all([
    auth.apiGet(`${BASE}/dataTypes/daily-heart-rate-variability/dataPoints?filter=${enc(`daily_heart_rate_variability.date >= "${ss}" AND daily_heart_rate_variability.date < "${es}"`)}&pageSize=100`).catch(() => null),
    auth.apiGet(`${BASE}/dataTypes/daily-resting-heart-rate/dataPoints?filter=${enc(`daily_resting_heart_rate.date >= "${ss}" AND daily_resting_heart_rate.date < "${es}"`)}&pageSize=100`).catch(() => null),
  ]);
  const hrvVals = (hrvResp?.dataPoints || []).map((p: any) => num(p.dailyHeartRateVariability?.averageHeartRateVariabilityMilliseconds)).filter((v: number) => v > 0);
  const rhrVals = (rhrResp?.dataPoints || []).map((p: any) => num(p.dailyRestingHeartRate?.beatsPerMinute)).filter((v: number) => v > 0);
  const avgArr = (a: number[]) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;

  return {
    days_count: days,
    total_steps: sum(0, "steps.countSum"), avg_daily_steps: Math.round(sum(0, "steps.countSum") / days),
    total_active_calories_kcal: round1(sum(1, "activeEnergyBurned.kcalSum")), avg_daily_active_calories_kcal: round1(sum(1, "activeEnergyBurned.kcalSum") / days),
    total_calories_kcal: round1(sum(2, "totalCalories.kcalSum")), avg_daily_total_calories_kcal: round1(sum(2, "totalCalories.kcalSum") / days),
    total_distance_km: round2(sum(3, "distance.millimetersSum") / 1e6), avg_daily_distance_km: round2(sum(3, "distance.millimetersSum") / 1e6 / days),
    total_floors: sum(4, "floors.countSum"), avg_daily_floors: Math.round(sum(4, "floors.countSum") / days),
    avg_heart_rate_bpm: round1(avg(5, "heartRate.beatsPerMinuteAvg")),
    sleep_sessions: sessions, total_sleep_minutes: totalSleep,
    avg_sleep_minutes: sessions ? Math.round(totalSleep / sessions) : 0,
    avg_deep_sleep_minutes: sessions ? Math.round(deep / sessions) : 0,
    avg_rem_sleep_minutes: sessions ? Math.round(rem / sessions) : 0,
    avg_awake_minutes: sessions ? Math.round(awake / sessions) : 0,
    avg_sleep_efficiency_pct: inPeriod ? round1(totalSleep / inPeriod * 100) : 0,
    avg_hrv_ms: round1(avgArr(hrvVals)), avg_resting_hr_bpm: round1(avgArr(rhrVals)),
  };
}

/** Walk a small dot-separated object path used by analytics extraction. */
function getPath(obj: any, path: string): any {
  return path.split(".").reduce((o, k) => o?.[k], obj);
}

reg("get_hrv_recovery_trend", "Analyze HRV (Heart Rate Variability) and resting heart rate trends over past N days to evaluate physical recovery status.", {"properties": {"days": {"description": "Number of past days to analyze (default 14, max 90)","type": ["integer","null"]},"end_date": {"description": "End date (YYYY-MM-DD, defaults to today)","type": ["string","null"]}},"type": "object"}, async (auth, a) => {
  const daysCount = Math.min(Math.max(a.days || 14, 1), 90);
  const end = a.end_date ? parseDate(a.end_date) : todayCivil();
  const start = addDays(end, -(daysCount - 1));
  const endExcl = fmt(addDays(end, 1));
  const [hrvResp, rhrResp] = await Promise.all([
    auth.apiGet(`${BASE}/dataTypes/daily-heart-rate-variability/dataPoints?filter=${enc(`daily_heart_rate_variability.date >= "${fmt(start)}" AND daily_heart_rate_variability.date < "${endExcl}"`)}&pageSize=100`).catch(() => null),
    auth.apiGet(`${BASE}/dataTypes/daily-resting-heart-rate/dataPoints?filter=${enc(`daily_resting_heart_rate.date >= "${fmt(start)}" AND daily_resting_heart_rate.date < "${endExcl}"`)}&pageSize=100`).catch(() => null),
  ]);

  const hrvDaily: any[] = [], rhrDaily: any[] = [];
  for (const p of hrvResp?.dataPoints || []) {
    const h = p.dailyHeartRateVariability;
    const v = num(h?.averageHeartRateVariabilityMilliseconds);
    if (!v) continue;
    const d = h?.date;
    hrvDaily.push({ date: d ? `${d.year}-${String(d.month).padStart(2,"0")}-${String(d.day).padStart(2,"0")}` : "", avg_hrv_ms: v, entropy: h?.entropy ?? null, deep_sleep_hrv_ms: h?.deepSleepRootMeanSquareOfSuccessiveDifferencesMilliseconds ?? null, non_rem_hr_bpm: h?.nonRemHeartRateBeatsPerMinute ?? null });
  }
  for (const p of rhrResp?.dataPoints || []) {
    const r = p.dailyRestingHeartRate;
    const v = num(r?.beatsPerMinute);
    if (!v) continue;
    const d = r?.date;
    rhrDaily.push({ date: d ? `${d.year}-${String(d.month).padStart(2,"0")}-${String(d.day).padStart(2,"0")}` : "", bpm: v, calculation_method: r?.dailyRestingHeartRateMetadata?.calculationMethod ?? null });
  }

  hrvDaily.sort((a, b) => a.date.localeCompare(b.date));
  rhrDaily.sort((a, b) => a.date.localeCompare(b.date));
  const hrvVals = hrvDaily.map((d) => d.avg_hrv_ms);
  const rhrVals = rhrDaily.map((d) => d.bpm);
  const avgA = (a: number[]) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
  const hrvAvg = avgA(hrvVals), rhrAvg = avgA(rhrVals);

  let readiness: string, blHrv = 0, blRhr = 0, curHrv = hrvAvg, curRhr = rhrAvg, blLabel: string;
  if (hrvDaily.length >= 4) {
    const blEnd = hrvDaily.length - 3;
    blLabel = `first ${blEnd} days`;
    blHrv = avgA(hrvDaily.slice(0, blEnd).map((d) => d.avg_hrv_ms));
    blRhr = rhrDaily.length >= 4 ? avgA(rhrDaily.slice(0, rhrDaily.length - 3).map((d) => d.bpm)) : avgA(rhrVals);
    curHrv = avgA(hrvDaily.slice(blEnd).map((d) => d.avg_hrv_ms));
    curRhr = avgA(rhrDaily.slice(-3).map((d) => d.bpm));
    readiness = curHrv >= blHrv * 0.95 && (!blRhr || curRhr <= blRhr * 1.05) ? "HIGH" : curHrv >= blHrv * 0.85 ? "MODERATE" : "LOW / RECOVERY NEEDED";
  } else {
    blLabel = "first 7 days";
    readiness = hrvAvg > 50 && rhrAvg > 0 && rhrAvg < 65 ? "HIGH" : hrvAvg > 30 ? "MODERATE" : "LOW / RECOVERY NEEDED";
  }

  return ok({
    period: { start_date: fmt(start), end_date: fmt(end), days: daysCount },
    hrv_metrics: { sample_count: hrvVals.length, avg_hrv_ms: round1(hrvAvg), min_hrv_ms: hrvVals.length ? Math.min(...hrvVals) : 0, max_hrv_ms: hrvVals.length ? Math.max(...hrvVals) : 0 },
    resting_hr_metrics: { sample_count: rhrVals.length, avg_bpm: round1(rhrAvg), min_bpm: rhrVals.length ? Math.min(...rhrVals) : 0, max_bpm: rhrVals.length ? Math.max(...rhrVals) : 0 },
    baseline: { period: blLabel, hrv_avg_ms: round1(blHrv), rhr_avg_bpm: round1(blRhr), data_sufficient: hrvDaily.length >= 4 },
    current: { period: "last 3 days", hrv_avg_ms: round1(curHrv), rhr_avg_bpm: round1(curRhr) },
    daily_hrv: hrvDaily, daily_rhr: rhrDaily, readiness_assessment: readiness,
  });
});

// Summary
// Summary rollup specifications: `[dataType, responseValueField, outputKey]`.
// Keeping this table explicit avoids scattering upstream field-name knowledge through the fan-out loop.
const ROLLUP_SPECS: [string, string, string][] = [
  ["steps","steps","steps"],["heart-rate","heartRate","heart_rate"],["active-energy-burned","activeEnergyBurned","active_calories"],
  ["total-calories","totalCalories","total_calories"],["distance","distance","distance"],["active-minutes","activeMinutes","active_minutes"],
  ["active-zone-minutes","activeZoneMinutes","active_zone_minutes"],["floors","floors","floors"],
  ["time-in-heart-rate-zone","timeInHeartRateZone","time_in_heart_rate_zone"],["calories-in-heart-rate-zone","caloriesInHeartRateZone","calories_in_heart_rate_zone"],
  ["altitude","altitude","altitude"],["swim-lengths-data","swimLengthsData","swim_lengths"],["weight","weight","weight_rollup"],
  ["body-fat","bodyFat","body_fat"],["blood-glucose","bloodGlucose","blood_glucose"],["core-body-temperature","coreBodyTemperature","core_body_temperature"],
  ["run-vo2-max","runVo2Max","run_vo2_max"],["sedentary-period","sedentaryPeriod","sedentary_period"],["nutrition-log","nutritionLog","nutrition_log"],["hydration-log","hydrationLog","hydration_log"],
];
// Daily specifications: `[dataType, filterName, responseValueField, outputKey]`.
const DAILY_SPECS: [string, string, string, string][] = [
  ["daily-resting-heart-rate","daily_resting_heart_rate","dailyRestingHeartRate","resting_heart_rate"],
  ["daily-heart-rate-variability","daily_heart_rate_variability","dailyHeartRateVariability","heart_rate_variability"],
  ["daily-oxygen-saturation","daily_oxygen_saturation","dailyOxygenSaturation","oxygen_saturation"],
  ["daily-respiratory-rate","daily_respiratory_rate","dailyRespiratoryRate","respiratory_rate"],
  ["daily-sleep-temperature-derivations","daily_sleep_temperature_derivations","dailySleepTemperatureDerivations","sleep_temperature"],
  ["daily-vo2-max","daily_vo2_max","dailyVo2Max","daily_vo2_max"],
  ["daily-heart-rate-zones","daily_heart_rate_zones","dailyHeartRateZones","daily_heart_rate_zones"],
];
// Civil-time sample specifications: `[dataType, filterName, responseValueField, outputKey]`.
const SAMPLE_SPECS: [string, string, string, string][] = [
  ["vo2-max","vo2_max","vo2Max","vo2_max"],["heart-rate-variability","heart_rate_variability","heartRateVariability","hrv_sample"],
  ["oxygen-saturation","oxygen_saturation","oxygenSaturation","spo2_sample"],["respiratory-rate-sleep-summary","respiratory_rate_sleep_summary","respiratoryRateSleepSummary","respiratory_rate_sleep"],
];

/** Build the canonical daily summary with bounded fan-out and per-metric error collection. */
async function buildDailySummary(auth: AuthState, date: Date): Promise<any> {
  const ds = fmt(date), ns = fmt(addDays(date, 1));
  const summary: any = { date: ds };
  const errors: string[] = [];
  const body = { range: { start: { date: dateObj(date) }, end: { date: dateObj(addDays(date, 1)) } }, windowSizeDays: 1 };

  const tasks: Promise<void>[] = [];
  const CONCURRENCY = 10;
  let idx = 0;
  const allTasks: (() => Promise<void>)[] = [];

  for (const [dt, field, key] of ROLLUP_SPECS) {
    allTasks.push(async () => {
      try { const v = await auth.apiPostIdempotent(`${baseForType(dt)}/dataTypes/${dt}/dataPoints:dailyRollUp`, body); summary[key] = v.rollupDataPoints?.[0]?.[field] ?? null; }
      catch (e: any) { errors.push(`${dt}: ${e.message}`); }
    });
  }
  for (const [dt, ff, df, key] of DAILY_SPECS) {
    allTasks.push(async () => {
      try { const v = await auth.apiGet(`${baseForType(dt)}/dataTypes/${dt}/dataPoints?filter=${enc(`${ff}.date >= "${ds}" AND ${ff}.date < "${ns}"`)}&pageSize=1`); summary[key] = v.dataPoints?.[0]?.[df] ?? null; }
      catch (e: any) { errors.push(`${dt}: ${e.message}`); }
    });
  }
  for (const [dt, ff, df, key] of SAMPLE_SPECS) {
    allTasks.push(async () => {
      try { const v = await auth.apiGet(`${baseForType(dt)}/dataTypes/${dt}/dataPoints?filter=${enc(`${ff}.sample_time.civil_time >= "${ds}" AND ${ff}.sample_time.civil_time < "${ns}"`)}&pageSize=1`); summary[key] = v.dataPoints?.[0]?.[df] ?? null; }
      catch (e: any) { errors.push(`${dt}: ${e.message}`); }
    });
  }
  // Sleep
  allTasks.push(async () => {
    try {
      const v = await auth.apiGet(`${BASE}/dataTypes/sleep/dataPoints?filter=${enc(`sleep.interval.civil_end_time >= "${ds}" AND sleep.interval.civil_end_time < "${ns}"`)}&pageSize=5`);
      const sleeps = (v.dataPoints || []).map((p: any) => p.sleep).filter(Boolean).map((s: any) => ({ start: s.interval?.startTime, end: s.interval?.endTime, startUtcOffset: s.interval?.startUtcOffset, endUtcOffset: s.interval?.endUtcOffset, type: s.type, stages: s.stages, summary: s.summary, metadata: s.metadata }));
      if (sleeps.length) summary.sleep = sleeps;
    } catch (e: any) { errors.push(`sleep: ${e.message}`); }
  });
  // Exercise
  allTasks.push(async () => {
    try {
      const v = await auth.apiGet(`${BASE}/dataTypes/exercise/dataPoints?filter=${enc(`exercise.interval.civil_start_time >= "${ds}" AND exercise.interval.civil_start_time < "${ns}"`)}&pageSize=25`);
      const ex = (v.dataPoints || []).map((p: any) => p.exercise).filter(Boolean).map((e: any) => ({ type: e.exerciseType, name: e.displayName, start: e.interval?.startTime, end: e.interval?.endTime, startUtcOffset: e.interval?.startUtcOffset, endUtcOffset: e.interval?.endUtcOffset, duration: e.activeDuration, metrics: e.metricsSummary, metadata: e.exerciseMetadata }));
      if (ex.length) summary.exercise = ex;
    } catch (e: any) { errors.push(`exercise: ${e.message}`); }
  });
  // Activity levels
  allTasks.push(async () => {
    try {
      const v = await auth.apiGet(`${BASE}/dataTypes/activity-level/dataPoints?filter=${enc(`activity_level.interval.start_time >= "${ds}T00:00:00Z" AND activity_level.interval.start_time < "${ns}T00:00:00Z"`)}&pageSize=50`);
      const levels = (v.dataPoints || []).map((p: any) => p.activityLevel).filter(Boolean);
      if (levels.length) summary.activity_levels = levels;
    } catch (e: any) { errors.push(`activity-level: ${e.message}`); }
  });

  // Run with concurrency limit
  const queue = [...allTasks];
  const workers = Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
    while (queue.length) { const task = queue.shift(); if (task) await task(); }
  });
  await Promise.all(workers);

  if (errors.length) summary._errors = errors;
  return summary;
}

/** Apply the 120-second summary cache around the expensive live fan-out. */
async function dailySummary(auth: AuthState, date: Date): Promise<ToolResult> {
  const key = `summary:${fmt(date)}`;
  const cached = auth.cache.get(key);
  if (cached) return ok({ ...cached, _cached: true });
  const summary = await buildDailySummary(auth, date);
  auth.cache.set(key, summary);
  return ok(summary);
}

reg("summary", "Full health summary for any date: steps, heart rate (avg/min/max/resting), calories (active/total), distance, active minutes, active zone minutes, floors, sleep (stages + summary), exercises, HRV, SpO2, respiratory rate, sleep temperature, weight, VO2max, nutrition, hydration, sedentary periods, activity levels. `today` and `yesterday` are shortcuts for this tool. Per-metric fetch failures, if any, are listed in `_errors`.", {"properties": {"date": {"description": "Date in YYYY-MM-DD format. Defaults to today (server local time) if omitted.","type": ["string","null"]}},"type": "object"}, async (auth, a) => {
  const date = a.date ? parseDate(a.date) : todayCivil();
  return dailySummary(auth, date);
});

reg("today", "Get a full health summary for today: steps, heart rate (avg/min/max/resting), calories (active/total), distance, active minutes, active zone minutes, floors, sleep (stages + summary), exercises, HRV, SpO2, respiratory rate, sleep temperature, weight, sedentary periods.", {"properties": {},"type": "object"}, async (auth) => dailySummary(auth, todayCivil()));
reg("yesterday", "Get a full health summary for yesterday: steps, heart rate (avg/min/max/resting), calories (active/total), distance, active minutes, active zone minutes, floors, sleep (stages + summary), exercises, HRV, SpO2, respiratory rate, sleep temperature, weight, sedentary periods.", {"properties": {},"type": "object"}, async (auth) => dailySummary(auth, addDays(todayCivil(), -1)));
