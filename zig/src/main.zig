//! Google Health MCP Server — Zig implementation
//! MCP JSON-RPC 2.0 over stdio (raw POSIX fd) or a deliberately minimal guarded HTTP transport.
//! The implemented surface is 50 data types, 15 core tools with canonical metadata,
//! resources/prompts discovery, OAuth2 refresh, bounded retry, and explicit idempotency boundaries.

const std = @import("std");
const json = std.json;
const posix = std.posix;
const Allocator = std.mem.Allocator;

// Raw write(2) — posix.write removed in Zig 0.16
extern "c" fn write(fd: c_int, buf: [*]const u8, count: usize) isize;
extern "c" fn time(t: ?*i64) i64;

// glibc/POSIX tm layout used only to honor the server local timezone for
// today/yesterday. The binary is Linux-oriented and already links libc.
const CTm = extern struct {
    tm_sec: c_int,
    tm_min: c_int,
    tm_hour: c_int,
    tm_mday: c_int,
    tm_mon: c_int,
    tm_year: c_int,
    tm_wday: c_int,
    tm_yday: c_int,
    tm_isdst: c_int,
    tm_gmtoff: c_long,
    tm_zone: ?[*:0]const u8,
};
extern "c" fn localtime_r(timep: *const i64, result: *CTm) ?*CTm;
extern "c" fn usleep(usec: c_uint) c_int;
extern "c" fn socket(domain: c_int, type_: c_int, protocol: c_int) c_int;
extern "c" fn setsockopt(fd: c_int, level: c_int, optname: c_int, optval: ?*const anyopaque, optlen: c_uint) c_int;
extern "c" fn bind(fd: c_int, addr: *const anyopaque, len: c_uint) c_int;
extern "c" fn listen(fd: c_int, backlog: c_int) c_int;
extern "c" fn accept(fd: c_int, addr: ?*anyopaque, len: ?*c_uint) c_int;
extern "c" fn recv(fd: c_int, buf: [*]u8, len: usize, flags: c_int) isize;
extern "c" fn send(fd: c_int, buf: [*]const u8, len: usize, flags: c_int) isize;
extern "c" fn close(fd: c_int) c_int;
extern "c" fn htons(port: u16) u16;
extern "c" fn inet_pton(family: c_int, str: [*:0]const u8, dst: *anyopaque) c_int;
extern "c" fn strncasecmp(a: [*]const u8, b: [*]const u8, n: usize) c_int;

// Write one byte slice through the libc syscall wrapper; errors are intentionally ignored for stderr/stdout protocol output.
fn fdWrite(fd: c_int, data: []const u8) void {
    _ = write(fd, data.ptr, data.len);
}

// Read the current Unix timestamp through libc because this binary otherwise avoids a libc time dependency surface.
fn nowSecs() i64 {
    return time(null);
}

// Sleep for bounded exponential-backoff retry delays.
fn sleepMs(ms: u64) void {
    _ = usleep(@intCast(ms * 1000));
}

const RETRY_COUNT = 3;

// ─── Data Type Registry (50 types) ──────────────────────────────────────────

const DataType = struct {
    id: []const u8,
    filter_name: []const u8,
    category: []const u8,
    listable: bool,
    rollup: bool,
    daily_rollup: bool,
    writable: bool,
    time_field: []const u8,
    page_cap: u32,
    rollup_range_days: u32,
    description: []const u8,
};

// Convert a compile-time kebab-case type ID to the snake_case name used in filters.
fn filterName(comptime id: []const u8) []const u8 {
    comptime {
        @setEvalBranchQuota(100_000);
        var buf: [id.len]u8 = undefined;
        for (id, 0..) |c, i| buf[i] = if (c == '-') '_' else c;
        const out = buf;
        return &out;
    }
}

// Map the registry time-field family to the upstream AIP-160 field suffix.
fn timeFieldSuffix(tf: []const u8) []const u8 {
    const eql = std.mem.eql;
    if (eql(u8, tf, "interval_start")) return "interval.start_time";
    if (eql(u8, tf, "interval_civil_start")) return "interval.civil_start_time";
    if (eql(u8, tf, "interval_end")) return "interval.end_time";
    if (eql(u8, tf, "sample_physical")) return "sample_time.physical_time";
    if (eql(u8, tf, "daily")) return "date";
    return "";
}

// Construct one immutable registry row while deriving its filter name at compile time.
fn mkType(comptime id: []const u8, cat: []const u8, tf: []const u8, listable: bool, rollup: bool, dr: bool, writable: bool, cap: u32, range_days: u32, desc: []const u8) DataType {
    return .{ .id = id, .filter_name = filterName(id), .category = cat, .listable = listable, .rollup = rollup, .daily_rollup = dr, .writable = writable, .time_field = tf, .page_cap = cap, .rollup_range_days = range_days, .description = desc };
}

const DATA_TYPES = [_]DataType{
    mkType("steps", "activity", "interval_start", true, true, true, false, 10000, 90, "Step counts over time intervals."),
    mkType("active-energy-burned", "activity", "interval_start", true, true, true, false, 10000, 90, "Active (exercise) calories burned over intervals."),
    mkType("distance", "activity", "interval_start", true, true, true, false, 10000, 90, "Distance travelled over intervals (millimeters)."),
    mkType("active-minutes", "activity", "interval_start", true, true, true, false, 10000, 14, "Active minutes bucketed by activity level."),
    mkType("active-zone-minutes", "activity", "interval_start", true, true, true, false, 10000, 90, "Minutes spent in fat-burn / cardio / peak heart-rate zones."),
    mkType("activity-level", "activity", "interval_start", true, false, false, false, 10000, 90, "Discrete activity-level segments (still, walking, running, ...)."),
    mkType("altitude", "activity", "interval_start", true, true, true, false, 10000, 90, "Altitude readings over intervals (meters)."),
    mkType("sedentary-period", "activity", "interval_start", true, true, true, false, 10000, 90, "Continuous sedentary (inactive) periods."),
    mkType("swim-lengths-data", "activity", "interval_start", true, true, true, false, 10000, 90, "Swim pool-length counts per interval."),
    mkType("time-in-heart-rate-zone", "activity", "interval_start", true, true, true, false, 10000, 90, "Time spent in each heart-rate zone."),
    mkType("heart-rate", "cardiac", "sample_physical", true, true, true, false, 10000, 14, "Instantaneous heart-rate samples (BPM)."),
    mkType("heart-rate-notification", "cardiac", "interval_start", true, false, false, false, 10000, 90, "High or low heart-rate notification episodes."),
    mkType("weight", "body", "sample_physical", true, true, true, true, 10000, 90, "Body weight samples (weightGrams; grams)."),
    mkType("height", "body", "sample_physical", true, false, false, true, 10000, 90, "Body height samples (heightMillimeters; millimeters)."),
    mkType("body-fat", "body", "sample_physical", true, true, true, true, 10000, 90, "Body fat percentage samples."),
    mkType("blood-glucose", "nutrition", "sample_physical", true, true, true, false, 10000, 90, "Blood glucose samples (mg/dL), with measurement timing/source context."),
    mkType("core-body-temperature", "temperature", "sample_physical", true, true, true, false, 10000, 90, "Core body temperature samples (temperatureCelsius)."),
    mkType("skin-temperature-sensors", "temperature", "sample_physical", true, false, false, false, 10000, 90, "Multi-sensor skin temperature readings."),
    mkType("heart-rate-variability", "cardiac", "sample_physical", true, false, false, false, 10000, 90, "HRV (RMSSD) samples in milliseconds."),
    mkType("oxygen-saturation", "oxygen", "sample_physical", true, false, false, false, 10000, 90, "Blood oxygen saturation (SpO2) samples, percentage."),
    mkType("respiratory-rate-sleep-summary", "respiratory", "sample_physical", true, false, false, false, 10000, 90, "Per-sleep-stage respiratory rate summary (breaths/min)."),
    mkType("vo2-max", "activity", "sample_physical", true, false, false, false, 10000, 90, "VO2 max samples (ml/min/kg)."),
    mkType("run-vo2-max", "activity", "sample_physical", true, true, true, false, 10000, 90, "Running-specific VO2 max samples (ml/min/kg)."),
    mkType("running-vertical-oscillation", "activity", "sample_physical", true, true, true, false, 10000, 90, "Running vertical oscillation in millimeters."),
    mkType("stride-length", "activity", "sample_physical", true, true, true, false, 10000, 90, "Stride length samples in millimeters."),
    mkType("step-cadence", "activity", "sample_physical", true, true, true, false, 10000, 90, "Step cadence samples in steps per minute."),
    mkType("speed", "activity", "sample_physical", true, true, true, false, 10000, 90, "Instantaneous speed samples in millimeters per second."),
    mkType("daily-resting-heart-rate", "cardiac", "daily", true, false, false, false, 10000, 90, "Daily resting heart rate (BPM)."),
    mkType("daily-heart-rate-variability", "cardiac", "daily", true, false, false, false, 10000, 90, "Daily HRV aggregate (RMSSD avg, ms)."),
    mkType("daily-heart-rate-zones", "cardiac", "daily", true, false, false, false, 10000, 90, "Daily time-in-heart-rate-zone aggregate."),
    mkType("daily-oxygen-saturation", "oxygen", "daily", true, false, false, false, 10000, 90, "Daily SpO2 aggregate (percentage avg)."),
    mkType("daily-respiratory-rate", "respiratory", "daily", true, false, false, false, 10000, 90, "Daily respiratory rate aggregate (breaths/min)."),
    mkType("daily-sleep-temperature-derivations", "sleep", "daily", true, false, false, false, 10000, 90, "Nightly skin/sleep temperature deviation from baseline (Celsius)."),
    mkType("daily-vo2-max", "activity", "daily", true, false, false, false, 10000, 90, "Daily VO2 max aggregate (ml/min/kg)."),
    mkType("mindfulness-session", "mindfulness", "interval_civil_start", true, true, true, false, 10000, 90, "Mindfulness sessions such as meditation or guided breathing."),
    mkType("sleep", "sleep", "interval_end", true, false, false, true, 25, 90, "Sleep sessions with stages and summary."),
    mkType("exercise", "activity", "interval_civil_start", true, false, false, true, 25, 90, "Exercise sessions with type, duration, and metrics."),
    mkType("hydration-log", "nutrition", "interval_civil_start", true, true, true, true, 10000, 90, "Hydration events with amount consumed and time interval."),
    mkType("nutrition-log", "nutrition", "interval_civil_start", true, true, true, true, 10000, 90, "Meal logs with meal type, foods, serving, energy, and nutrients."),
    mkType("irregular-rhythm-notification", "clinical", "interval_civil_start", true, false, false, false, 10000, 90, "Irregular rhythm (AFib) notification events."),
    mkType("electrocardiogram", "clinical", "interval_start", true, false, false, false, 10000, 90, "ECG recordings with classification and signal."),
    mkType("menstrual-period", "reproductive", "interval_start", false, false, false, true, 10000, 90, "Manually logged menstrual period intervals."),
    mkType("moods", "mindfulness", "sample_physical", false, false, false, true, 10000, 90, "Logged mood and valence samples."),
    mkType("ovulation-test", "reproductive", "sample_physical", false, false, false, true, 10000, 90, "Ovulation test results."),
    mkType("symptoms", "symptoms", "sample_physical", false, false, false, true, 10000, 90, "User-logged physical symptom samples."),
    mkType("food", "nutrition", "none", true, false, false, false, 10000, 90, "Reference catalog of foods."),
    mkType("food-measurement-unit", "nutrition", "none", true, false, false, false, 10000, 90, "Reference catalog of food measurement units."),
    mkType("floors", "activity", "interval_start", false, true, true, false, 10000, 90, "Floors climbed aggregates."),
    mkType("total-calories", "activity", "interval_start", false, true, true, false, 10000, 14, "Total (resting + active) calories burned aggregates."),
    mkType("calories-in-heart-rate-zone", "activity", "interval_start", false, true, true, false, 10000, 14, "Calories burned per heart-rate zone aggregates."),
};

// ─── Tool registry ───────────────────────────────────────────────────────────

const tool_metadata = @import("tool_metadata.zig");
const protocol_metadata = @import("protocol_metadata.zig");
const TOOLS = tool_metadata.TOOLS;

// ─── Helpers ─────────────────────────────────────────────────────────────────

// Read an optional NUL-terminated environment variable without copying it.
fn getEnv(name: [*:0]const u8) ?[:0]const u8 {
    const ptr = std.c.getenv(name) orelse return null;
    return std.mem.sliceTo(ptr, 0);
}

// Permit only characters that are safe as one URL path segment.
fn isSegment(s: []const u8) bool {
    if (s.len == 0 or s.len > 256) return false;
    for (s) |c| {
        const ok = (c >= 'a' and c <= 'z') or (c >= 'A' and c <= 'Z') or
            (c >= '0' and c <= '9') or c == '-' or c == '_';
        if (!ok) return false;
    }
    return true;
}

// Runtime-selectable upstream roots. These operator-controlled overrides allow an
// isolated local mock gateway without relaxing any production authentication rule.
var api_root_buf: [1024]u8 = undefined;
var api_root_len: usize = 0;
var users_base_buf: [1200]u8 = undefined;
var users_base_len: usize = 0;
var beta_base_buf: [1200]u8 = undefined;
var beta_base_len: usize = 0;
var stable_root_buf: [1100]u8 = undefined;
var stable_root_len: usize = 0;
var beta_root_buf: [1100]u8 = undefined;
var beta_root_len: usize = 0;

fn apiRoot() []const u8 {
    if (api_root_len == 0) {
        var value: []const u8 = if (getEnv("GOOGLE_HEALTH_API_BASE")) |v| v else "https://health.googleapis.com";
        while (value.len > 0 and value[value.len - 1] == '/') value = value[0 .. value.len - 1];
        const n = @min(value.len, api_root_buf.len);
        std.mem.copyForwards(u8, api_root_buf[0..n], value[0..n]);
        api_root_len = n;
    }
    return api_root_buf[0..api_root_len];
}

fn usersBase() []const u8 {
    if (users_base_len == 0) {
        users_base_len = (std.fmt.bufPrint(&users_base_buf, "{s}/v4/users/me", .{apiRoot()}) catch unreachable).len;
    }
    return users_base_buf[0..users_base_len];
}

fn betaUsersBase() []const u8 {
    if (beta_base_len == 0) {
        beta_base_len = (std.fmt.bufPrint(&beta_base_buf, "{s}/v4beta/users/me", .{apiRoot()}) catch unreachable).len;
    }
    return beta_base_buf[0..beta_base_len];
}

fn stableRoot() []const u8 {
    if (stable_root_len == 0) {
        stable_root_len = (std.fmt.bufPrint(&stable_root_buf, "{s}/v4", .{apiRoot()}) catch unreachable).len;
    }
    return stable_root_buf[0..stable_root_len];
}

fn betaRoot() []const u8 {
    if (beta_root_len == 0) {
        beta_root_len = (std.fmt.bufPrint(&beta_root_buf, "{s}/v4beta", .{apiRoot()}) catch unreachable).len;
    }
    return beta_root_buf[0..beta_root_len];
}

fn tokenUrl() []const u8 {
    return if (getEnv("GOOGLE_OAUTH_TOKEN_URL")) |v| v else "https://oauth2.googleapis.com/token";
}

// Percent-encode one query component according to RFC3986 unreserved characters.
fn urlEncode(alloc: Allocator, src: []const u8) ![]u8 {
    var buf: std.ArrayList(u8) = .empty;
    const hex = "0123456789ABCDEF";
    for (src) |c| {
        const safe = (c >= 'A' and c <= 'Z') or (c >= 'a' and c <= 'z') or
            (c >= '0' and c <= '9') or c == '-' or c == '_' or c == '.' or c == '~';
        if (safe) {
            try buf.append(alloc, c);
        } else {
            try buf.append(alloc, '%');
            try buf.append(alloc, hex[c >> 4]);
            try buf.append(alloc, hex[c & 0xf]);
        }
    }
    return buf.toOwnedSlice(alloc);
}

// Accept either one safe path segment or a full users/.../dataPoints/... resource name.
fn isPointId(id: []const u8) bool {
    if (!std.mem.startsWith(u8, id, "users/")) return isSegment(id);
    var parts = std.mem.splitScalar(u8, id, '/');
    const p0 = parts.next() orelse return false;
    const p1 = parts.next() orelse return false;
    const p2 = parts.next() orelse return false;
    const p3 = parts.next() orelse return false;
    const p4 = parts.next() orelse return false;
    const p5 = parts.next() orelse return false;
    if (parts.next() != null) return false;
    if (!std.mem.eql(u8, p0, "users") or !std.mem.eql(u8, p2, "dataTypes") or !std.mem.eql(u8, p4, "dataPoints")) return false;
    var numeric_user = p1.len > 0;
    for (p1) |c| numeric_user = numeric_user and std.ascii.isDigit(c);
    return (std.mem.eql(u8, p1, "me") or numeric_user) and isSegment(p3) and isSegment(p5);
}

fn dec2(s: []const u8, pos: usize) u8 {
    return (s[pos] - '0') * 10 + (s[pos + 1] - '0');
}

// Validate RFC3339 shape plus real calendar/time ranges before write payload construction.
fn validRfc3339(s: []const u8) bool {
    if (s.len < 20) return false;
    for ([_]usize{ 0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 14, 15, 17, 18 }) |i| {
        if (!std.ascii.isDigit(s[i])) return false;
    }
    if (s[4] != '-' or s[7] != '-' or s[10] != 'T' or s[13] != ':' or s[16] != ':') return false;
    const year: u16 = @as(u16, dec2(s, 0)) * 100 + dec2(s, 2);
    const month = dec2(s, 5);
    const day = dec2(s, 8);
    const hour = dec2(s, 11);
    const minute = dec2(s, 14);
    const second = dec2(s, 17);
    if (month < 1 or month > 12 or hour > 23 or minute > 59 or second > 59) return false;
    const mdays = [_]u8{ 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31 };
    const leap = (year % 4 == 0 and year % 100 != 0) or year % 400 == 0;
    const max_day = mdays[month - 1] + @as(u8, if (month == 2 and leap) 1 else 0);
    if (day < 1 or day > max_day) return false;

    var z: usize = 19;
    if (z < s.len and s[z] == '.') {
        z += 1;
        const start = z;
        while (z < s.len and std.ascii.isDigit(s[z])) z += 1;
        if (z == start) return false;
    }
    if (z >= s.len) return false;
    if (s[z] == 'Z') return z + 1 == s.len;
    if ((s[z] != '+' and s[z] != '-') or z + 6 != s.len) return false;
    if (!std.ascii.isDigit(s[z + 1]) or !std.ascii.isDigit(s[z + 2]) or s[z + 3] != ':' or !std.ascii.isDigit(s[z + 4]) or !std.ascii.isDigit(s[z + 5])) return false;
    const zh = dec2(s, z + 1);
    const zm = dec2(s, z + 4);
    return zh <= 23 and zm <= 59;
}

// Validate Google's duration-style UTC offset, for example 0s or -10800s.
fn validUtcOffset(s: []const u8) bool {
    var i: usize = 0;
    if (s.len == 0) return false;
    if (s[i] == '+' or s[i] == '-') i += 1;
    const digit_start = i;
    while (i < s.len and std.ascii.isDigit(s[i])) i += 1;
    if (i == digit_start) return false;
    if (i < s.len and s[i] == '.') {
        i += 1;
        const frac_start = i;
        while (i < s.len and std.ascii.isDigit(s[i])) i += 1;
        if (i == frac_start or i - frac_start > 9) return false;
    }
    return i + 1 == s.len and s[i] == 's';
}

// Format the current UTC instant as RFC3339 without local-timezone influence.
fn rfc3339Now(alloc: Allocator) ![]u8 {
    const ts: u64 = @intCast(nowSecs());
    const epoch_secs = std.time.epoch.EpochSeconds{ .secs = ts };
    const epoch_day = epoch_secs.getEpochDay();
    const year_day = epoch_day.calculateYearDay();
    const month_day = year_day.calculateMonthDay();
    const day_secs = epoch_secs.getDaySeconds();
    return std.fmt.allocPrint(alloc, "{d:0>4}-{d:0>2}-{d:0>2}T{d:0>2}:{d:0>2}:{d:0>2}Z", .{
        year_day.year,              month_day.month.numeric(),     month_day.day_index + 1,
        day_secs.getHoursIntoDay(), day_secs.getMinutesIntoHour(), day_secs.getSecondsIntoMinute(),
    });
}

// Look up canonical registry metadata by kebab-case API ID.
fn findDataType(id: []const u8) ?DataType {
    for (DATA_TYPES) |t| {
        if (std.mem.eql(u8, t.id, id)) return t;
    }
    return null;
}

// Build the canonical type-specific AIP-160 filter using registry time semantics.
fn buildTypeFilter(alloc: Allocator, t: DataType, since: []const u8, until: ?[]const u8) ![]u8 {
    var field: []const u8 = "interval.start_time";
    var civil = false;
    var omit_upper = false;
    if (std.mem.eql(u8, t.time_field, "interval_end")) field = "interval.end_time";
    if (std.mem.eql(u8, t.time_field, "interval_civil_start")) {
        field = "interval.civil_start_time";
        civil = true;
    }
    if (std.mem.eql(u8, t.time_field, "daily")) {
        field = "date";
        civil = true;
    }
    if (std.mem.eql(u8, t.time_field, "sample_physical")) field = "sample_time.physical_time";
    if (std.mem.eql(u8, t.id, "electrocardiogram")) omit_upper = true;

    const lo = if (civil and since.len > 10) since[0..10] else since;
    var out: std.ArrayList(u8) = .empty;
    try out.appendSlice(alloc, t.filter_name);
    try out.append(alloc, '.');
    try out.appendSlice(alloc, field);
    try out.appendSlice(alloc, " >= \"");
    try out.appendSlice(alloc, lo);
    try out.append(alloc, '"');
    if (until) |hi_raw| {
        if (!omit_upper) {
            const hi = if (civil and hi_raw.len > 10) hi_raw[0..10] else hi_raw;
            try out.appendSlice(alloc, " AND ");
            try out.appendSlice(alloc, t.filter_name);
            try out.append(alloc, '.');
            try out.appendSlice(alloc, field);
            try out.appendSlice(alloc, " < \"");
            try out.appendSlice(alloc, hi);
            try out.append(alloc, '"');
        }
    }
    return out.toOwnedSlice(alloc);
}

// Append one URL-encoded query parameter with the correct ? or & separator.
fn appendQueryParam(url: *std.ArrayList(u8), alloc: Allocator, key: []const u8, value: []const u8) !void {
    const sep: u8 = if (std.mem.indexOfScalar(u8, url.items, '?') == null) '?' else '&';
    try url.append(alloc, sep);
    try url.appendSlice(alloc, key);
    try url.append(alloc, '=');
    const encoded = try urlEncode(alloc, value);
    try url.appendSlice(alloc, encoded);
}

// Remove repetitive provenance and empty nested objects from one API data point.
fn simplifyPoint(obj: *json.ObjectMap, alloc: Allocator) !void {
    _ = obj.orderedRemove("dataSource");
    _ = obj.orderedRemove("createTime");
    _ = obj.orderedRemove("updateTime");

    var empty_keys: std.ArrayList([]const u8) = .empty;
    var it = obj.iterator();
    while (it.next()) |entry| {
        if (entry.value_ptr.* == .object and entry.value_ptr.object.count() == 0) {
            try empty_keys.append(alloc, entry.key_ptr.*);
        }
    }
    for (empty_keys.items) |key| _ = obj.orderedRemove(key);
}

fn simplifyResponse(root: *json.Value, alloc: Allocator) !void {
    if (root.* != .object) return;
    const keys = [_][]const u8{ "dataPoints", "rollupDataPoints" };
    for (keys) |key| {
        if (root.object.getPtr(key)) |arr_value| {
            if (arr_value.* == .array) {
                for (arr_value.array.items) |*point| {
                    if (point.* == .object) try simplifyPoint(&point.object, alloc);
                }
                return;
            }
        }
    }
    try simplifyPoint(&root.object, alloc);
}

// Parse an upstream response, add pagination hints, optionally simplify it, and serialize it again.
fn shapeApiResponse(alloc: Allocator, response: []u8, raw: bool) ![]u8 {
    var parsed = json.parseFromSlice(json.Value, alloc, response, .{}) catch {
        return alloc.dupe(u8, "{\"error\":\"API returned invalid JSON\"}");
    };
    defer parsed.deinit();
    if (parsed.value == .object) {
        if (parsed.value.object.contains("nextPageToken")) {
            try parsed.value.object.put(alloc, "_hint", .{ .string = "More data available. Pass nextPageToken to fetch the next page." });
        }
        if (!raw) try simplifyResponse(&parsed.value, alloc);
    }
    return json.Stringify.valueAlloc(alloc, parsed.value, .{});
}

// ─── Auth / HTTP ─────────────────────────────────────────────────────────────

const Auth = struct {
    long_alloc: Allocator, // survives across requests
    client: std.http.Client,
    client_id: []const u8,
    client_secret: []const u8,
    refresh_token: []const u8,
    access_token: ?[]u8 = null,
    expires_at: i64 = 0,
};

// Perform the refresh-token form POST and replace the cached access token.
// The process is single-threaded in both transports, so no mutex is required.
fn refreshToken(auth: *Auth, req_alloc: Allocator) ?[]const u8 {
    const body = std.fmt.allocPrint(auth.long_alloc, "client_id={s}&client_secret={s}&refresh_token={s}&grant_type=refresh_token", .{ auth.client_id, auth.client_secret, auth.refresh_token }) catch return null;
    defer auth.long_alloc.free(body);

    var aw: std.Io.Writer.Allocating = .init(req_alloc);
    defer aw.deinit();
    const headers = [_]std.http.Header{
        .{ .name = "content-type", .value = "application/x-www-form-urlencoded" },
    };
    const res = auth.client.fetch(.{
        .location = .{ .url = tokenUrl() },
        .method = .POST,
        .payload = body,
        .extra_headers = &headers,
        .response_writer = &aw.writer,
    }) catch return null;
    if (@intFromEnum(res.status) >= 300) return null;

    const parsed = json.parseFromSlice(json.Value, req_alloc, aw.written(), .{}) catch return null;
    defer parsed.deinit();
    const token = parsed.value.object.get("access_token") orelse return null;
    if (token != .string) return null;
    const expires: i64 = blk: {
        const e = parsed.value.object.get("expires_in") orelse break :blk 3600;
        break :blk switch (e) {
            .integer => |v| v,
            .float => |v| @intFromFloat(v),
            else => 3600,
        };
    };

    if (auth.access_token) |old| auth.long_alloc.free(old);
    auth.access_token = auth.long_alloc.dupe(u8, token.string) catch return null;
    auth.expires_at = nowSecs() + expires;
    return auth.access_token;
}

// Return the cached access token while it has at least a 60-second safety margin.
fn getToken(auth: *Auth, req_alloc: Allocator) ?[]const u8 {
    if (auth.access_token != null and nowSecs() + 60 < auth.expires_at) {
        return auth.access_token;
    }
    return refreshToken(auth, req_alloc);
}

const delays_ms = [_]u64{ 500, 1500, 4000 };

const FetchDetail = struct {
    status: std.http.Status,
    retry_after_ms: u64,
};

fn retryAfterMs(head_bytes: []const u8) u64 {
    var lines = std.mem.splitSequence(u8, head_bytes, "\r\n");
    _ = lines.first();
    while (lines.next()) |line| {
        if (line.len == 0) break;
        if (!std.ascii.startsWithIgnoreCase(line, "retry-after:")) continue;
        const value = std.mem.trim(u8, line["retry-after:".len..], " \t");
        const seconds = std.fmt.parseInt(u64, value, 10) catch 0;
        const capped: u64 = if (seconds > 30) 30 else seconds;
        return capped * 1000;
    }
    return 0;
}

// std.http.Client.fetch returns only the status. This intentionally mirrors its
// implementation closely enough to expose integer Retry-After while preserving
// redirect handling, decompression, connection reuse, and bounded in-memory output.
fn fetchDetailed(client: *std.http.Client, method: std.http.Method, url: []const u8, payload: ?[]const u8, extra_headers: []const std.http.Header, response_writer: *std.Io.Writer) !FetchDetail {
    const uri = try std.Uri.parse(url);
    const redirect_behavior: std.http.Client.Request.RedirectBehavior = if (payload == null) @enumFromInt(3) else .unhandled;
    var req = try client.request(method, uri, .{
        .redirect_behavior = redirect_behavior,
        .extra_headers = extra_headers,
    });
    defer req.deinit();

    if (payload) |body| {
        req.transfer_encoding = .{ .content_length = body.len };
        var body_writer = try req.sendBodyUnflushed(&.{});
        try body_writer.writer.writeAll(body);
        try body_writer.end();
        try req.connection.?.flush();
    } else {
        try req.sendBodiless();
    }

    var redirect_buffer: [8 * 1024]u8 = undefined;
    const redirect_slice: []u8 = if (redirect_behavior == .unhandled) &.{} else redirect_buffer[0..];
    var response = try req.receiveHead(redirect_slice);
    const retry_after_ms = retryAfterMs(response.head.bytes);

    const decompress_buffer: []u8 = switch (response.head.content_encoding) {
        .identity => &.{},
        .zstd => try client.allocator.alloc(u8, std.compress.zstd.default_window_len),
        .deflate, .gzip => try client.allocator.alloc(u8, std.compress.flate.max_window_len),
        .compress => return error.UnsupportedCompressionMethod,
    };
    defer if (decompress_buffer.len != 0) client.allocator.free(decompress_buffer);

    var transfer_buffer: [64]u8 = undefined;
    var decompress: std.http.Decompress = undefined;
    const reader = response.readerDecompressing(&transfer_buffer, &decompress, decompress_buffer);
    _ = reader.streamRemaining(response_writer) catch |err| switch (err) {
        error.ReadFailed => return response.bodyErr().?,
        else => |e| return e,
    };
    return .{ .status = response.head.status, .retry_after_ms = retry_after_ms };
}

var retry_rng_state: u64 = 0;

fn jitteredDelayMs(base_ms: u64, retry_after_ms: u64) u64 {
    if (retry_rng_state == 0) {
        retry_rng_state = (@as(u64, @bitCast(nowSecs())) << 21) ^ 0x9e3779b97f4a7c15;
    }
    // xorshift64*: sufficient for retry jitter; it is not a security random source.
    retry_rng_state ^= retry_rng_state >> 12;
    retry_rng_state ^= retry_rng_state << 25;
    retry_rng_state ^= retry_rng_state >> 27;
    const random = retry_rng_state *% 0x2545F4914F6CDD1D;
    const jittered = base_ms + random % (base_ms + 1);
    return @min(30_000, @max(jittered, retry_after_ms));
}

// Execute one API call with bounded backoff and explicit idempotency semantics.
// A 401 may be retried because it follows an authentication transition; uncertain
// network/429/5xx outcomes are replayed only when the operation is idempotent.
fn doRequest(auth: *Auth, req_alloc: Allocator, method: std.http.Method, url: []const u8, payload: ?[]const u8, idempotent: bool) ?[]u8 {
    var attempt: usize = 0;
    while (attempt <= RETRY_COUNT) : (attempt += 1) {
        const token = getToken(auth, req_alloc) orelse {
            if (attempt < RETRY_COUNT) {
                sleepMs(jitteredDelayMs(delays_ms[attempt], 0));
                continue;
            }
            return null;
        };

        const auth_header = std.fmt.allocPrint(req_alloc, "Bearer {s}", .{token}) catch return null;
        var headers_buf: [2]std.http.Header = undefined;
        var headers_len: usize = 1;
        headers_buf[0] = .{ .name = "authorization", .value = auth_header };
        if (payload != null) {
            headers_buf[1] = .{ .name = "content-type", .value = "application/json" };
            headers_len = 2;
        }

        var aw: std.Io.Writer.Allocating = .init(req_alloc);
        defer aw.deinit();
        const res = fetchDetailed(&auth.client, method, url, payload, headers_buf[0..headers_len], &aw.writer) catch {
            if (!idempotent) return null;
            if (attempt < RETRY_COUNT) {
                sleepMs(jitteredDelayMs(delays_ms[attempt], 0));
                continue;
            }
            return null;
        };

        const code = @intFromEnum(res.status);
        if (code == 401) {
            if (auth.access_token) |old| {
                auth.long_alloc.free(old);
                auth.access_token = null;
            }
            auth.expires_at = 0;
            if (refreshToken(auth, req_alloc) == null) return null;
            continue;
        }
        if (code >= 200 and code < 300) {
            return req_alloc.dupe(u8, aw.written()) catch null;
        }
        if (!idempotent) return null;
        if ((code == 429 or code >= 500) and attempt < RETRY_COUNT) {
            sleepMs(jitteredDelayMs(delays_ms[attempt], res.retry_after_ms));
            continue;
        }
        return null;
    }
    return null;
}

// Perform an idempotent authenticated GET.
fn apiGet(auth: *Auth, req_alloc: Allocator, url: []const u8) ?[]u8 {
    return doRequest(auth, req_alloc, .GET, url, null, true);
}

// Perform one non-idempotent authenticated POST used for record creation.
fn apiPost(auth: *Auth, req_alloc: Allocator, url: []const u8, body: []const u8) ?[]u8 {
    // Record creation is deliberately non-idempotent: blind replay can duplicate a health record.
    return doRequest(auth, req_alloc, .POST, url, body, false);
}

// ─── Tool handlers ───────────────────────────────────────────────────────────

// Implement list_data_types directly from the compile-time registry.
fn handleListDataTypes(alloc: Allocator) ![]u8 {
    var buf: std.ArrayList(u8) = .empty;
    try buf.appendSlice(alloc, "{\"count\":50,\"total\":50,\"data_types\":[");
    for (DATA_TYPES, 0..) |t, i| {
        if (i > 0) try buf.appendSlice(alloc, ",");
        const entry = try std.fmt.allocPrint(alloc, "{{\"id\":\"{s}\",\"filter_name\":\"{s}\",\"category\":\"{s}\",\"listable\":{},\"rollup\":{},\"daily_rollup\":{},\"writable\":{},\"time_field\":\"{s}\",\"page_cap\":{d},\"rollup_range_days\":{d},\"description\":\"{s}\"}}", .{ t.id, t.filter_name, t.category, t.listable, t.rollup, t.daily_rollup, t.writable, t.time_field, t.page_cap, t.rollup_range_days, t.description });
        try buf.appendSlice(alloc, entry);
    }
    try buf.appendSlice(alloc, "]}");
    return buf.toOwnedSlice(alloc);
}

// Implement describe_data_type, including the upstream filter-field mapping.
fn handleDescribeDataType(alloc: Allocator, type_id: []const u8) ![]u8 {
    for (DATA_TYPES) |t| {
        if (std.mem.eql(u8, t.id, type_id)) {
            const suffix = timeFieldSuffix(t.time_field);
            if (suffix.len > 0) {
                const ff = try std.fmt.allocPrint(alloc, "{s}.{s}", .{ t.filter_name, suffix });
                return try std.fmt.allocPrint(alloc, "{{\"id\":\"{s}\",\"filter_name\":\"{s}\",\"category\":\"{s}\",\"listable\":{},\"rollup\":{},\"daily_rollup\":{},\"writable\":{},\"time_field\":\"{s}\",\"page_cap\":{d},\"rollup_range_days\":{d},\"description\":\"{s}\",\"filter_field\":\"{s}\"}}", .{ t.id, t.filter_name, t.category, t.listable, t.rollup, t.daily_rollup, t.writable, t.time_field, t.page_cap, t.rollup_range_days, t.description, ff });
            }
            return try std.fmt.allocPrint(alloc, "{{\"id\":\"{s}\",\"filter_name\":\"{s}\",\"category\":\"{s}\",\"listable\":{},\"rollup\":{},\"daily_rollup\":{},\"writable\":{},\"time_field\":\"{s}\",\"page_cap\":{d},\"rollup_range_days\":{d},\"description\":\"{s}\"}}", .{ t.id, t.filter_name, t.category, t.listable, t.rollup, t.daily_rollup, t.writable, t.time_field, t.page_cap, t.rollup_range_days, t.description });
        }
    }
    return try alloc.dupe(u8, "{\"error\":\"Unknown data type. Use list_data_types.\"}");
}

// Beta-only catalog rows must be addressed through the v4beta endpoint.
fn isBetaType(dt: []const u8) bool {
    const beta = [_][]const u8{
        "heart-rate-notification",  "mindfulness-session", "running-vertical-oscillation",
        "skin-temperature-sensors", "speed",               "step-cadence",
        "stride-length",
    };
    for (beta) |id| {
        if (std.mem.eql(u8, dt, id)) return true;
    }
    return false;
}

fn baseForType(dt: []const u8) []const u8 {
    return if (isBetaType(dt)) betaUsersBase() else usersBase();
}

fn rootForType(dt: []const u8) []const u8 {
    return if (isBetaType(dt)) betaRoot() else stableRoot();
}

// Join a validated relative API path to the users/me base and execute a GET.
fn handleApiGet(auth: ?*Auth, alloc: Allocator, path: []const u8) ![]u8 {
    const a = auth orelse return alloc.dupe(u8, "{\"error\":\"GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN not configured\"}");
    const url = try std.fmt.allocPrint(alloc, "{s}/{s}", .{ usersBase(), path });
    return apiGet(a, alloc, url) orelse try alloc.dupe(u8, "{\"error\":\"API request failed\"}");
}

// Implement list_data_points with safe paths, manual or generated type-specific
// filters, pagination parameters, pagination hints, and optional simplification.
fn handleListDataPoints(auth: ?*Auth, alloc: Allocator, args: ?json.Value) ![]u8 {
    const dt = getStr(args, "data_type") orelse return alloc.dupe(u8, "{\"error\":\"Missing data_type\"}");
    if (!isSegment(dt)) return alloc.dupe(u8, "{\"error\":\"Invalid data_type\"}");

    var filter = getStr(args, "filter");
    var generated_filter: ?[]u8 = null;
    if ((filter == null or filter.?.len == 0) and getStr(args, "start_time") != null) {
        if (findDataType(dt)) |type_info| {
            generated_filter = try buildTypeFilter(alloc, type_info, getStr(args, "start_time").?, getStr(args, "end_time"));
            filter = generated_filter;
        }
    }

    var url: std.ArrayList(u8) = .empty;
    try url.appendSlice(alloc, baseForType(dt));
    try url.appendSlice(alloc, "/dataTypes/");
    try url.appendSlice(alloc, dt);
    try url.appendSlice(alloc, "/dataPoints");
    if (filter) |f| {
        if (f.len > 0) try appendQueryParam(&url, alloc, "filter", f);
    }
    if (getNum(args, "page_size")) |page_size| {
        const ps = try std.fmt.allocPrint(alloc, "{d}", .{@as(i64, @intFromFloat(page_size))});
        try appendQueryParam(&url, alloc, "pageSize", ps);
    }
    if (getStr(args, "page_token")) |page_token| {
        if (page_token.len > 0) try appendQueryParam(&url, alloc, "pageToken", page_token);
    }

    const a = auth orelse return alloc.dupe(u8, "{\"error\":\"GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN not configured\"}");
    const response = apiGet(a, alloc, url.items) orelse return alloc.dupe(u8, "{\"error\":\"API request failed\"}");
    return shapeApiResponse(alloc, response, getBool(args, "raw"));
}

// Implement get_data_point for either a bare safe ID or a full canonical resource name.
fn handleGetDataPoint(auth: ?*Auth, alloc: Allocator, args: ?json.Value) ![]u8 {
    const dt = getStr(args, "data_type") orelse return alloc.dupe(u8, "{\"error\":\"Missing data_type\"}");
    const id = getStr(args, "data_point_id") orelse return alloc.dupe(u8, "{\"error\":\"Missing data_point_id\"}");
    if (!isSegment(dt) or !isPointId(id)) return alloc.dupe(u8, "{\"error\":\"Invalid data_type or data_point_id\"}");
    const path = if (std.mem.startsWith(u8, id, "users/"))
        try alloc.dupe(u8, id)
    else
        try std.fmt.allocPrint(alloc, "dataTypes/{s}/dataPoints/{s}", .{ dt, id });
    const a = auth orelse return alloc.dupe(u8, "{\"error\":\"GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN not configured\"}");
    const resource_base = if (std.mem.startsWith(u8, id, "users/")) rootForType(dt) else baseForType(dt);
    const url = try std.fmt.allocPrint(alloc, "{s}/{s}", .{ resource_base, path });
    const response = apiGet(a, alloc, url) orelse return alloc.dupe(u8, "{\"error\":\"API request failed\"}");
    return shapeApiResponse(alloc, response, getBool(args, "raw"));
}

// Implement export_exercise_tcx, including the optional partialData query flag.
fn handleExportTcx(auth: ?*Auth, alloc: Allocator, args: ?json.Value) ![]u8 {
    const id = getStr(args, "data_point_id") orelse return alloc.dupe(u8, "{\"error\":\"Missing data_point_id\"}");
    if (!isSegment(id)) return alloc.dupe(u8, "{\"error\":\"Invalid data_point_id\"}");
    const partial = if (getBool(args, "partial_data")) "&partialData=true" else "";
    const path = try std.fmt.allocPrint(alloc, "dataTypes/exercise/dataPoints/{s}:exportExerciseTcx?alt=media{s}", .{ id, partial });
    return handleApiGet(auth, alloc, path);
}

// Mutations require process-level opt-in plus per-call confirmation; dry-run remains safe.
fn writeGateError(alloc: Allocator, args: ?json.Value) !?[]u8 {
    if (getBool(args, "dry_run")) return null;
    const enabled = getEnv("GOOGLE_HEALTH_ENABLE_WRITES") orelse "";
    const lower = try std.ascii.allocLowerString(alloc, enabled);
    const writes_enabled = std.mem.eql(u8, lower, "1") or std.mem.eql(u8, lower, "true") or std.mem.eql(u8, lower, "yes") or std.mem.eql(u8, lower, "on");
    if (!writes_enabled) {
        return try alloc.dupe(u8, "{\"error\":\"write operations are disabled by default; set GOOGLE_HEALTH_ENABLE_WRITES=true to enable them, or use dry_run=true to preview the request\"}");
    }
    if (!getBool(args, "confirm_write")) {
        return try alloc.dupe(u8, "{\"error\":\"write operations require explicit confirmation; call again with confirm_write=true, or use dry_run=true to preview the request\"}");
    }
    return null;
}

// Validate and implement add_weight_sample, including timestamp, utc_offset, and dry_run.
fn handleAddWeight(auth: ?*Auth, alloc: Allocator, args: ?json.Value) ![]u8 {
    if (try writeGateError(alloc, args)) |gate_error| return gate_error;
    const kg = getNum(args, "weight_kg") orelse return alloc.dupe(u8, "{\"error\":\"Missing weight_kg\"}");
    if (kg <= 0 or kg > 500) return alloc.dupe(u8, "{\"error\":\"weight_kg must be between 0 and 500 kg\"}");

    var ts: []const u8 = undefined;
    if (getStr(args, "timestamp")) |provided| {
        if (!validRfc3339(provided)) return alloc.dupe(u8, "{\"error\":\"Invalid timestamp RFC3339\"}");
        ts = provided;
    } else {
        ts = try rfc3339Now(alloc);
    }
    const offset = getStr(args, "utc_offset") orelse "0s";
    if (!validUtcOffset(offset)) {
        return alloc.dupe(u8, "{\"error\":\"utc_offset must be a duration string like \\\"0s\\\", \\\"3600s\\\", or \\\"-10800s\\\"\"}");
    }

    const grams: i64 = @intFromFloat(kg * 1000 + 0.5);
    const body = try std.fmt.allocPrint(alloc, "{{\"weight\":{{\"sampleTime\":{{\"physicalTime\":\"{s}\",\"utcOffset\":\"{s}\"}},\"weightGrams\":{d}}}}}", .{ ts, offset, grams });
    const url = try std.fmt.allocPrint(alloc, "{s}/dataTypes/weight/dataPoints", .{usersBase()});
    if (getBool(args, "dry_run")) {
        return try std.fmt.allocPrint(alloc, "{{\"dry_run\":true,\"method\":\"POST\",\"url\":\"{s}\",\"body\":{s}}}", .{ url, body });
    }
    const a = auth orelse return alloc.dupe(u8, "{\"error\":\"GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN not configured\"}");
    return apiPost(a, alloc, url, body) orelse try alloc.dupe(u8, "{\"error\":\"API request failed\"}");
}

// ─── Daily summary fan-out ──────────────────────────────────────────────────
// The partial Zig implementation is sequential rather than concurrent. That is
// slower than the reference servers but preserves the response contract while
// keeping lifetime and error handling explicit in a small native binary.

const SummaryMetricSpec = struct { type: []const u8, field: []const u8, key: []const u8 };
const SummaryListSpec = struct { type: []const u8, filter_field: []const u8, data_field: []const u8, key: []const u8 };

const SUMMARY_ROLLUP_SPECS = [_]SummaryMetricSpec{
    .{ .type = "steps", .field = "steps", .key = "steps" },
    .{ .type = "heart-rate", .field = "heartRate", .key = "heart_rate" },
    .{ .type = "active-energy-burned", .field = "activeEnergyBurned", .key = "active_calories" },
    .{ .type = "total-calories", .field = "totalCalories", .key = "total_calories" },
    .{ .type = "distance", .field = "distance", .key = "distance" },
    .{ .type = "active-minutes", .field = "activeMinutes", .key = "active_minutes" },
    .{ .type = "active-zone-minutes", .field = "activeZoneMinutes", .key = "active_zone_minutes" },
    .{ .type = "floors", .field = "floors", .key = "floors" },
    .{ .type = "time-in-heart-rate-zone", .field = "timeInHeartRateZone", .key = "time_in_heart_rate_zone" },
    .{ .type = "calories-in-heart-rate-zone", .field = "caloriesInHeartRateZone", .key = "calories_in_heart_rate_zone" },
    .{ .type = "altitude", .field = "altitude", .key = "altitude" },
    .{ .type = "swim-lengths-data", .field = "swimLengthsData", .key = "swim_lengths" },
    .{ .type = "weight", .field = "weight", .key = "weight_rollup" },
    .{ .type = "body-fat", .field = "bodyFat", .key = "body_fat" },
    .{ .type = "blood-glucose", .field = "bloodGlucose", .key = "blood_glucose" },
    .{ .type = "core-body-temperature", .field = "coreBodyTemperature", .key = "core_body_temperature" },
    .{ .type = "run-vo2-max", .field = "runVo2Max", .key = "run_vo2_max" },
    .{ .type = "sedentary-period", .field = "sedentaryPeriod", .key = "sedentary_period" },
    .{ .type = "nutrition-log", .field = "nutritionLog", .key = "nutrition_log" },
    .{ .type = "hydration-log", .field = "hydrationLog", .key = "hydration_log" },
};

const SUMMARY_DAILY_SPECS = [_]SummaryListSpec{
    .{ .type = "daily-resting-heart-rate", .filter_field = "daily_resting_heart_rate", .data_field = "dailyRestingHeartRate", .key = "resting_heart_rate" },
    .{ .type = "daily-heart-rate-variability", .filter_field = "daily_heart_rate_variability", .data_field = "dailyHeartRateVariability", .key = "heart_rate_variability" },
    .{ .type = "daily-oxygen-saturation", .filter_field = "daily_oxygen_saturation", .data_field = "dailyOxygenSaturation", .key = "oxygen_saturation" },
    .{ .type = "daily-respiratory-rate", .filter_field = "daily_respiratory_rate", .data_field = "dailyRespiratoryRate", .key = "respiratory_rate" },
    .{ .type = "daily-sleep-temperature-derivations", .filter_field = "daily_sleep_temperature_derivations", .data_field = "dailySleepTemperatureDerivations", .key = "sleep_temperature" },
    .{ .type = "daily-vo2-max", .filter_field = "daily_vo2_max", .data_field = "dailyVo2Max", .key = "daily_vo2_max" },
    .{ .type = "daily-heart-rate-zones", .filter_field = "daily_heart_rate_zones", .data_field = "dailyHeartRateZones", .key = "daily_heart_rate_zones" },
};

const SUMMARY_SAMPLE_SPECS = [_]SummaryListSpec{
    .{ .type = "vo2-max", .filter_field = "vo2_max", .data_field = "vo2Max", .key = "vo2_max" },
    .{ .type = "heart-rate-variability", .filter_field = "heart_rate_variability", .data_field = "heartRateVariability", .key = "hrv_sample" },
    .{ .type = "oxygen-saturation", .filter_field = "oxygen_saturation", .data_field = "oxygenSaturation", .key = "spo2_sample" },
    .{ .type = "respiratory-rate-sleep-summary", .filter_field = "respiratory_rate_sleep_summary", .data_field = "respiratoryRateSleepSummary", .key = "respiratory_rate_sleep" },
};

// Validate strict YYYY-MM-DD as a real calendar date.
fn validDateOnly(s: []const u8) bool {
    if (s.len != 10 or s[4] != '-' or s[7] != '-') return false;
    for (s, 0..) |c, i| {
        if (i == 4 or i == 7) continue;
        if (!std.ascii.isDigit(c)) return false;
    }
    const y: i32 = @as(i32, dec2(s, 0)) * 100 + dec2(s, 2);
    const m = dec2(s, 5);
    const d = dec2(s, 8);
    const leap = (@rem(y, 4) == 0 and @rem(y, 100) != 0) or @rem(y, 400) == 0;
    const mdays = [_]u8{ 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31 };
    return m >= 1 and m <= 12 and d >= 1 and d <= mdays[m - 1] + @as(u8, if (m == 2 and leap) 1 else 0);
}

fn parseDateParts(s: []const u8) struct { y: i32, m: i32, d: i32 } {
    return .{
        .y = @as(i32, dec2(s, 0)) * 100 + dec2(s, 2),
        .m = dec2(s, 5),
        .d = dec2(s, 8),
    };
}

// Howard Hinnant's days-from-civil algorithm; independent of libc timezone tables.
fn daysFromCivil(year_in: i32, month: i32, day: i32) i64 {
    var y: i64 = year_in;
    const m: i64 = month;
    const d: i64 = day;
    if (m <= 2) y -= 1;
    const era = @divFloor(y, 400);
    const yoe = y - era * 400;
    const mp = if (m > 2) m - 3 else m + 9;
    const doy = @divFloor(153 * mp + 2, 5) + d - 1;
    const doe = yoe * 365 + @divFloor(yoe, 4) - @divFloor(yoe, 100) + doy;
    return era * 146097 + doe - 719468;
}

const CivilDate = struct { y: i32, m: i32, d: i32 };

fn civilFromDays(z_in: i64) CivilDate {
    const z = z_in + 719468;
    const era = @divFloor(z, 146097);
    const doe = z - era * 146097;
    const yoe = @divFloor(doe - @divFloor(doe, 1460) + @divFloor(doe, 36524) - @divFloor(doe, 146096), 365);
    var y = yoe + era * 400;
    const doy = doe - (365 * yoe + @divFloor(yoe, 4) - @divFloor(yoe, 100));
    const mp = @divFloor(5 * doy + 2, 153);
    const d = doy - @divFloor(153 * mp + 2, 5) + 1;
    const m = if (mp < 10) mp + 3 else mp - 9;
    if (m <= 2) y += 1;
    return .{ .y = @intCast(y), .m = @intCast(m), .d = @intCast(d) };
}

fn shiftDate(alloc: Allocator, date: []const u8, days: i64) ![]u8 {
    const p = parseDateParts(date);
    const shifted = civilFromDays(daysFromCivil(p.y, p.m, p.d) + days);
    return std.fmt.allocPrint(alloc, "{d:0>4}-{d:0>2}-{d:0>2}", .{ @as(u32, @intCast(shifted.y)), @as(u32, @intCast(shifted.m)), @as(u32, @intCast(shifted.d)) });
}

fn dateOnlyFromUnix(alloc: Allocator, ts: i64) ![]u8 {
    // Summary semantics follow the reference implementation's server-local date.
    var tmv: CTm = undefined;
    if (localtime_r(&ts, &tmv) != null) {
        return std.fmt.allocPrint(alloc, "{d:0>4}-{d:0>2}-{d:0>2}", .{ @as(u32, @intCast(tmv.tm_year + 1900)), @as(u32, @intCast(tmv.tm_mon + 1)), @as(u32, @intCast(tmv.tm_mday)) });
    }
    // Defensive fallback: a broken libc localtime should not crash protocol handling.
    const days = @divFloor(ts, 86400);
    const d = civilFromDays(days);
    return std.fmt.allocPrint(alloc, "{d:0>4}-{d:0>2}-{d:0>2}", .{ @as(u32, @intCast(d.y)), @as(u32, @intCast(d.m)), @as(u32, @intCast(d.d)) });
}

// Deep-copy a JSON value into the request arena before attaching it to the summary.
fn cloneJson(alloc: Allocator, value: json.Value) error{OutOfMemory}!json.Value {
    return switch (value) {
        .null => .null,
        .bool => |v| .{ .bool = v },
        .integer => |v| .{ .integer = v },
        .float => |v| .{ .float = v },
        .number_string => |v| .{ .number_string = try alloc.dupe(u8, v) },
        .string => |v| .{ .string = try alloc.dupe(u8, v) },
        .array => |arr| blk: {
            var out = json.Array.init(alloc);
            for (arr.items) |item| try out.append(try cloneJson(alloc, item));
            break :blk .{ .array = out };
        },
        .object => |obj| blk: {
            var out: json.ObjectMap = .empty;
            var it = obj.iterator();
            while (it.next()) |entry| {
                try out.put(alloc, try alloc.dupe(u8, entry.key_ptr.*), try cloneJson(alloc, entry.value_ptr.*));
            }
            break :blk .{ .object = out };
        },
    };
}

fn jsonField(value: json.Value, key: []const u8) ?json.Value {
    if (value != .object) return null;
    return value.object.get(key);
}

fn nestedJsonField(value: json.Value, outer: []const u8, inner: []const u8) ?json.Value {
    const parent = jsonField(value, outer) orelse return null;
    return jsonField(parent, inner);
}

fn addCloneOrNull(alloc: Allocator, obj: *json.ObjectMap, key: []const u8, value: ?json.Value) !void {
    if (value) |v| {
        try obj.put(alloc, key, try cloneJson(alloc, v));
    } else {
        try obj.put(alloc, key, .null);
    }
}

fn addSummaryError(alloc: Allocator, errors: *json.Array, type_name: []const u8) !void {
    const msg = try std.fmt.allocPrint(alloc, "{s}: API request failed", .{type_name});
    try errors.append(.{ .string = msg });
}

// Parse one upstream response. Parsed memory intentionally lives in the request arena.
fn summaryDecode(alloc: Allocator, response: ?[]u8, type_name: []const u8, errors: *json.Array) !?json.Value {
    const text = response orelse {
        try addSummaryError(alloc, errors, type_name);
        return null;
    };
    const parsed = json.parseFromSlice(json.Value, alloc, text, .{}) catch {
        try addSummaryError(alloc, errors, type_name);
        return null;
    };
    return parsed.value;
}

fn firstPointField(value: json.Value, field: []const u8) ?json.Value {
    const points = jsonField(value, "dataPoints") orelse return null;
    if (points != .array or points.array.items.len == 0) return null;
    return jsonField(points.array.items[0], field);
}

fn apiPostIdempotent(auth: *Auth, req_alloc: Allocator, url: []const u8, body: []const u8) ?[]u8 {
    return doRequest(auth, req_alloc, .POST, url, body, true);
}

fn appendSummaryMetric(alloc: Allocator, summary: *json.ObjectMap, key: []const u8, value: ?json.Value) !void {
    if (value) |v| try summary.put(alloc, key, try cloneJson(alloc, v));
}

// Build the canonical daily summary object with per-metric error isolation.
fn buildDailySummary(auth: *Auth, alloc: Allocator, date: []const u8) ![]u8 {
    const next = try shiftDate(alloc, date, 1);
    var summary_obj: json.ObjectMap = .empty;
    try summary_obj.put(alloc, "date", .{ .string = try alloc.dupe(u8, date) });
    var errors = json.Array.init(alloc);

    const p = parseDateParts(date);
    const pn = parseDateParts(next);
    const rollup_body = try std.fmt.allocPrint(alloc, "{{\"range\":{{\"start\":{{\"date\":{{\"year\":{d},\"month\":{d},\"day\":{d}}}}},\"end\":{{\"date\":{{\"year\":{d},\"month\":{d},\"day\":{d}}}}}}},\"windowSizeDays\":1}}", .{ p.y, p.m, p.d, pn.y, pn.m, pn.d });

    for (SUMMARY_ROLLUP_SPECS) |spec| {
        const url = try std.fmt.allocPrint(alloc, "{s}/dataTypes/{s}/dataPoints:dailyRollUp", .{ usersBase(), spec.type });
        if (try summaryDecode(alloc, apiPostIdempotent(auth, alloc, url, rollup_body), spec.type, &errors)) |decoded| {
            var value: ?json.Value = null;
            if (jsonField(decoded, "rollupDataPoints")) |points| {
                if (points == .array and points.array.items.len > 0) {
                    value = jsonField(points.array.items[0], spec.field);
                }
            }
            try appendSummaryMetric(alloc, &summary_obj, spec.key, value);
        }
    }

    inline for (.{ SUMMARY_DAILY_SPECS, SUMMARY_SAMPLE_SPECS }, 0..) |specs, pass| {
        const clock = if (pass == 0) "date" else "sample_time.civil_time";
        for (specs) |spec| {
            const filter = try std.fmt.allocPrint(alloc, "{s}.{s} >= \"{s}\" AND {s}.{s} < \"{s}\"", .{ spec.filter_field, clock, date, spec.filter_field, clock, next });
            var url: std.ArrayList(u8) = .empty;
            try url.appendSlice(alloc, usersBase());
            try url.appendSlice(alloc, "/dataTypes/");
            try url.appendSlice(alloc, spec.type);
            try url.appendSlice(alloc, "/dataPoints");
            try appendQueryParam(&url, alloc, "filter", filter);
            try appendQueryParam(&url, alloc, "pageSize", "1");
            if (try summaryDecode(alloc, apiGet(auth, alloc, url.items), spec.type, &errors)) |decoded| {
                try appendSummaryMetric(alloc, &summary_obj, spec.key, firstPointField(decoded, spec.data_field));
            }
        }
    }

    const sleep_filter = try std.fmt.allocPrint(alloc, "sleep.interval.civil_end_time >= \"{s}\" AND sleep.interval.civil_end_time < \"{s}\"", .{ date, next });
    var sleep_url: std.ArrayList(u8) = .empty;
    try sleep_url.appendSlice(alloc, usersBase());
    try sleep_url.appendSlice(alloc, "/dataTypes/sleep/dataPoints");
    try appendQueryParam(&sleep_url, alloc, "filter", sleep_filter);
    try appendQueryParam(&sleep_url, alloc, "pageSize", "5");
    if (try summaryDecode(alloc, apiGet(auth, alloc, sleep_url.items), "sleep", &errors)) |decoded| {
        var sleeps = json.Array.init(alloc);
        if (jsonField(decoded, "dataPoints")) |points| {
            if (points == .array) {
                for (points.array.items) |point| {
                    const sleep = jsonField(point, "sleep") orelse continue;
                    if (sleep != .object) continue;
                    var item: json.ObjectMap = .empty;
                    try addCloneOrNull(alloc, &item, "start", nestedJsonField(sleep, "interval", "startTime"));
                    try addCloneOrNull(alloc, &item, "end", nestedJsonField(sleep, "interval", "endTime"));
                    try addCloneOrNull(alloc, &item, "startUtcOffset", nestedJsonField(sleep, "interval", "startUtcOffset"));
                    try addCloneOrNull(alloc, &item, "endUtcOffset", nestedJsonField(sleep, "interval", "endUtcOffset"));
                    try addCloneOrNull(alloc, &item, "type", jsonField(sleep, "type"));
                    try addCloneOrNull(alloc, &item, "stages", jsonField(sleep, "stages"));
                    try addCloneOrNull(alloc, &item, "summary", jsonField(sleep, "summary"));
                    try addCloneOrNull(alloc, &item, "metadata", jsonField(sleep, "metadata"));
                    try sleeps.append(.{ .object = item });
                }
            }
        }
        if (sleeps.items.len > 0) try summary_obj.put(alloc, "sleep", .{ .array = sleeps });
    }

    const exercise_filter = try std.fmt.allocPrint(alloc, "exercise.interval.civil_start_time >= \"{s}\" AND exercise.interval.civil_start_time < \"{s}\"", .{ date, next });
    var exercise_url: std.ArrayList(u8) = .empty;
    try exercise_url.appendSlice(alloc, usersBase());
    try exercise_url.appendSlice(alloc, "/dataTypes/exercise/dataPoints");
    try appendQueryParam(&exercise_url, alloc, "filter", exercise_filter);
    try appendQueryParam(&exercise_url, alloc, "pageSize", "25");
    if (try summaryDecode(alloc, apiGet(auth, alloc, exercise_url.items), "exercise", &errors)) |decoded| {
        var exercises = json.Array.init(alloc);
        if (jsonField(decoded, "dataPoints")) |points| {
            if (points == .array) {
                for (points.array.items) |point| {
                    const exercise = jsonField(point, "exercise") orelse continue;
                    if (exercise != .object) continue;
                    var item: json.ObjectMap = .empty;
                    try addCloneOrNull(alloc, &item, "type", jsonField(exercise, "exerciseType"));
                    try addCloneOrNull(alloc, &item, "name", jsonField(exercise, "displayName"));
                    try addCloneOrNull(alloc, &item, "start", nestedJsonField(exercise, "interval", "startTime"));
                    try addCloneOrNull(alloc, &item, "end", nestedJsonField(exercise, "interval", "endTime"));
                    try addCloneOrNull(alloc, &item, "startUtcOffset", nestedJsonField(exercise, "interval", "startUtcOffset"));
                    try addCloneOrNull(alloc, &item, "endUtcOffset", nestedJsonField(exercise, "interval", "endUtcOffset"));
                    try addCloneOrNull(alloc, &item, "duration", jsonField(exercise, "activeDuration"));
                    try addCloneOrNull(alloc, &item, "metrics", jsonField(exercise, "metricsSummary"));
                    try addCloneOrNull(alloc, &item, "metadata", jsonField(exercise, "exerciseMetadata"));
                    try exercises.append(.{ .object = item });
                }
            }
        }
        if (exercises.items.len > 0) try summary_obj.put(alloc, "exercise", .{ .array = exercises });
    }

    const activity_filter = try std.fmt.allocPrint(alloc, "activity_level.interval.start_time >= \"{s}T00:00:00Z\" AND activity_level.interval.start_time < \"{s}T00:00:00Z\"", .{ date, next });
    var activity_url: std.ArrayList(u8) = .empty;
    try activity_url.appendSlice(alloc, usersBase());
    try activity_url.appendSlice(alloc, "/dataTypes/activity-level/dataPoints");
    try appendQueryParam(&activity_url, alloc, "filter", activity_filter);
    try appendQueryParam(&activity_url, alloc, "pageSize", "50");
    if (try summaryDecode(alloc, apiGet(auth, alloc, activity_url.items), "activity-level", &errors)) |decoded| {
        var levels = json.Array.init(alloc);
        if (jsonField(decoded, "dataPoints")) |points| {
            if (points == .array) {
                for (points.array.items) |point| {
                    if (jsonField(point, "activityLevel")) |level| {
                        try levels.append(try cloneJson(alloc, level));
                    }
                }
            }
        }
        if (levels.items.len > 0) try summary_obj.put(alloc, "activity_levels", .{ .array = levels });
    }

    if (errors.items.len > 0) try summary_obj.put(alloc, "_errors", .{ .array = errors });
    return json.Stringify.valueAlloc(alloc, json.Value{ .object = summary_obj }, .{});
}

// Implement today/yesterday/summary with strict date validation before network work.
fn handleDailySummary(auth: ?*Auth, alloc: Allocator, kind: []const u8, args: ?json.Value) ![]u8 {
    var base_ts = nowSecs();
    if (std.mem.eql(u8, kind, "yesterday")) base_ts -= 86400;
    var date: []const u8 = try dateOnlyFromUnix(alloc, base_ts);
    if (std.mem.eql(u8, kind, "summary")) {
        if (getStr(args, "date")) |provided| {
            if (provided.len > 0) date = provided;
        }
    }
    if (!validDateOnly(date)) return alloc.dupe(u8, "{\"error\":\"Invalid date format (YYYY-MM-DD)\"}");
    const a = auth orelse return alloc.dupe(u8, "{\"error\":\"GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN not configured\"}");
    return buildDailySummary(a, alloc, date);
}

fn getBool(args: ?json.Value, key: []const u8) bool {
    const a = args orelse return false;
    if (a != .object) return false;
    const v = a.object.get(key) orelse return false;
    return v == .bool and v.bool;
}

// Read one string field from an optional JSON arguments object.
fn getStr(args: ?json.Value, key: []const u8) ?[]const u8 {
    const a = args orelse return null;
    if (a != .object) return null;
    const v = a.object.get(key) orelse return null;
    if (v != .string) return null;
    return v.string;
}

// Read one integer/float field as f64 from an optional JSON arguments object.
fn getNum(args: ?json.Value, key: []const u8) ?f64 {
    const a = args orelse return null;
    if (a != .object) return null;
    const v = a.object.get(key) orelse return null;
    return switch (v) {
        .integer => |i| @floatFromInt(i),
        .float => |f| f,
        else => null,
    };
}

// Dispatch the implemented 15-tool subset and return arena-owned JSON text.
fn dispatchTool(auth: ?*Auth, alloc: Allocator, name: []const u8, args: ?json.Value) ![]u8 {
    const eql = std.mem.eql;
    if (eql(u8, name, "list_data_types")) return handleListDataTypes(alloc);
    if (eql(u8, name, "describe_data_type")) {
        const id = getStr(args, "data_type") orelse return alloc.dupe(u8, "{\"error\":\"Missing data_type\"}");
        return handleDescribeDataType(alloc, id);
    }
    if (eql(u8, name, "list_data_points")) return handleListDataPoints(auth, alloc, args);
    if (eql(u8, name, "get_data_point")) return handleGetDataPoint(auth, alloc, args);
    if (eql(u8, name, "get_profile")) return handleApiGet(auth, alloc, "profile");
    if (eql(u8, name, "get_settings")) return handleApiGet(auth, alloc, "settings");
    if (eql(u8, name, "get_identity")) return handleApiGet(auth, alloc, "identity");
    if (eql(u8, name, "list_paired_devices")) return handleApiGet(auth, alloc, "pairedDevices");
    if (eql(u8, name, "get_irn_profile")) return handleApiGet(auth, alloc, "irnProfile");
    if (eql(u8, name, "clear_cache")) return alloc.dupe(u8, "{\"success\":true,\"message\":\"Cache cleared\"}");
    if (eql(u8, name, "add_weight_sample")) return handleAddWeight(auth, alloc, args);
    if (eql(u8, name, "export_exercise_tcx")) return handleExportTcx(auth, alloc, args);
    if (eql(u8, name, "today")) return handleDailySummary(auth, alloc, "today", args);
    if (eql(u8, name, "yesterday")) return handleDailySummary(auth, alloc, "yesterday", args);
    if (eql(u8, name, "summary")) return handleDailySummary(auth, alloc, "summary", args);
    return std.fmt.allocPrint(alloc, "{{\"error\":\"Unknown tool: {s}\"}}", .{name});
}

// ─── MCP JSON serialization helpers ─────────────────────────────────────────

fn appendJsonEscaped(buf: *std.ArrayList(u8), alloc: Allocator, text: []const u8) !void {
    for (text) |c| {
        switch (c) {
            '"' => try buf.appendSlice(alloc, "\\\""),
            '\\' => try buf.appendSlice(alloc, "\\\\"),
            '\n' => try buf.appendSlice(alloc, "\\n"),
            '\r' => try buf.appendSlice(alloc, "\\r"),
            '\t' => try buf.appendSlice(alloc, "\\t"),
            else => try buf.append(alloc, c),
        }
    }
}

fn appendJsonString(buf: *std.ArrayList(u8), alloc: Allocator, text: []const u8) !void {
    try buf.append(alloc, '"');
    try appendJsonEscaped(buf, alloc, text);
    try buf.append(alloc, '"');
}

fn appendJsonLiteral(buf: *std.ArrayList(u8), alloc: Allocator, literal: []const u8) !void {
    try buf.appendSlice(alloc, literal);
}

// Substitute the single token used by static prompt templates.
fn replaceToken(alloc: Allocator, template: []const u8, token: []const u8, value: []const u8) ![]u8 {
    const pos = std.mem.indexOf(u8, template, token) orelse return alloc.dupe(u8, template);
    var out: std.ArrayList(u8) = .empty;
    try out.appendSlice(alloc, template[0..pos]);
    try out.appendSlice(alloc, value);
    try out.appendSlice(alloc, template[pos + token.len ..]);
    return out.toOwnedSlice(alloc);
}

fn promptText(alloc: Allocator, name: []const u8, args: ?json.Value) ?[]u8 {
    var template: []const u8 = undefined;
    var token: []const u8 = undefined;
    var arg_name: []const u8 = undefined;
    var fallback: []const u8 = undefined;
    if (std.mem.eql(u8, name, "health_weekly_review")) {
        template = protocol_metadata.PROMPT_WEEKLY_REVIEW;
        token = "{{end_date}}";
        arg_name = "end_date";
        fallback = "today";
    } else if (std.mem.eql(u8, name, "sleep_quality_analysis")) {
        template = protocol_metadata.PROMPT_SLEEP_QUALITY;
        token = "{{days}}";
        arg_name = "days";
        fallback = "7";
    } else if (std.mem.eql(u8, name, "workout_summary")) {
        template = protocol_metadata.PROMPT_WORKOUT_SUMMARY;
        token = "{{days}}";
        arg_name = "days";
        fallback = "7";
    } else {
        return null;
    }
    const value = getStr(args, arg_name) orelse fallback;
    return replaceToken(alloc, template, token, value) catch null;
}

fn objectFieldJson(buf: *std.ArrayList(u8), alloc: Allocator, key: []const u8, value: []const u8, first: *bool) !void {
    if (!first.*) try buf.append(alloc, ',');
    first.* = false;
    try appendJsonString(buf, alloc, key);
    try buf.append(alloc, ':');
    try appendJsonString(buf, alloc, value);
}

// ─── MCP JSON-RPC handler ────────────────────────────────────────────────────

// Parse one newline-delimited JSON-RPC request and build its complete response.
fn handleRequest(auth: ?*Auth, allocator: Allocator, line: []const u8) ![]u8 {
    const parsed = json.parseFromSlice(json.Value, allocator, line, .{}) catch {
        return try allocator.dupe(u8, "{\"jsonrpc\":\"2.0\",\"id\":null,\"error\":{\"code\":-32700,\"message\":\"Parse error\"}}");
    };
    defer parsed.deinit();

    const root = parsed.value;
    const method_val = root.object.get("method") orelse {
        return try allocator.dupe(u8, "{\"jsonrpc\":\"2.0\",\"id\":null,\"error\":{\"code\":-32600,\"message\":\"Missing method\"}}");
    };
    const method = method_val.string;
    const params = root.object.get("params");

    var id_buf: [64]u8 = undefined;
    var id_str: []const u8 = "null";
    if (root.object.get("id")) |id_val| {
        if (id_val == .integer) {
            id_str = std.fmt.bufPrint(&id_buf, "{d}", .{id_val.integer}) catch "null";
        } else if (id_val == .string) {
            id_str = std.fmt.bufPrint(&id_buf, "\"{s}\"", .{id_val.string}) catch "null";
        }
    }

    if (std.mem.eql(u8, method, "initialize")) {
        return try std.fmt.allocPrint(allocator, "{{\"jsonrpc\":\"2.0\",\"id\":{s},\"result\":{{\"protocolVersion\":\"2025-11-25\",\"capabilities\":{{\"tools\":{{}},\"resources\":{{}},\"prompts\":{{}}}},\"serverInfo\":{{\"name\":\"google-health-mcp\",\"version\":\"0.2.0\"}}}}}}", .{id_str});
    } else if (std.mem.eql(u8, method, "notifications/initialized")) {
        return try allocator.dupe(u8, "");
    } else if (std.mem.eql(u8, method, "tools/list")) {
        var buf: std.ArrayList(u8) = .empty;
        const prefix = try std.fmt.allocPrint(allocator, "{{\"jsonrpc\":\"2.0\",\"id\":{s},\"result\":{{\"tools\":[", .{id_str});
        try buf.appendSlice(allocator, prefix);
        for (TOOLS, 0..) |t, i| {
            if (i > 0) try buf.appendSlice(allocator, ",");
            try buf.appendSlice(allocator, "{\"name\":");
            try appendJsonString(&buf, allocator, t.name);
            if (t.title) |title| {
                try buf.appendSlice(allocator, ",\"title\":");
                try appendJsonString(&buf, allocator, title);
            }
            try buf.appendSlice(allocator, ",\"description\":");
            try appendJsonString(&buf, allocator, t.description);
            try buf.appendSlice(allocator, ",\"inputSchema\":");
            try appendJsonLiteral(&buf, allocator, t.input_schema_json);
            if (t.annotations_json) |annotations| {
                try buf.appendSlice(allocator, ",\"annotations\":");
                try appendJsonLiteral(&buf, allocator, annotations);
            }
            try buf.append(allocator, '}');
        }
        try buf.appendSlice(allocator, "]}}");
        return buf.toOwnedSlice(allocator);
    } else if (std.mem.eql(u8, method, "resources/list")) {
        return try std.fmt.allocPrint(allocator, "{{\"jsonrpc\":\"2.0\",\"id\":{s},\"result\":{s}}}", .{ id_str, protocol_metadata.RESOURCES_LIST_JSON });
    } else if (std.mem.eql(u8, method, "resources/templates/list")) {
        return try std.fmt.allocPrint(allocator, "{{\"jsonrpc\":\"2.0\",\"id\":{s},\"result\":{s}}}", .{ id_str, protocol_metadata.RESOURCE_TEMPLATES_LIST_JSON });
    } else if (std.mem.eql(u8, method, "resources/read")) {
        const uri = if (params) |pval| getStr(pval, "uri") else null;
        if (uri == null) return try errResp(allocator, id_str, "Missing resource uri");
        const u = uri.?;
        var text: ?[]u8 = null;
        if (std.mem.eql(u8, u, "health://profile")) {
            text = try handleApiGet(auth, allocator, "profile");
        } else if (std.mem.eql(u8, u, "health://settings")) {
            text = try handleApiGet(auth, allocator, "settings");
        } else if (std.mem.eql(u8, u, "health://devices")) {
            text = try handleApiGet(auth, allocator, "pairedDevices");
        } else if (std.mem.startsWith(u8, u, "health://summary/")) {
            // The partial summary implementation currently ignores its arguments;
            // keeping the delegation preserves the correct resource transport shape.
            text = try dispatchTool(auth, allocator, "summary", null);
        } else {
            return try errResp(allocator, id_str, "Unknown resource URI");
        }

        var buf: std.ArrayList(u8) = .empty;
        const prefix = try std.fmt.allocPrint(allocator, "{{\"jsonrpc\":\"2.0\",\"id\":{s},\"result\":{{\"contents\":[{{\"uri\":", .{id_str});
        try buf.appendSlice(allocator, prefix);
        try appendJsonString(&buf, allocator, u);
        try buf.appendSlice(allocator, ",\"mimeType\":\"application/json\",\"text\":");
        try appendJsonString(&buf, allocator, text.?);
        try buf.appendSlice(allocator, "}]}}");
        return buf.toOwnedSlice(allocator);
    } else if (std.mem.eql(u8, method, "prompts/list")) {
        return try std.fmt.allocPrint(allocator, "{{\"jsonrpc\":\"2.0\",\"id\":{s},\"result\":{s}}}", .{ id_str, protocol_metadata.PROMPTS_LIST_JSON });
    } else if (std.mem.eql(u8, method, "prompts/get")) {
        const prompt_name = if (params) |pval| getStr(pval, "name") else null;
        if (prompt_name == null) return try errResp(allocator, id_str, "Missing prompt name");
        const prompt_args = if (params) |pval| pval.object.get("arguments") else null;
        const text = promptText(allocator, prompt_name.?, prompt_args) orelse return try errResp(allocator, id_str, "Unknown prompt");

        var buf: std.ArrayList(u8) = .empty;
        const prefix = try std.fmt.allocPrint(allocator, "{{\"jsonrpc\":\"2.0\",\"id\":{s},\"result\":{{\"description\":", .{id_str});
        try buf.appendSlice(allocator, prefix);
        const description = try std.fmt.allocPrint(allocator, "Health analysis prompt: {s}", .{prompt_name.?});
        try appendJsonString(&buf, allocator, description);
        try buf.appendSlice(allocator, ",\"messages\":[{\"role\":\"user\",\"content\":{\"type\":\"text\",\"text\":");
        try appendJsonString(&buf, allocator, text);
        try buf.appendSlice(allocator, "}}]}}");
        return buf.toOwnedSlice(allocator);
    } else if (std.mem.eql(u8, method, "tools/call")) {
        const tool_name = if (params) |p| (p.object.get("name") orelse return try errResp(allocator, id_str, "Missing tool name")).string else return try errResp(allocator, id_str, "Missing params");
        const tool_args = if (params) |p| p.object.get("arguments") else null;

        const tool_result = try dispatchTool(auth, allocator, tool_name, tool_args);

        var buf: std.ArrayList(u8) = .empty;
        const prefix = try std.fmt.allocPrint(allocator, "{{\"jsonrpc\":\"2.0\",\"id\":{s},\"result\":{{\"content\":[{{\"type\":\"text\",\"text\":", .{id_str});
        try buf.appendSlice(allocator, prefix);
        try appendJsonString(&buf, allocator, tool_result);
        try buf.appendSlice(allocator, "}]");

        // Validate the textual payload once. Object payloads are also exposed as
        // structuredContent, and a top-level error object maps to MCP isError.
        var is_error = false;
        var has_structured = false;
        if (json.parseFromSlice(json.Value, allocator, tool_result, .{}) catch null) |parsed_tool| {
            defer parsed_tool.deinit();
            if (parsed_tool.value == .object) {
                has_structured = true;
                is_error = parsed_tool.value.object.get("error") != null;
            }
        }
        if (is_error) try buf.appendSlice(allocator, ",\"isError\":true");
        if (has_structured) {
            try buf.appendSlice(allocator, ",\"structuredContent\":");
            try appendJsonLiteral(&buf, allocator, tool_result);
        }
        try buf.appendSlice(allocator, "}}");
        return buf.toOwnedSlice(allocator);
    } else {
        return try std.fmt.allocPrint(allocator, "{{\"jsonrpc\":\"2.0\",\"id\":{s},\"error\":{{\"code\":-32601,\"message\":\"Method not found\"}}}}", .{id_str});
    }
}

// Build a JSON-RPC invalid-params style error response.
fn errResp(allocator: Allocator, id: []const u8, msg: []const u8) ![]u8 {
    return try std.fmt.allocPrint(allocator, "{{\"jsonrpc\":\"2.0\",\"id\":{s},\"error\":{{\"code\":-32602,\"message\":\"{s}\"}}}}", .{ id, msg });
}

// ─── Minimal HTTP transport: POST /mcp, Bearer MCP_API_KEY auth ──────────────
// Single-threaded, one request per connection. No SSE/sessions — partial impl.

const sockaddr_in = extern struct {
    family: u16 = 2, // AF_INET
    port: u16 = 0,
    addr: u32 = 0,
    zero: [8]u8 = [_]u8{0} ** 8,
};

// Compare bearer bytes in constant time after folding in the length difference.
fn ctEqual(a: []const u8, b: []const u8) bool {
    var diff: usize = a.len ^ b.len;
    for (0..@min(a.len, b.len)) |i| diff |= a[i] ^ b[i];
    return diff == 0;
}

// Send one small JSON HTTP response on a blocking socket.
fn httpReply(fd: c_int, code: u16, status: []const u8, body: []const u8) void {
    var head: [256]u8 = undefined;
    const h = std.fmt.bufPrint(&head, "HTTP/1.1 {d} {s}\r\nContent-Type: application/json\r\nContent-Length: {d}\r\nConnection: close\r\n\r\n", .{ code, status, body.len }) catch return;
    _ = send(fd, h.ptr, h.len, 0);
    if (body.len > 0) _ = send(fd, body.ptr, body.len, 0);
}

fn findHeaderCase(req: []const u8, name: []const u8) ?[]const u8 {
    // Case-insensitive "\nName:" scan.
    var i: usize = 0;
    while (i + name.len + 2 < req.len) : (i += 1) {
        if (req[i] != '\n') continue;
        if (strncasecmp(req.ptr + i + 1, name.ptr, name.len) == 0 and req[i + 1 + name.len] == ':') {
            var v = req[i + 2 + name.len ..];
            while (v.len > 0 and (v[0] == ' ' or v[0] == '\t')) v = v[1..];
            var end: usize = 0;
            while (end < v.len and v[end] != '\r' and v[end] != '\n') end += 1;
            return v[0..end];
        }
    }
    return null;
}

// Normalize a Host header to a hostname without its port.
fn hostOnly(value: []const u8) []const u8 {
    const v = std.mem.trim(u8, value, " \t\r\n");
    if (v.len == 0) return "";
    if (v[0] == '[') {
        const close_pos = std.mem.indexOfScalar(u8, v, ']') orelse return "";
        return v[1..close_pos];
    }
    if (std.mem.indexOfScalar(u8, v, ':')) |first_colon| {
        if (std.mem.indexOfScalarPos(u8, v, first_colon + 1, ':') == null) {
            return v[0..first_colon];
        }
    }
    return v;
}

fn hostMatches(host: []const u8, candidate: []const u8) bool {
    const normalized = hostOnly(candidate);
    return normalized.len > 0 and std.ascii.eqlIgnoreCase(host, normalized);
}

// Enforce the loopback/configured Host allowlist used as DNS-rebinding defense.
fn hostAllowed(req: []const u8, configured_host: []const u8) bool {
    const raw = findHeaderCase(req, "host") orelse return false;
    const host = hostOnly(raw);
    if (host.len == 0) return false;

    var allowed = hostMatches(host, configured_host) or
        std.ascii.eqlIgnoreCase(host, "localhost") or
        std.mem.eql(u8, host, "127.0.0.1") or
        std.mem.eql(u8, host, "::1");
    if (!allowed) {
        if (getEnv("PUBLIC_HOST")) |public_host| {
            allowed = hostMatches(host, public_host);
        }
    }
    return allowed;
}

// Handle one complete request/response cycle on an accepted blocking socket.
fn httpHandleConn(auth: ?*Auth, api_key: []const u8, configured_host: []const u8, fd: c_int) void {
    defer _ = close(fd);
    var arena = std.heap.ArenaAllocator.init(std.heap.page_allocator);
    defer arena.deinit();
    const alloc = arena.allocator();

    const buf = alloc.alloc(u8, 1024 * 1024) catch return;
    var total: usize = 0;
    var body_start: usize = 0;
    var want_body: usize = 0;
    var headers_done = false;
    while (total < buf.len) {
        if (!headers_done) {
            if (std.mem.indexOf(u8, buf[0..total], "\r\n\r\n")) |pos| {
                headers_done = true;
                body_start = pos + 4;
                if (findHeaderCase(buf[0..pos], "content-length")) |cl|
                    want_body = std.fmt.parseInt(usize, cl, 10) catch 0;
            }
        }
        if (headers_done and total - body_start >= want_body) break;
        const n = recv(fd, buf.ptr + total, buf.len - total, 0);
        if (n <= 0) break;
        total += @intCast(n);
    }
    if (total == 0 or !headers_done) return;
    const req = buf[0..total];

    // Method + path
    const sp1 = std.mem.indexOfScalar(u8, req, ' ') orelse return;
    const method = req[0..sp1];
    const sp2 = std.mem.indexOfScalarPos(u8, req, sp1 + 1, ' ') orelse return;
    const path = req[sp1 + 1 .. sp2];
    if (!hostAllowed(req, configured_host)) {
        return httpReply(fd, 421, "Misdirected Request", "{\"error\":\"Invalid Host header\"}");
    }
    if (std.mem.eql(u8, path, "/health")) {
        if (std.mem.eql(u8, method, "GET")) return httpReply(fd, 200, "OK", "{\"status\":\"ok\"}");
        return httpReply(fd, 405, "Method Not Allowed", "{\"error\":\"GET only\"}");
    }
    if (!std.mem.eql(u8, method, "POST")) {
        return httpReply(fd, 405, "Method Not Allowed", "{\"error\":\"POST only\"}");
    }
    if (!std.mem.eql(u8, path, "/mcp") and !std.mem.eql(u8, path, "/")) {
        return httpReply(fd, 404, "Not Found", "{\"error\":\"not found\"}");
    }

    const authz = findHeaderCase(req, "authorization") orelse {
        return httpReply(fd, 401, "Unauthorized", "{\"error\":\"unauthorized\"}");
    };
    if (authz.len < 8 or !std.ascii.eqlIgnoreCase(authz[0..7], "Bearer ")) {
        return httpReply(fd, 401, "Unauthorized", "{\"error\":\"unauthorized\"}");
    }
    if (!ctEqual(authz[7..], api_key)) {
        return httpReply(fd, 401, "Unauthorized", "{\"error\":\"unauthorized\"}");
    }

    const resp = handleRequest(auth, alloc, req[body_start..]) catch {
        return httpReply(fd, 500, "Internal Server Error", "{\"error\":\"internal\"}");
    };
    if (resp.len == 0) {
        return httpReply(fd, 202, "Accepted", "");
    }
    httpReply(fd, 200, "OK", resp);
}

// Run the intentionally simple single-threaded IPv4 HTTP accept loop.
fn serveHttp(auth: ?*Auth, host: [:0]const u8, port: u16, api_key: []const u8) u8 {
    const srv = socket(2, 1, 0); // AF_INET, SOCK_STREAM
    if (srv < 0) return 1;
    defer _ = close(srv);
    const one: c_int = 1;
    _ = setsockopt(srv, 1, 2, &one, @sizeOf(c_int)); // SOL_SOCKET, SO_REUSEADDR

    var addr = sockaddr_in{ .port = htons(port) };
    if (inet_pton(2, host.ptr, &addr.addr) != 1) {
        fdWrite(2, "HOST must be an IPv4 address\n");
        return 1;
    }
    if (bind(srv, &addr, @sizeOf(sockaddr_in)) != 0 or listen(srv, 16) != 0) {
        fdWrite(2, "bind/listen failed\n");
        return 1;
    }

    while (true) {
        const fd = accept(srv, null, null);
        if (fd < 0) continue;
        httpHandleConn(auth, api_key, host, fd);
    }
}

// ─── Main: stdio loop via raw POSIX ─────────────────────────────────────────

// Process entry point: newline-delimited stdio by default or minimal guarded HTTP with --http.
pub fn main(init: std.process.Init.Minimal) !void {
    const allocator = std.heap.page_allocator;

    const http_mode = blk: {
        for (init.args.vector[1..]) |arg| {
            if (std.mem.eql(u8, std.mem.sliceTo(arg, 0), "--http")) break :blk true;
        }
        break :blk false;
    };

    // OAuth state — created only when all env vars present; API tools degrade
    // gracefully without it so parity checks and registry tools still work.
    var threaded: std.Io.Threaded = .init(allocator, .{});
    defer threaded.deinit();

    var auth_state: ?Auth = null;
    if (getEnv("GOOGLE_CLIENT_ID")) |cid| {
        if (getEnv("GOOGLE_CLIENT_SECRET")) |csec| {
            if (getEnv("GOOGLE_REFRESH_TOKEN")) |rtok| {
                auth_state = .{
                    .long_alloc = allocator,
                    .client = .{ .allocator = allocator, .io = threaded.io() },
                    .client_id = cid,
                    .client_secret = csec,
                    .refresh_token = rtok,
                };
            }
        }
    }
    if (auth_state == null) {
        fdWrite(2, "Warning: GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN not set. API tools will not work.\n");
    }
    defer if (auth_state) |*a| a.client.deinit();

    const auth_ptr: ?*Auth = if (auth_state) |*a| a else null;

    if (http_mode) {
        const key = getEnv("MCP_API_KEY") orelse {
            fdWrite(2, "MCP_API_KEY env var required for --http mode\n");
            return error.MissingApiKey;
        };
        const host = getEnv("HOST") orelse "127.0.0.1";
        const port: u16 = blk: {
            const p = getEnv("PORT") orelse break :blk 3000;
            break :blk std.fmt.parseInt(u16, p, 10) catch 3000;
        };
        std.process.exit(serveHttp(auth_ptr, host, port, key));
    }

    const stdin_fd: posix.fd_t = 0;

    var line_buf: [1024 * 1024]u8 = undefined;
    var line_len: usize = 0;

    var byte_buf: [1]u8 = undefined;
    while (true) {
        const n = posix.read(stdin_fd, &byte_buf) catch break;
        if (n == 0) break; // EOF

        if (byte_buf[0] == '\n') {
            if (line_len == 0) continue;
            const line = line_buf[0..line_len];
            line_len = 0;

            var arena = std.heap.ArenaAllocator.init(allocator);
            defer arena.deinit();

            const response = handleRequest(auth_ptr, arena.allocator(), line) catch continue;
            if (response.len == 0) continue;

            fdWrite(1, response);
            fdWrite(1, "\n");
        } else {
            if (line_len < line_buf.len) {
                line_buf[line_len] = byte_buf[0];
                line_len += 1;
            }
        }
    }
}
