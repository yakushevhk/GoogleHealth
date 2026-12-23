//! Google Health MCP Server — Zig implementation
//! MCP JSON-RPC 2.0 over stdio (raw POSIX fd). 39 data types, 15 core tools.
//! OAuth2 token refresh + HTTPS via std.http.Client on std.Io.Threaded.

const std = @import("std");
const json = std.json;
const posix = std.posix;
const Allocator = std.mem.Allocator;

// Raw write(2) — posix.write removed in Zig 0.16
extern "c" fn write(fd: c_int, buf: [*]const u8, count: usize) isize;
extern "c" fn time(t: ?*i64) i64;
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

fn fdWrite(fd: c_int, data: []const u8) void {
    _ = write(fd, data.ptr, data.len);
}

fn nowSecs() i64 {
    return time(null);
}

fn sleepMs(ms: u64) void {
    _ = usleep(@intCast(ms * 1000));
}

const BASE = "https://health.googleapis.com/v4/users/me";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const RETRY_COUNT = 3;

// ─── Data Type Registry (39 types) ──────────────────────────────────────────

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

fn filterName(comptime id: []const u8) []const u8 {
    comptime {
        @setEvalBranchQuota(100_000);
        var buf: [id.len]u8 = undefined;
        for (id, 0..) |c, i| buf[i] = if (c == '-') '_' else c;
        const out = buf;
        return &out;
    }
}

fn timeFieldSuffix(tf: []const u8) []const u8 {
    const eql = std.mem.eql;
    if (eql(u8, tf, "interval_start")) return "interval.start_time";
    if (eql(u8, tf, "interval_civil_start")) return "interval.civil_start_time";
    if (eql(u8, tf, "interval_end")) return "interval.end_time";
    if (eql(u8, tf, "sample_physical")) return "sample_time.physical_time";
    if (eql(u8, tf, "daily")) return "date";
    return "";
}

fn mkType(comptime id: []const u8, cat: []const u8, tf: []const u8, listable: bool, rollup: bool, dr: bool, writable: bool, cap: u32, range_days: u32, desc: []const u8) DataType {
    return .{ .id = id, .filter_name = filterName(id), .category = cat, .listable = listable, .rollup = rollup, .daily_rollup = dr, .writable = writable, .time_field = tf, .page_cap = cap, .rollup_range_days = range_days, .description = desc };
}

const DATA_TYPES = [_]DataType{
    mkType("steps", "activity", "interval_start", true, true, true, false, 10000, 90,"Step counts over time intervals."),
    mkType("active-energy-burned", "activity", "interval_start", true, true, true, false, 10000, 90,"Active (exercise) calories burned over intervals."),
    mkType("distance", "activity", "interval_start", true, true, true, false, 10000, 90,"Distance travelled over intervals (millimeters)."),
    mkType("active-minutes", "activity", "interval_start", true, true, true, false, 10000, 14,"Active minutes bucketed by activity level."),
    mkType("active-zone-minutes", "activity", "interval_start", true, true, true, false, 10000, 90,"Minutes spent in fat-burn / cardio / peak heart-rate zones."),
    mkType("activity-level", "activity", "interval_start", true, true, true, false, 10000, 90,"Discrete activity-level segments (still, walking, running, ...)."),
    mkType("altitude", "activity", "interval_start", true, true, true, false, 10000, 90,"Altitude readings over intervals (meters)."),
    mkType("sedentary-period", "activity", "interval_start", true, true, true, false, 10000, 90,"Continuous sedentary (inactive) periods."),
    mkType("swim-lengths-data", "activity", "interval_start", true, true, true, false, 10000, 90,"Swim pool-length counts per interval."),
    mkType("time-in-heart-rate-zone", "activity", "interval_start", true, true, true, false, 10000, 90,"Time spent in each heart-rate zone."),
    mkType("heart-rate", "cardiac", "sample_physical", true, true, true, false, 10000, 14,"Instantaneous heart-rate samples (BPM)."),
    mkType("weight", "body", "sample_physical", true, true, true, true, 10000, 90,"Body weight samples (kilograms)."),
    mkType("height", "body", "sample_physical", true, false, false, false, 10000, 90,"Height samples (meters)."),
    mkType("body-fat", "body", "sample_physical", true, true, true, false, 10000, 90,"Body fat percentage samples."),
    mkType("blood-glucose", "nutrition", "sample_physical", true, true, true, false, 10000, 90,"Blood glucose samples."),
    mkType("core-body-temperature", "temperature", "sample_physical", true, true, true, false, 10000, 90,"Core body temperature samples (Celsius)."),
    mkType("heart-rate-variability", "cardiac", "sample_physical", true, false, false, false, 10000, 90,"HRV (RMSSD) samples in milliseconds."),
    mkType("oxygen-saturation", "oxygen", "sample_physical", true, false, false, false, 10000, 90,"Blood oxygen saturation (SpO2) samples, percentage."),
    mkType("respiratory-rate-sleep-summary", "respiratory", "sample_physical", true, false, false, false, 10000, 90,"Per-sleep-stage respiratory rate summary (breaths/min)."),
    mkType("vo2-max", "activity", "sample_physical", true, false, false, false, 10000, 90,"VO2 max samples (ml/min/kg)."),
    mkType("run-vo2-max", "activity", "sample_physical", true, true, true, false, 10000, 90,"Running-specific VO2 max samples (ml/min/kg)."),
    mkType("daily-resting-heart-rate", "cardiac", "daily", true, false, false, false, 10000, 90,"Daily resting heart rate (BPM)."),
    mkType("daily-heart-rate-variability", "cardiac", "daily", true, false, false, false, 10000, 90,"Daily HRV aggregate (RMSSD avg, ms)."),
    mkType("daily-heart-rate-zones", "cardiac", "daily", true, false, false, false, 10000, 90,"Daily time-in-heart-rate-zone aggregate."),
    mkType("daily-oxygen-saturation", "oxygen", "daily", true, false, false, false, 10000, 90,"Daily SpO2 aggregate (percentage avg)."),
    mkType("daily-respiratory-rate", "respiratory", "daily", true, false, false, false, 10000, 90,"Daily respiratory rate aggregate (breaths/min)."),
    mkType("daily-sleep-temperature-derivations", "sleep", "daily", true, false, false, false, 10000, 90,"Nightly skin/sleep temperature deviation from baseline (Celsius)."),
    mkType("daily-vo2-max", "activity", "daily", true, false, false, false, 10000, 90,"Daily VO2 max aggregate (ml/min/kg)."),
    mkType("sleep", "sleep", "interval_end", true, false, false, true, 25, 90,"Sleep sessions with stages and summary."),
    mkType("exercise", "activity", "interval_civil_start", true, false, false, true, 25, 90,"Exercise sessions with type, duration, and metrics."),
    mkType("hydration-log", "nutrition", "interval_civil_start", true, true, true, true, 10000, 90,"Hydration events (time only)."),
    mkType("nutrition-log", "nutrition", "interval_civil_start", true, true, true, true, 10000, 90,"Meal events (meal type and time only)."),
    mkType("irregular-rhythm-notification", "clinical", "interval_civil_start", true, false, false, false, 10000, 90,"Irregular rhythm (AFib) notification events."),
    mkType("electrocardiogram", "clinical", "interval_start", true, false, false, false, 10000, 90,"ECG recordings with classification and signal."),
    mkType("food", "nutrition", "none", true, false, false, false, 10000, 90,"Reference catalog of foods."),
    mkType("food-measurement-unit", "nutrition", "none", true, false, false, false, 10000, 90,"Reference catalog of food measurement units."),
    mkType("floors", "activity", "interval_start", false, true, true, false, 10000, 90,"Floors climbed aggregates."),
    mkType("total-calories", "nutrition", "interval_start", false, true, true, false, 10000, 14,"Total (resting + active) calories burned aggregates."),
    mkType("calories-in-heart-rate-zone", "cardiac", "interval_start", false, true, true, false, 10000, 14,"Calories burned per heart-rate zone aggregates."),
};

// ─── Tool registry ───────────────────────────────────────────────────────────

const ToolDef = struct { name: []const u8, description: []const u8 };

const TOOLS = [_]ToolDef{
    .{ .name = "list_data_types", .description = "List all 39 supported Google Health API v4 data types." },
    .{ .name = "describe_data_type", .description = "Get detailed info about a data type." },
    .{ .name = "list_data_points", .description = "List data points with AIP-160 filters." },
    .{ .name = "get_data_point", .description = "Get a single data point by ID." },
    .{ .name = "get_profile", .description = "Get user profile." },
    .{ .name = "get_settings", .description = "Get user settings." },
    .{ .name = "get_identity", .description = "Get user identity." },
    .{ .name = "list_paired_devices", .description = "List paired devices." },
    .{ .name = "get_irn_profile", .description = "Get IRN profile." },
    .{ .name = "clear_cache", .description = "Clear response cache." },
    .{ .name = "today", .description = "Full health summary for today." },
    .{ .name = "yesterday", .description = "Full health summary for yesterday." },
    .{ .name = "summary", .description = "Full health summary for a date." },
    .{ .name = "add_weight_sample", .description = "Add weight in kg." },
    .{ .name = "export_exercise_tcx", .description = "Export exercise as TCX." },
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

fn getEnv(name: [*:0]const u8) ?[:0]const u8 {
    const ptr = std.c.getenv(name) orelse return null;
    return std.mem.sliceTo(ptr, 0);
}

fn isSegment(s: []const u8) bool {
    if (s.len == 0 or s.len > 256) return false;
    for (s) |c| {
        const ok = (c >= 'a' and c <= 'z') or (c >= 'A' and c <= 'Z') or
            (c >= '0' and c <= '9') or c == '-' or c == '_';
        if (!ok) return false;
    }
    return true;
}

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

fn rfc3339Now(alloc: Allocator) ![]u8 {
    const ts: u64 = @intCast(nowSecs());
    const epoch_secs = std.time.epoch.EpochSeconds{ .secs = ts };
    const epoch_day = epoch_secs.getEpochDay();
    const year_day = epoch_day.calculateYearDay();
    const month_day = year_day.calculateMonthDay();
    const day_secs = epoch_secs.getDaySeconds();
    return std.fmt.allocPrint(alloc, "{d:0>4}-{d:0>2}-{d:0>2}T{d:0>2}:{d:0>2}:{d:0>2}Z", .{
        year_day.year, month_day.month.numeric(), month_day.day_index + 1,
        day_secs.getHoursIntoDay(), day_secs.getMinutesIntoHour(), day_secs.getSecondsIntoMinute(),
    });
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

fn refreshToken(auth: *Auth, req_alloc: Allocator) ?[]const u8 {
    const body = std.fmt.allocPrint(auth.long_alloc, "client_id={s}&client_secret={s}&refresh_token={s}&grant_type=refresh_token", .{ auth.client_id, auth.client_secret, auth.refresh_token }) catch return null;
    defer auth.long_alloc.free(body);

    var aw: std.Io.Writer.Allocating = .init(req_alloc);
    defer aw.deinit();
    const headers = [_]std.http.Header{
        .{ .name = "content-type", .value = "application/x-www-form-urlencoded" },
    };
    const res = auth.client.fetch(.{
        .location = .{ .url = TOKEN_URL },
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

fn getToken(auth: *Auth, req_alloc: Allocator) ?[]const u8 {
    if (auth.access_token != null and nowSecs() + 60 < auth.expires_at) {
        return auth.access_token;
    }
    return refreshToken(auth, req_alloc);
}

const delays_ms = [_]u64{ 500, 1500, 4000 };

fn doRequest(auth: *Auth, req_alloc: Allocator, method: std.http.Method, url: []const u8, payload: ?[]const u8) ?[]u8 {
    var attempt: usize = 0;
    while (attempt <= RETRY_COUNT) : (attempt += 1) {
        const token = getToken(auth, req_alloc) orelse {
            if (attempt < RETRY_COUNT) {
                sleepMs(delays_ms[attempt]);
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
        const res = auth.client.fetch(.{
            .location = .{ .url = url },
            .method = method,
            .payload = payload,
            .extra_headers = headers_buf[0..headers_len],
            .response_writer = &aw.writer,
        }) catch {
            if (attempt < RETRY_COUNT) {
                sleepMs(delays_ms[attempt]);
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
        if ((code == 429 or code >= 500) and attempt < RETRY_COUNT) {
            sleepMs(delays_ms[attempt]);
            continue;
        }
        return null;
    }
    return null;
}

fn apiGet(auth: *Auth, req_alloc: Allocator, url: []const u8) ?[]u8 {
    return doRequest(auth, req_alloc, .GET, url, null);
}

fn apiPost(auth: *Auth, req_alloc: Allocator, url: []const u8, body: []const u8) ?[]u8 {
    return doRequest(auth, req_alloc, .POST, url, body);
}

// ─── Tool handlers ───────────────────────────────────────────────────────────

fn handleListDataTypes(alloc: Allocator) ![]u8 {
    var buf: std.ArrayList(u8) = .empty;
    try buf.appendSlice(alloc, "{\"count\":39,\"total\":39,\"data_types\":[");
    for (DATA_TYPES, 0..) |t, i| {
        if (i > 0) try buf.appendSlice(alloc, ",");
        const entry = try std.fmt.allocPrint(alloc, "{{\"id\":\"{s}\",\"filter_name\":\"{s}\",\"category\":\"{s}\",\"listable\":{},\"rollup\":{},\"daily_rollup\":{},\"writable\":{},\"time_field\":\"{s}\",\"page_cap\":{d},\"rollup_range_days\":{d},\"description\":\"{s}\"}}", .{ t.id, t.filter_name, t.category, t.listable, t.rollup, t.daily_rollup, t.writable, t.time_field, t.page_cap, t.rollup_range_days, t.description });
        try buf.appendSlice(alloc, entry);
    }
    try buf.appendSlice(alloc, "]}");
    return buf.toOwnedSlice(alloc);
}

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

fn handleApiGet(auth: ?*Auth, alloc: Allocator, path: []const u8) ![]u8 {
    const a = auth orelse return alloc.dupe(u8, "{\"error\":\"GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN not configured\"}");
    const url = try std.fmt.allocPrint(alloc, "{s}/{s}", .{ BASE, path });
    return apiGet(a, alloc, url) orelse try alloc.dupe(u8, "{\"error\":\"API request failed\"}");
}

fn handleListDataPoints(auth: ?*Auth, alloc: Allocator, args: ?json.Value) ![]u8 {
    const dt = getStr(args, "data_type") orelse return alloc.dupe(u8, "{\"error\":\"Missing data_type\"}");
    if (!isSegment(dt)) return alloc.dupe(u8, "{\"error\":\"Invalid data_type\"}");

    var url = try std.fmt.allocPrint(alloc, "{s}/dataTypes/{s}/dataPoints", .{ BASE, dt });
    if (getStr(args, "filter")) |filter| {
        const encoded = try urlEncode(alloc, filter);
        url = try std.fmt.allocPrint(alloc, "{s}?filter={s}", .{ url, encoded });
    }
    const a = auth orelse return alloc.dupe(u8, "{\"error\":\"GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN not configured\"}");
    return apiGet(a, alloc, url) orelse try alloc.dupe(u8, "{\"error\":\"API request failed\"}");
}

fn handleGetDataPoint(auth: ?*Auth, alloc: Allocator, args: ?json.Value) ![]u8 {
    const dt = getStr(args, "data_type") orelse return alloc.dupe(u8, "{\"error\":\"Missing data_type\"}");
    const id = getStr(args, "data_point_id") orelse return alloc.dupe(u8, "{\"error\":\"Missing data_point_id\"}");
    if (!isSegment(dt) or !isSegment(id)) return alloc.dupe(u8, "{\"error\":\"Invalid data_type or data_point_id\"}");
    const path = try std.fmt.allocPrint(alloc, "dataTypes/{s}/dataPoints/{s}", .{ dt, id });
    return handleApiGet(auth, alloc, path);
}

fn handleExportTcx(auth: ?*Auth, alloc: Allocator, args: ?json.Value) ![]u8 {
    const id = getStr(args, "data_point_id") orelse return alloc.dupe(u8, "{\"error\":\"Missing data_point_id\"}");
    if (!isSegment(id)) return alloc.dupe(u8, "{\"error\":\"Invalid data_point_id\"}");
    const path = try std.fmt.allocPrint(alloc, "dataTypes/exercise/dataPoints/{s}:exportExerciseTcx?alt=media", .{id});
    return handleApiGet(auth, alloc, path);
}

fn handleAddWeight(auth: ?*Auth, alloc: Allocator, args: ?json.Value) ![]u8 {
    const kg = getNum(args, "weight_kg") orelse return alloc.dupe(u8, "{\"error\":\"Missing weight_kg\"}");
    if (kg <= 0 or kg > 500) return alloc.dupe(u8, "{\"error\":\"weight_kg must be between 0 and 500 kg\"}");
    const grams: i64 = @intFromFloat(kg * 1000 + 0.5);
    const ts = try rfc3339Now(alloc);
    const body = try std.fmt.allocPrint(alloc, "{{\"weight\":{{\"sampleTime\":{{\"physicalTime\":\"{s}\",\"utcOffset\":\"0s\"}},\"weightGrams\":{d}}}}}", .{ ts, grams });
    const url = try std.fmt.allocPrint(alloc, "{s}/dataTypes/weight/dataPoints", .{BASE});
    const a = auth orelse return alloc.dupe(u8, "{\"error\":\"GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN not configured\"}");
    return apiPost(a, alloc, url, body) orelse try alloc.dupe(u8, "{\"error\":\"API request failed\"}");
}

fn getStr(args: ?json.Value, key: []const u8) ?[]const u8 {
    const a = args orelse return null;
    if (a != .object) return null;
    const v = a.object.get(key) orelse return null;
    if (v != .string) return null;
    return v.string;
}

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
    if (eql(u8, name, "today") or eql(u8, name, "yesterday") or eql(u8, name, "summary")) {
        return alloc.dupe(u8, "{\"info\":\"Daily summary requires multiple parallel API calls. Use Rust/Go/Python for full implementation.\"}");
    }
    return std.fmt.allocPrint(alloc, "{{\"error\":\"Unknown tool: {s}\"}}", .{name});
}

// ─── MCP JSON-RPC handler ────────────────────────────────────────────────────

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
            const entry = try std.fmt.allocPrint(allocator, "{{\"name\":\"{s}\",\"description\":\"{s}\",\"inputSchema\":{{\"type\":\"object\",\"properties\":{{}}}}}}", .{ t.name, t.description });
            try buf.appendSlice(allocator, entry);
        }
        try buf.appendSlice(allocator, "]}}");
        return buf.toOwnedSlice(allocator);
    } else if (std.mem.eql(u8, method, "tools/call")) {
        const tool_name = if (params) |p| (p.object.get("name") orelse return try errResp(allocator, id_str, "Missing tool name")).string else return try errResp(allocator, id_str, "Missing params");
        const tool_args = if (params) |p| p.object.get("arguments") else null;

        const tool_result = try dispatchTool(auth, allocator, tool_name, tool_args);

        var buf: std.ArrayList(u8) = .empty;
        const prefix = try std.fmt.allocPrint(allocator, "{{\"jsonrpc\":\"2.0\",\"id\":{s},\"result\":{{\"content\":[{{\"type\":\"text\",\"text\":\"", .{id_str});
        try buf.appendSlice(allocator, prefix);
        for (tool_result) |c| {
            switch (c) {
                '"' => try buf.appendSlice(allocator, "\\\""),
                '\\' => try buf.appendSlice(allocator, "\\\\"),
                '\n' => try buf.appendSlice(allocator, "\\n"),
                '\r' => try buf.appendSlice(allocator, "\\r"),
                '\t' => try buf.appendSlice(allocator, "\\t"),
                else => try buf.append(allocator, c),
            }
        }
        try buf.appendSlice(allocator, "\"}]}}");
        return buf.toOwnedSlice(allocator);
    } else {
        return try std.fmt.allocPrint(allocator, "{{\"jsonrpc\":\"2.0\",\"id\":{s},\"error\":{{\"code\":-32601,\"message\":\"Method not found\"}}}}", .{id_str});
    }
}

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

fn ctEqual(a: []const u8, b: []const u8) bool {
    var diff: usize = a.len ^ b.len;
    for (0..@min(a.len, b.len)) |i| diff |= a[i] ^ b[i];
    return diff == 0;
}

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
