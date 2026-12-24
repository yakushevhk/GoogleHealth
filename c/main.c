/* Google Health MCP Server — C implementation
 * MCP JSON-RPC 2.0 over stdio (or POST /mcp with --http). 50 data types,
 * 15 core tools. Dependencies: cJSON (vendored), libcurl.
 */

#define _DEFAULT_SOURCE /* strdup under -std=c11 */

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <time.h>
#include "cJSON.h"
#include "auth.h"

/* ─── Data Type Registry (50 types) ───────────────────────────────────────── */

/* Immutable registry row for one Google Health data type.
 * Capability bits are compile-time constants because the partial C server has
 * no need for dynamic registry mutation. */
typedef struct {
    const char *id;
    const char *filter_name;
    const char *category;
    int listable, rollup, daily_rollup, writable;
    const char *time_field;
    int page_cap, rollup_range_days;
    const char *description;
} DataType;

/* Compact row constructor; filter_name is derived at runtime because C cannot
 * conveniently transform string literals at compile time. */
#define DT(id, cat, tf, list, roll, dr, writ, cap, range, desc) \
    {id, id, cat, list, roll, dr, writ, tf, cap, range, desc}

/* filter_name computed at runtime (id with '-' → '_') */
static const DataType DATA_TYPES[] = {
    DT("steps","activity","interval_start",1,1,1,0,10000,90,"Step counts over time intervals."),
    DT("active-energy-burned","activity","interval_start",1,1,1,0,10000,90,"Active (exercise) calories burned over intervals."),
    DT("distance","activity","interval_start",1,1,1,0,10000,90,"Distance travelled over intervals (millimeters)."),
    DT("active-minutes","activity","interval_start",1,1,1,0,10000,14,"Active minutes bucketed by activity level."),
    DT("active-zone-minutes","activity","interval_start",1,1,1,0,10000,90,"Minutes spent in fat-burn / cardio / peak heart-rate zones."),
    DT("activity-level","activity","interval_start",1,0,0,0,10000,90,"Discrete activity-level segments (still, walking, running, ...)."),
    DT("altitude","activity","interval_start",1,1,1,0,10000,90,"Altitude readings over intervals (meters)."),
    DT("sedentary-period","activity","interval_start",1,1,1,0,10000,90,"Continuous sedentary (inactive) periods."),
    DT("swim-lengths-data","activity","interval_start",1,1,1,0,10000,90,"Swim pool-length counts per interval."),
    DT("time-in-heart-rate-zone","activity","interval_start",1,1,1,0,10000,90,"Time spent in each heart-rate zone."),
    DT("heart-rate","cardiac","sample_physical",1,1,1,0,10000,14,"Instantaneous heart-rate samples (BPM)."),
    DT("heart-rate-notification","cardiac","interval_start",1,0,0,0,10000,90,"High or low heart-rate notification episodes."),
    DT("weight","body","sample_physical",1,1,1,1,10000,90,"Body weight samples (weightGrams; grams)."),
    DT("height","body","sample_physical",1,0,0,1,10000,90,"Body height samples (heightMillimeters; millimeters)."),
    DT("body-fat","body","sample_physical",1,1,1,1,10000,90,"Body fat percentage samples."),
    DT("blood-glucose","nutrition","sample_physical",1,1,1,0,10000,90,"Blood glucose samples (mg/dL), with measurement timing/source context."),
    DT("core-body-temperature","temperature","sample_physical",1,1,1,0,10000,90,"Core body temperature samples (temperatureCelsius)."),
    DT("skin-temperature-sensors","temperature","sample_physical",1,0,0,0,10000,90,"Multi-sensor skin temperature readings."),
    DT("heart-rate-variability","cardiac","sample_physical",1,0,0,0,10000,90,"HRV (RMSSD) samples in milliseconds."),
    DT("oxygen-saturation","oxygen","sample_physical",1,0,0,0,10000,90,"Blood oxygen saturation (SpO2) samples, percentage."),
    DT("respiratory-rate-sleep-summary","respiratory","sample_physical",1,0,0,0,10000,90,"Per-sleep-stage respiratory rate summary (breaths/min)."),
    DT("vo2-max","activity","sample_physical",1,0,0,0,10000,90,"VO2 max samples (ml/min/kg)."),
    DT("run-vo2-max","activity","sample_physical",1,1,1,0,10000,90,"Running-specific VO2 max samples (ml/min/kg)."),
    DT("running-vertical-oscillation","activity","sample_physical",1,1,1,0,10000,90,"Running vertical oscillation in millimeters."),
    DT("stride-length","activity","sample_physical",1,1,1,0,10000,90,"Stride length samples in millimeters."),
    DT("step-cadence","activity","sample_physical",1,1,1,0,10000,90,"Step cadence samples in steps per minute."),
    DT("speed","activity","sample_physical",1,1,1,0,10000,90,"Instantaneous speed samples in millimeters per second."),
    DT("daily-resting-heart-rate","cardiac","daily",1,0,0,0,10000,90,"Daily resting heart rate (BPM)."),
    DT("daily-heart-rate-variability","cardiac","daily",1,0,0,0,10000,90,"Daily HRV aggregate (RMSSD avg, ms)."),
    DT("daily-heart-rate-zones","cardiac","daily",1,0,0,0,10000,90,"Daily time-in-heart-rate-zone aggregate."),
    DT("daily-oxygen-saturation","oxygen","daily",1,0,0,0,10000,90,"Daily SpO2 aggregate (percentage avg)."),
    DT("daily-respiratory-rate","respiratory","daily",1,0,0,0,10000,90,"Daily respiratory rate aggregate (breaths/min)."),
    DT("daily-sleep-temperature-derivations","sleep","daily",1,0,0,0,10000,90,"Nightly skin/sleep temperature deviation from baseline (Celsius)."),
    DT("daily-vo2-max","activity","daily",1,0,0,0,10000,90,"Daily VO2 max aggregate (ml/min/kg)."),
    DT("mindfulness-session","mindfulness","interval_civil_start",1,1,1,0,10000,90,"Mindfulness sessions such as meditation or guided breathing."),
    DT("sleep","sleep","interval_end",1,0,0,1,25,90,"Sleep sessions with stages and summary."),
    DT("exercise","activity","interval_civil_start",1,0,0,1,25,90,"Exercise sessions with type, duration, and metrics."),
    DT("hydration-log","nutrition","interval_civil_start",1,1,1,1,10000,90,"Hydration events with amount consumed and time interval."),
    DT("nutrition-log","nutrition","interval_civil_start",1,1,1,1,10000,90,"Meal logs with meal type, foods, serving, energy, and nutrients."),
    DT("irregular-rhythm-notification","clinical","interval_civil_start",1,0,0,0,10000,90,"Irregular rhythm (AFib) notification events."),
    DT("electrocardiogram","clinical","interval_start",1,0,0,0,10000,90,"ECG recordings with classification and signal."),
    DT("menstrual-period","reproductive","interval_start",0,0,0,1,10000,90,"Manually logged menstrual period intervals."),
    DT("moods","mindfulness","sample_physical",0,0,0,1,10000,90,"Logged mood and valence samples."),
    DT("ovulation-test","reproductive","sample_physical",0,0,0,1,10000,90,"Ovulation test results."),
    DT("symptoms","symptoms","sample_physical",0,0,0,1,10000,90,"User-logged physical symptom samples."),
    DT("food","nutrition","none",1,0,0,0,10000,90,"Reference catalog of foods."),
    DT("food-measurement-unit","nutrition","none",1,0,0,0,10000,90,"Reference catalog of food measurement units."),
    DT("floors","activity","interval_start",0,1,1,0,10000,90,"Floors climbed aggregates."),
    DT("total-calories","activity","interval_start",0,1,1,0,10000,14,"Total (resting + active) calories burned aggregates."),
    DT("calories-in-heart-rate-zone","activity","interval_start",0,1,1,0,10000,14,"Calories burned per heart-rate zone aggregates."),
};
#define NUM_TYPES 50

/* ─── Tool definitions ─────────────────────────────────────────────────────── */

typedef struct {
    const char *name;
    const char *description;
    const char *title;
    const char *annotations_json;
    const char *input_schema_json;
} ToolDef;

/* Exact wire metadata for the implemented subset is generated from spec/ so
 * tools/list does not drift from the Rust reference while the C implementation
 * remains intentionally partial. */
#include "tool_metadata.inc"

/* Static resources/prompts metadata uses the same generated-spec approach. */
#include "protocol_metadata.inc"

#define NUM_TOOLS 15

/* ─── Helpers ──────────────────────────────────────────────────────────────── */

/* Convert kebab-case API IDs to the snake_case names used inside filters. */
static void filter_name(const char *id, char *out, size_t out_size) {
    size_t i;
    for (i = 0; id[i] && i < out_size - 1; i++) {
        out[i] = (id[i] == '-') ? '_' : id[i];
    }
    out[i] = '\0';
}

/* Permit only characters that are safe as one URL path segment. */
static int valid_segment(const char *s) {
    if (!s || !*s) return 0;
    for (const unsigned char *p = (const unsigned char *)s; *p; p++) {
        int ok = (*p >= 'A' && *p <= 'Z') || (*p >= 'a' && *p <= 'z') ||
                 (*p >= '0' && *p <= '9') || *p == '-' || *p == '_';
        if (!ok) return 0;
    }
    return 1;
}

/* Accept either one safe path segment or a complete users/.../dataPoints/...
 * resource name. This mirrors the full implementations and prevents slash,
 * encoded-slash, and dot-segment path traversal before URL interpolation. */
static int valid_point_id(const char *id) {
    if (!id || !*id) return 0;
    if (strncmp(id, "users/", 6) != 0) return valid_segment(id);

    char *copy = strdup(id);
    if (!copy) return 0;
    int slashes = 0;
    for (const char *scan = id; *scan; scan++) if (*scan == '/') slashes++;
    int ok = 0;
    char *save = NULL;
    char *parts[6];
    int count = 0;
    for (char *part = strtok_r(copy, "/", &save); part && count < 6; part = strtok_r(NULL, "/", &save)) {
        parts[count++] = part;
    }
    if (slashes == 5 && count == 6 && strcmp(parts[0], "users") == 0 &&
        (strcmp(parts[1], "me") == 0 || strspn(parts[1], "0123456789") == strlen(parts[1])) &&
        strcmp(parts[2], "dataTypes") == 0 && valid_segment(parts[3]) &&
        strcmp(parts[4], "dataPoints") == 0 && valid_segment(parts[5]) &&
        strchr(id + 6, '/') != NULL) {
        ok = 1;
    }
    free(copy);
    return ok;
}

/* Validate the RFC3339 shape and real calendar/time ranges accepted by write tools. */
static int valid_rfc3339(const char *s) {
    if (!s || strlen(s) < 20) return 0;
    int y, mo, d, h, mi, sec;
    if (sscanf(s, "%4d-%2d-%2dT%2d:%2d:%2d", &y, &mo, &d, &h, &mi, &sec) != 6) return 0;
    if (s[4] != '-' || s[7] != '-' || s[10] != 'T' || s[13] != ':' || s[16] != ':') return 0;
    if (mo < 1 || mo > 12 || h > 23 || mi > 59 || sec > 59) return 0;
    static const int mdays[] = {31,28,31,30,31,30,31,31,30,31,30,31};
    int leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
    int maxday = mdays[mo - 1] + (mo == 2 && leap);
    if (d < 1 || d > maxday) return 0;

    const char *z = s + 19;
    if (*z == '.') {
        z++;
        if (!(*z >= '0' && *z <= '9')) return 0;
        while (*z >= '0' && *z <= '9') z++;
    }
    if (*z == 'Z') return z[1] == '\0';
    if ((*z != '+' && *z != '-') || strlen(z) != 6) return 0;
    int zh = (z[1] - '0') * 10 + (z[2] - '0');
    int zm = (z[4] - '0') * 10 + (z[5] - '0');
    return z[3] == ':' && z[1] >= '0' && z[1] <= '2' && z[2] >= '0' && z[2] <= '9' &&
           zh <= 23 && z[4] >= '0' && z[4] <= '5' && z[5] >= '0' && z[5] <= '9' && zm <= 59;
}

/* Validate Google's duration-style UTC offset, for example 0s or -10800s. */
static int valid_utc_offset(const char *s) {
    if (!s || !*s) return 0;
    if (*s == '+' || *s == '-') s++;
    if (!(*s >= '0' && *s <= '9')) return 0;
    while (*s >= '0' && *s <= '9') s++;
    if (*s == '.') {
        s++;
        int digits = 0;
        while (*s >= '0' && *s <= '9') { s++; digits++; }
        if (digits < 1 || digits > 9) return 0;
    }
    return s[0] == 's' && s[1] == '\0';
}

/* Remove repetitive provenance and empty nested objects from one API point. */
static void simplify_point(cJSON *obj) {
    if (!cJSON_IsObject(obj)) return;
    cJSON_DeleteItemFromObject(obj, "dataSource");
    cJSON_DeleteItemFromObject(obj, "createTime");
    cJSON_DeleteItemFromObject(obj, "updateTime");
    cJSON *child = obj->child;
    while (child) {
        cJSON *next = child->next;
        if (cJSON_IsObject(child) && !child->child) cJSON_DeleteItemFromObject(obj, child->string);
        child = next;
    }
}

/* Apply reference-compatible simplification to list, rollup, or single-point JSON. */
static void simplify_response(cJSON *root) {
    const char *keys[] = {"dataPoints", "rollupDataPoints"};
    for (size_t i = 0; i < sizeof(keys) / sizeof(keys[0]); i++) {
        cJSON *arr = cJSON_GetObjectItem(root, keys[i]);
        if (cJSON_IsArray(arr)) {
            cJSON *point;
            cJSON_ArrayForEach(point, arr) simplify_point(point);
            return;
        }
    }
    simplify_point(root);
}

static void url_encode(const char *src, char *dst, size_t dst_size);

/* Find canonical registry metadata for a kebab-case type ID. */
static const DataType *find_data_type(const char *id) {
    for (int i = 0; i < NUM_TYPES; i++) {
        if (strcmp(DATA_TYPES[i].id, id) == 0) return &DATA_TYPES[i];
    }
    return NULL;
}

/* Build the type-specific AIP-160 filter. The correct field is deliberately
 * derived from registry metadata because interval, civil, daily, physical, sleep,
 * and ECG records use different clocks upstream. */
static char *build_type_filter(const DataType *type, const char *since, const char *until) {
    char snake[128];
    filter_name(type->id, snake, sizeof(snake));
    const char *field = "interval.start_time";
    int civil = 0;
    int omit_upper = 0;
    if (strcmp(type->time_field, "interval_end") == 0) field = "interval.end_time";
    else if (strcmp(type->time_field, "interval_civil_start") == 0) { field = "interval.civil_start_time"; civil = 1; }
    else if (strcmp(type->time_field, "daily") == 0) { field = "date"; civil = 1; }
    else if (strcmp(type->time_field, "sample_physical") == 0) field = "sample_time.physical_time";
    else if (strcmp(type->id, "electrocardiogram") == 0) omit_upper = 1;

    char lo[64], hi[64];
    snprintf(lo, sizeof(lo), "%s", since ? since : "");
    if (until) snprintf(hi, sizeof(hi), "%s", until); else hi[0] = '\0';
    if (civil) { lo[10] = '\0'; hi[10] = '\0'; }

    size_t need = strlen(snake) * 2 + strlen(field) * 2 + strlen(lo) + strlen(hi) + 64;
    char *out = malloc(need);
    if (!out) return NULL;
    snprintf(out, need, "%s.%s >= \"%s\"", snake, field, lo);
    if (until && !omit_upper) {
        size_t used = strlen(out);
        snprintf(out + used, need - used, " AND %s.%s < \"%s\"", snake, field, hi);
    }
    return out;
}

/* Append one URL-encoded query parameter, growing the URL buffer as needed. */
static int append_query_param(char **url, size_t *cap, size_t *used, const char *key, const char *value) {
    size_t encoded_len = strlen(value) * 3 + 1;
    char *encoded = malloc(encoded_len);
    if (!encoded) return 0;
    url_encode(value, encoded, encoded_len);
    size_t add = strlen(key) + 1 + strlen(encoded) + 1;
    if (*used + add + 1 > *cap) {
        size_t next = (*cap) * 2 + add + 64;
        char *grown = realloc(*url, next);
        if (!grown) { free(encoded); return 0; }
        *url = grown;
        *cap = next;
    }
    (*used) += snprintf(*url + *used, *cap - *used, "%s%s=%s", strchr(*url, '?') ? "&" : "?", key, encoded);
    free(encoded);
    return 1;
}

/* Parse a textual handler response, optionally simplify it, and print it again. */
static char *shape_api_response(char *response, int raw) {
    cJSON *root = cJSON_Parse(response);
    free(response);
    if (!root) return strdup("{\"error\":\"API returned invalid JSON\"}");
    if (cJSON_GetObjectItem(root, "nextPageToken")) {
        cJSON_AddStringToObject(root, "_hint", "More data available. Pass nextPageToken to fetch the next page.");
    }
    if (!raw) simplify_response(root);
    char *out = cJSON_PrintUnformatted(root);
    cJSON_Delete(root);
    return out;
}

static void url_encode(const char *src, char *dst, size_t dst_size) {
    size_t j = 0;
    for (size_t i = 0; src[i]; i++) {
        char c = src[i];
        int unreserved = (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') ||
            c == '-' || c == '_' || c == '.' || c == '~';
        size_t needed = unreserved ? 2 : 4;
        if (j + needed > dst_size) break;
        if (unreserved) {
            dst[j++] = c;
        } else {
            snprintf(dst + j, 4, "%%%02X", (unsigned char)c);
            j += 3;
        }
    }
    dst[j] = '\0';
}

/* ─── Tool handlers ────────────────────────────────────────────────────────── */

/* Implement list_data_types directly from the compile-time registry. */
static char *handle_list_data_types(cJSON *args) {
    (void)args;
    cJSON *root = cJSON_CreateObject();
    cJSON_AddNumberToObject(root, "count", NUM_TYPES);
    cJSON_AddNumberToObject(root, "total", NUM_TYPES);

    cJSON *arr = cJSON_AddArrayToObject(root, "data_types");
    for (int i = 0; i < NUM_TYPES; i++) {
        cJSON *t = cJSON_CreateObject();
        char fn[128];
        filter_name(DATA_TYPES[i].id, fn, sizeof(fn));
        cJSON_AddStringToObject(t, "id", DATA_TYPES[i].id);
        cJSON_AddStringToObject(t, "filter_name", fn);
        cJSON_AddStringToObject(t, "category", DATA_TYPES[i].category);
        cJSON_AddBoolToObject(t, "listable", DATA_TYPES[i].listable);
        cJSON_AddBoolToObject(t, "rollup", DATA_TYPES[i].rollup);
        cJSON_AddBoolToObject(t, "daily_rollup", DATA_TYPES[i].daily_rollup);
        cJSON_AddBoolToObject(t, "writable", DATA_TYPES[i].writable);
        cJSON_AddStringToObject(t, "time_field", DATA_TYPES[i].time_field);
        cJSON_AddNumberToObject(t, "page_cap", DATA_TYPES[i].page_cap);
        cJSON_AddNumberToObject(t, "rollup_range_days", DATA_TYPES[i].rollup_range_days);
        cJSON_AddStringToObject(t, "description", DATA_TYPES[i].description);
        cJSON_AddItemToArray(arr, t);
    }

    char *out = cJSON_PrintUnformatted(root);
    cJSON_Delete(root);
    return out;
}

/* Implement describe_data_type, including the upstream filter-field mapping. */
static char *handle_describe_data_type(cJSON *args) {
    const char *dt_id = cJSON_GetStringValue(cJSON_GetObjectItem(args, "data_type"));
    if (!dt_id) return strdup("{\"error\":\"Missing data_type\"}");

    for (int i = 0; i < NUM_TYPES; i++) {
        if (strcmp(DATA_TYPES[i].id, dt_id) == 0) {
            cJSON *t = cJSON_CreateObject();
            char fn[128];
            filter_name(DATA_TYPES[i].id, fn, sizeof(fn));
            cJSON_AddStringToObject(t, "id", DATA_TYPES[i].id);
            cJSON_AddStringToObject(t, "filter_name", fn);
            cJSON_AddStringToObject(t, "category", DATA_TYPES[i].category);
            cJSON_AddBoolToObject(t, "listable", DATA_TYPES[i].listable);
            cJSON_AddBoolToObject(t, "rollup", DATA_TYPES[i].rollup);
            cJSON_AddBoolToObject(t, "daily_rollup", DATA_TYPES[i].daily_rollup);
            cJSON_AddBoolToObject(t, "writable", DATA_TYPES[i].writable);
            cJSON_AddStringToObject(t, "time_field", DATA_TYPES[i].time_field);
            cJSON_AddNumberToObject(t, "page_cap", DATA_TYPES[i].page_cap);
            cJSON_AddNumberToObject(t, "rollup_range_days", DATA_TYPES[i].rollup_range_days);
            cJSON_AddStringToObject(t, "description", DATA_TYPES[i].description);

            /* Add filter_field */
            const char *suffix = NULL;
            if (strcmp(DATA_TYPES[i].time_field, "interval_start") == 0) suffix = "interval.start_time";
            else if (strcmp(DATA_TYPES[i].time_field, "interval_civil_start") == 0) suffix = "interval.civil_start_time";
            else if (strcmp(DATA_TYPES[i].time_field, "interval_end") == 0) suffix = "interval.end_time";
            else if (strcmp(DATA_TYPES[i].time_field, "sample_physical") == 0) suffix = "sample_time.physical_time";
            else if (strcmp(DATA_TYPES[i].time_field, "daily") == 0) suffix = "date";

            if (suffix) {
                char ff[256];
                snprintf(ff, sizeof(ff), "%s.%s", fn, suffix);
                cJSON_AddStringToObject(t, "filter_field", ff);
            }

            char *out = cJSON_PrintUnformatted(t);
            cJSON_Delete(t);
            return out;
        }
    }
    return strdup("{\"error\":\"Unknown data type. Use list_data_types.\"}");
}

/* Beta-only catalog rows must be addressed through the v4beta endpoint. */
static int is_beta_type(const char *dt) {
    static const char *const beta[] = {
        "heart-rate-notification", "mindfulness-session", "running-vertical-oscillation",
        "skin-temperature-sensors", "speed", "step-cadence", "stride-length",
    };
    for (size_t i = 0; i < sizeof(beta) / sizeof(beta[0]); i++) {
        if (strcmp(dt, beta[i]) == 0) return 1;
    }
    return 0;
}

static const char *base_for_type(const char *dt) {
    static char base[1200];
    snprintf(base, sizeof(base), "%s/%s/users/me", google_health_api_root(), is_beta_type(dt) ? "v4beta" : "v4");
    return base;
}

static const char *root_for_type(const char *dt) {
    static char root[1100];
    snprintf(root, sizeof(root), "%s/%s", google_health_api_root(), is_beta_type(dt) ? "v4beta" : "v4");
    return root;
}

/* Join a validated relative API path to a users/me base and execute a GET. */
static char *handle_api_get_base(AuthState *auth, const char *base, const char *path) {
    size_t len = strlen(base) + 1 + strlen(path) + 1;
    char *url = malloc(len);
    if (!url) return strdup("{\"error\":\"out of memory\"}");
    snprintf(url, len, "%s/%s", base, path);
    char *resp = auth_api_get(auth, url);
    free(url);
    if (!resp) return strdup("{\"error\":\"API request failed\"}");
    return resp;
}

static char *handle_api_get(AuthState *auth, const char *path) {
    return handle_api_get_base(auth, BASE_URL, path);
}

/* Implement list_data_points with safe path construction, manual or generated
 * type-specific filters, pagination parameters, and reference-style shaping. */
static char *handle_list_data_points(AuthState *auth, cJSON *args) {
    const char *dt = cJSON_GetStringValue(cJSON_GetObjectItem(args, "data_type"));
    if (!dt) return strdup("{\"error\":\"Missing data_type\"}");
    if (!valid_segment(dt)) return strdup("{\"error\":\"data_type must consist of letters, digits, '-', or '_'\"}");

    const char *filter = cJSON_GetStringValue(cJSON_GetObjectItem(args, "filter"));
    const char *start_time = cJSON_GetStringValue(cJSON_GetObjectItem(args, "start_time"));
    const char *end_time = cJSON_GetStringValue(cJSON_GetObjectItem(args, "end_time"));
    char *generated_filter = NULL;
    if ((!filter || !filter[0]) && start_time && start_time[0]) {
        const DataType *type = find_data_type(dt);
        if (type) generated_filter = build_type_filter(type, start_time, end_time);
        filter = generated_filter;
    }

    const char *type_base = base_for_type(dt);
    size_t cap = strlen(type_base) + strlen("/dataTypes//dataPoints") + strlen(dt) + 64;
    char *url = malloc(cap);
    if (!url) {
        free(generated_filter);
        return strdup("{\"error\":\"out of memory\"}");
    }
    size_t used = (size_t)snprintf(url, cap, "%s/dataTypes/%s/dataPoints", type_base, dt);
    int ok = 1;
    if (filter && filter[0]) ok = append_query_param(&url, &cap, &used, "filter", filter);

    cJSON *page_size = cJSON_GetObjectItem(args, "page_size");
    if (ok && cJSON_IsNumber(page_size)) {
        char ps[32];
        snprintf(ps, sizeof(ps), "%d", page_size->valueint);
        ok = append_query_param(&url, &cap, &used, "pageSize", ps);
    }
    const char *page_token = cJSON_GetStringValue(cJSON_GetObjectItem(args, "page_token"));
    if (ok && page_token && page_token[0]) ok = append_query_param(&url, &cap, &used, "pageToken", page_token);
    free(generated_filter);
    if (!ok) {
        free(url);
        return strdup("{\"error\":\"out of memory\"}");
    }

    char *resp = auth_api_get(auth, url);
    free(url);
    if (!resp) return strdup("{\"error\":\"API request failed\"}");
    cJSON *raw_item = cJSON_GetObjectItem(args, "raw");
    int raw = cJSON_IsTrue(raw_item);
    return shape_api_response(resp, raw);
}

/* Mutations require process-level opt-in plus per-call confirmation; dry-run remains safe. */
static char *write_gate_error(cJSON *args) {
    cJSON *dry_item = cJSON_GetObjectItem(args, "dry_run");
    if (cJSON_IsTrue(dry_item)) return NULL;
    const char *enabled = getenv("GOOGLE_HEALTH_ENABLE_WRITES");
    int writes_enabled = enabled && (!strcmp(enabled, "1") || !strcasecmp(enabled, "true") || !strcasecmp(enabled, "yes") || !strcasecmp(enabled, "on"));
    if (!writes_enabled) {
        return strdup("{\"error\":\"write operations are disabled by default; set GOOGLE_HEALTH_ENABLE_WRITES=true to enable them, or use dry_run=true to preview the request\"}");
    }
    cJSON *confirm = cJSON_GetObjectItem(args, "confirm_write");
    if (!cJSON_IsTrue(confirm)) {
        return strdup("{\"error\":\"write operations require explicit confirmation; call again with confirm_write=true, or use dry_run=true to preview the request\"}");
    }
    return NULL;
}

/* Validate and implement add_weight_sample, including the timestamp,
 * utc_offset, and dry_run behavior advertised by the canonical schema. */
static char *handle_add_weight_sample(AuthState *auth, cJSON *args) {
    char *gate_error = write_gate_error(args);
    if (gate_error) return gate_error;
    cJSON *kg_item = cJSON_GetObjectItem(args, "weight_kg");
    if (!kg_item || !cJSON_IsNumber(kg_item)) return strdup("{\"error\":\"Missing weight_kg\"}");
    double kg = kg_item->valuedouble;
    if (kg <= 0 || kg > 500) return strdup("{\"error\":\"weight_kg must be between 0 and 500 kg\"}");

    char generated_ts[64];
    const char *timestamp = cJSON_GetStringValue(cJSON_GetObjectItem(args, "timestamp"));
    if (timestamp && timestamp[0]) {
        if (!valid_rfc3339(timestamp)) return strdup("{\"error\":\"Invalid timestamp RFC3339\"}");
    } else {
        time_t now = time(NULL);
        struct tm *tm_utc = gmtime(&now);
        strftime(generated_ts, sizeof(generated_ts), "%Y-%m-%dT%H:%M:%SZ", tm_utc);
        timestamp = generated_ts;
    }

    const char *offset = cJSON_GetStringValue(cJSON_GetObjectItem(args, "utc_offset"));
    if (!offset || !offset[0]) offset = "0s";
    if (!valid_utc_offset(offset)) {
        return strdup("{\"error\":\"utc_offset must be a duration string like \\\"0s\\\", \\\"3600s\\\", or \\\"-10800s\\\"\"}");
    }

    int grams = (int)(kg * 1000 + 0.5);
    cJSON *body = cJSON_CreateObject();
    cJSON *weight = cJSON_AddObjectToObject(body, "weight");
    cJSON *sample_time = cJSON_AddObjectToObject(weight, "sampleTime");
    cJSON_AddStringToObject(sample_time, "physicalTime", timestamp);
    cJSON_AddStringToObject(sample_time, "utcOffset", offset);
    cJSON_AddNumberToObject(weight, "weightGrams", grams);

    char url[256];
    snprintf(url, sizeof(url), "%s/dataTypes/weight/dataPoints", BASE_URL);
    cJSON *dry_item = cJSON_GetObjectItem(args, "dry_run");
    if (cJSON_IsTrue(dry_item)) {
        cJSON *root = cJSON_CreateObject();
        cJSON_AddBoolToObject(root, "dry_run", 1);
        cJSON_AddStringToObject(root, "method", "POST");
        cJSON_AddStringToObject(root, "url", url);
        cJSON_AddItemToObject(root, "body", body); /* ownership transferred */
        char *out = cJSON_PrintUnformatted(root);
        cJSON_Delete(root);
        return out;
    }

    char *body_text = cJSON_PrintUnformatted(body);
    cJSON_Delete(body);
    if (!body_text) return strdup("{\"error\":\"out of memory\"}");
    char *resp = auth_api_post(auth, url, body_text);
    free(body_text);
    if (!resp) return strdup("{\"error\":\"API request failed\"}");
    return resp;
}

/* ─── Daily summary fan-out ──────────────────────────────────────────────────
 * The partial C implementation uses sequential requests rather than Rust's
 * concurrent fan-out. That is slower but preserves the same response contract:
 * available metrics are present, absent metrics are omitted, and per-metric
 * upstream failures accumulate in `_errors` instead of failing the whole day. */

typedef struct { const char *type, *field, *key; } SummaryMetricSpec;
typedef struct { const char *type, *filter_field, *data_field, *key; } SummaryListSpec;

static const SummaryMetricSpec SUMMARY_ROLLUP_SPECS[] = {
    {"steps","steps","steps"},
    {"heart-rate","heartRate","heart_rate"},
    {"active-energy-burned","activeEnergyBurned","active_calories"},
    {"total-calories","totalCalories","total_calories"},
    {"distance","distance","distance"},
    {"active-minutes","activeMinutes","active_minutes"},
    {"active-zone-minutes","activeZoneMinutes","active_zone_minutes"},
    {"floors","floors","floors"},
    {"time-in-heart-rate-zone","timeInHeartRateZone","time_in_heart_rate_zone"},
    {"calories-in-heart-rate-zone","caloriesInHeartRateZone","calories_in_heart_rate_zone"},
    {"altitude","altitude","altitude"},
    {"swim-lengths-data","swimLengthsData","swim_lengths"},
    {"weight","weight","weight_rollup"},
    {"body-fat","bodyFat","body_fat"},
    {"blood-glucose","bloodGlucose","blood_glucose"},
    {"core-body-temperature","coreBodyTemperature","core_body_temperature"},
    {"run-vo2-max","runVo2Max","run_vo2_max"},
    {"sedentary-period","sedentaryPeriod","sedentary_period"},
    {"nutrition-log","nutritionLog","nutrition_log"},
    {"hydration-log","hydrationLog","hydration_log"},
};

static const SummaryListSpec SUMMARY_DAILY_SPECS[] = {
    {"daily-resting-heart-rate","daily_resting_heart_rate","dailyRestingHeartRate","resting_heart_rate"},
    {"daily-heart-rate-variability","daily_heart_rate_variability","dailyHeartRateVariability","heart_rate_variability"},
    {"daily-oxygen-saturation","daily_oxygen_saturation","dailyOxygenSaturation","oxygen_saturation"},
    {"daily-respiratory-rate","daily_respiratory_rate","dailyRespiratoryRate","respiratory_rate"},
    {"daily-sleep-temperature-derivations","daily_sleep_temperature_derivations","dailySleepTemperatureDerivations","sleep_temperature"},
    {"daily-vo2-max","daily_vo2_max","dailyVo2Max","daily_vo2_max"},
    {"daily-heart-rate-zones","daily_heart_rate_zones","dailyHeartRateZones","daily_heart_rate_zones"},
};

static const SummaryListSpec SUMMARY_SAMPLE_SPECS[] = {
    {"vo2-max","vo2_max","vo2Max","vo2_max"},
    {"heart-rate-variability","heart_rate_variability","heartRateVariability","hrv_sample"},
    {"oxygen-saturation","oxygen_saturation","oxygenSaturation","spo2_sample"},
    {"respiratory-rate-sleep-summary","respiratory_rate_sleep_summary","respiratoryRateSleepSummary","respiratory_rate_sleep"},
};

/* Validate strict YYYY-MM-DD as a real calendar date. */
static int valid_date_only(const char *date) {
    if (!date || strlen(date) != 10 || date[4] != '-' || date[7] != '-') return 0;
    for (int i = 0; i < 10; i++) {
        if (i == 4 || i == 7) continue;
        if (date[i] < '0' || date[i] > '9') return 0;
    }
    int y = (date[0]-'0')*1000 + (date[1]-'0')*100 + (date[2]-'0')*10 + date[3]-'0';
    int m = (date[5]-'0')*10 + date[6]-'0';
    int d = (date[8]-'0')*10 + date[9]-'0';
    static const int mdays[] = {31,28,31,30,31,30,31,31,30,31,30,31};
    int leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
    return m >= 1 && m <= 12 && d >= 1 && d <= mdays[m-1] + (m == 2 && leap);
}

/* Shift a validated date-only string by whole days using UTC calendar arithmetic. */
static void shift_date(const char *date, int days, char out[11]) {
    struct tm tmv;
    memset(&tmv, 0, sizeof(tmv));
    tmv.tm_year = (date[0]-'0')*1000 + (date[1]-'0')*100 + (date[2]-'0')*10 + date[3]-'0' - 1900;
    tmv.tm_mon = (date[5]-'0')*10 + date[6]-'0' - 1;
    tmv.tm_mday = (date[8]-'0')*10 + date[9]-'0';
    tmv.tm_hour = 12; /* avoid any theoretical DST edge even though timegm is UTC */
    time_t t = timegm(&tmv) + (time_t)days * 86400;
    struct tm shifted;
    gmtime_r(&t, &shifted);
    strftime(out, 11, "%Y-%m-%d", &shifted);
}

/* Append one per-metric failure while keeping the error strings bounded. */
static void summary_add_error(cJSON *errors, const char *type) {
    char msg[160];
    snprintf(msg, sizeof(msg), "%s: API request failed", type);
    cJSON_AddItemToArray(errors, cJSON_CreateString(msg));
}

/* Duplicate a cJSON value into the summary, or encode an explicit JSON null. */
static void summary_add_value_or_null(cJSON *object, const char *key, cJSON *value) {
    if (value) cJSON_AddItemToObject(object, key, cJSON_Duplicate(value, 1));
    else cJSON_AddNullToObject(object, key);
}

/* Extract a field from the first point in a list response. */
static cJSON *summary_first_point_field(cJSON *response, const char *field) {
    cJSON *points = cJSON_GetObjectItem(response, "dataPoints");
    if (!cJSON_IsArray(points) || cJSON_GetArraySize(points) == 0) return NULL;
    return cJSON_GetObjectItem(cJSON_GetArrayItem(points, 0), field);
}

/* Parse an upstream JSON response; malformed/failed calls become per-metric errors. */
static cJSON *summary_decode(char *response, const char *type, cJSON *errors) {
    if (!response) {
        summary_add_error(errors, type);
        return NULL;
    }
    cJSON *decoded = cJSON_Parse(response);
    free(response);
    if (!decoded) {
        summary_add_error(errors, type);
        return NULL;
    }
    return decoded;
}

/* Add the Google date object used in daily rollup range boundaries. */
static void summary_add_date_obj(cJSON *object, const char *key, const char *date) {
    cJSON *outer = cJSON_AddObjectToObject(object, key);
    cJSON *inner = cJSON_AddObjectToObject(outer, "date");
    int y = (date[0]-'0')*1000 + (date[1]-'0')*100 + (date[2]-'0')*10 + date[3]-'0';
    int m = (date[5]-'0')*10 + date[6]-'0';
    int d = (date[8]-'0')*10 + date[9]-'0';
    cJSON_AddNumberToObject(inner, "year", y);
    cJSON_AddNumberToObject(inner, "month", m);
    cJSON_AddNumberToObject(inner, "day", d);
}

/* Build the canonical daily summary object and serialize it as malloc-owned text. */
static char *build_daily_summary(AuthState *auth, const char *date) {
    char next[11];
    shift_date(date, 1, next);
    cJSON *summary = cJSON_CreateObject();
    cJSON_AddStringToObject(summary, "date", date);
    cJSON *errors = cJSON_CreateArray();

    cJSON *body = cJSON_CreateObject();
    cJSON *range = cJSON_AddObjectToObject(body, "range");
    summary_add_date_obj(range, "start", date);
    summary_add_date_obj(range, "end", next);
    cJSON_AddNumberToObject(body, "windowSizeDays", 1);
    char *body_text = cJSON_PrintUnformatted(body);
    cJSON_Delete(body);

    for (size_t i = 0; i < sizeof(SUMMARY_ROLLUP_SPECS)/sizeof(SUMMARY_ROLLUP_SPECS[0]); i++) {
        const SummaryMetricSpec *spec = &SUMMARY_ROLLUP_SPECS[i];
        char url[256];
        snprintf(url, sizeof(url), "%s/dataTypes/%s/dataPoints:dailyRollUp", BASE_URL, spec->type);
        cJSON *decoded = summary_decode(auth_api_post_idempotent(auth, url, body_text), spec->type, errors);
        if (decoded) {
            cJSON *points = cJSON_GetObjectItem(decoded, "rollupDataPoints");
            cJSON *first = cJSON_IsArray(points) ? cJSON_GetArrayItem(points, 0) : NULL;
            cJSON *value = first ? cJSON_GetObjectItem(first, spec->field) : NULL;
            if (value) cJSON_AddItemToObject(summary, spec->key, cJSON_Duplicate(value, 1));
            cJSON_Delete(decoded);
        }
    }
    free(body_text);

    for (int pass = 0; pass < 2; pass++) {
        const SummaryListSpec *specs = pass == 0 ? SUMMARY_DAILY_SPECS : SUMMARY_SAMPLE_SPECS;
        size_t count = pass == 0
            ? sizeof(SUMMARY_DAILY_SPECS)/sizeof(SUMMARY_DAILY_SPECS[0])
            : sizeof(SUMMARY_SAMPLE_SPECS)/sizeof(SUMMARY_SAMPLE_SPECS[0]);
        const char *clock = pass == 0 ? "date" : "sample_time.civil_time";
        for (size_t i = 0; i < count; i++) {
            const SummaryListSpec *spec = &specs[i];
            char filter[512];
            snprintf(filter, sizeof(filter), "%s.%s >= \"%s\" AND %s.%s < \"%s\"",
                     spec->filter_field, clock, date, spec->filter_field, clock, next);
            char encoded[1536];
            url_encode(filter, encoded, sizeof(encoded));
            char url[2048];
            snprintf(url, sizeof(url), "%s/dataTypes/%s/dataPoints?filter=%s&pageSize=1", BASE_URL, spec->type, encoded);
            cJSON *decoded = summary_decode(auth_api_get(auth, url), spec->type, errors);
            if (decoded) {
                cJSON *value = summary_first_point_field(decoded, spec->data_field);
                if (value) cJSON_AddItemToObject(summary, spec->key, cJSON_Duplicate(value, 1));
                cJSON_Delete(decoded);
            }
        }
    }

    char filter[512], encoded[1536], url[2048];
    snprintf(filter, sizeof(filter), "sleep.interval.civil_end_time >= \"%s\" AND sleep.interval.civil_end_time < \"%s\"", date, next);
    url_encode(filter, encoded, sizeof(encoded));
    snprintf(url, sizeof(url), "%s/dataTypes/sleep/dataPoints?filter=%s&pageSize=5", BASE_URL, encoded);
    cJSON *decoded = summary_decode(auth_api_get(auth, url), "sleep", errors);
    if (decoded) {
        cJSON *sleeps = cJSON_CreateArray();
        cJSON *points = cJSON_GetObjectItem(decoded, "dataPoints");
        cJSON *point = NULL;
        cJSON_ArrayForEach(point, points) {
            cJSON *sleep = cJSON_GetObjectItem(point, "sleep");
            if (!cJSON_IsObject(sleep)) continue;
            cJSON *item = cJSON_CreateObject();
            cJSON *interval = cJSON_GetObjectItem(sleep, "interval");
            summary_add_value_or_null(item, "start", cJSON_GetObjectItem(interval, "startTime"));
            summary_add_value_or_null(item, "end", cJSON_GetObjectItem(interval, "endTime"));
            summary_add_value_or_null(item, "startUtcOffset", cJSON_GetObjectItem(interval, "startUtcOffset"));
            summary_add_value_or_null(item, "endUtcOffset", cJSON_GetObjectItem(interval, "endUtcOffset"));
            summary_add_value_or_null(item, "type", cJSON_GetObjectItem(sleep, "type"));
            summary_add_value_or_null(item, "stages", cJSON_GetObjectItem(sleep, "stages"));
            summary_add_value_or_null(item, "summary", cJSON_GetObjectItem(sleep, "summary"));
            summary_add_value_or_null(item, "metadata", cJSON_GetObjectItem(sleep, "metadata"));
            cJSON_AddItemToArray(sleeps, item);
        }
        if (cJSON_GetArraySize(sleeps) > 0) cJSON_AddItemToObject(summary, "sleep", sleeps);
        else cJSON_Delete(sleeps);
        cJSON_Delete(decoded);
    }

    snprintf(filter, sizeof(filter), "exercise.interval.civil_start_time >= \"%s\" AND exercise.interval.civil_start_time < \"%s\"", date, next);
    url_encode(filter, encoded, sizeof(encoded));
    snprintf(url, sizeof(url), "%s/dataTypes/exercise/dataPoints?filter=%s&pageSize=25", BASE_URL, encoded);
    decoded = summary_decode(auth_api_get(auth, url), "exercise", errors);
    if (decoded) {
        cJSON *exercises = cJSON_CreateArray();
        cJSON *points = cJSON_GetObjectItem(decoded, "dataPoints");
        cJSON *point = NULL;
        cJSON_ArrayForEach(point, points) {
            cJSON *exercise = cJSON_GetObjectItem(point, "exercise");
            if (!cJSON_IsObject(exercise)) continue;
            cJSON *item = cJSON_CreateObject();
            cJSON *interval = cJSON_GetObjectItem(exercise, "interval");
            summary_add_value_or_null(item, "type", cJSON_GetObjectItem(exercise, "exerciseType"));
            summary_add_value_or_null(item, "name", cJSON_GetObjectItem(exercise, "displayName"));
            summary_add_value_or_null(item, "start", cJSON_GetObjectItem(interval, "startTime"));
            summary_add_value_or_null(item, "end", cJSON_GetObjectItem(interval, "endTime"));
            summary_add_value_or_null(item, "startUtcOffset", cJSON_GetObjectItem(interval, "startUtcOffset"));
            summary_add_value_or_null(item, "endUtcOffset", cJSON_GetObjectItem(interval, "endUtcOffset"));
            summary_add_value_or_null(item, "duration", cJSON_GetObjectItem(exercise, "activeDuration"));
            summary_add_value_or_null(item, "metrics", cJSON_GetObjectItem(exercise, "metricsSummary"));
            summary_add_value_or_null(item, "metadata", cJSON_GetObjectItem(exercise, "exerciseMetadata"));
            cJSON_AddItemToArray(exercises, item);
        }
        if (cJSON_GetArraySize(exercises) > 0) cJSON_AddItemToObject(summary, "exercise", exercises);
        else cJSON_Delete(exercises);
        cJSON_Delete(decoded);
    }

    snprintf(filter, sizeof(filter), "activity_level.interval.start_time >= \"%sT00:00:00Z\" AND activity_level.interval.start_time < \"%sT00:00:00Z\"", date, next);
    url_encode(filter, encoded, sizeof(encoded));
    snprintf(url, sizeof(url), "%s/dataTypes/activity-level/dataPoints?filter=%s&pageSize=50", BASE_URL, encoded);
    decoded = summary_decode(auth_api_get(auth, url), "activity-level", errors);
    if (decoded) {
        cJSON *levels = cJSON_CreateArray();
        cJSON *points = cJSON_GetObjectItem(decoded, "dataPoints");
        cJSON *point = NULL;
        cJSON_ArrayForEach(point, points) {
            cJSON *level = cJSON_GetObjectItem(point, "activityLevel");
            if (level) cJSON_AddItemToArray(levels, cJSON_Duplicate(level, 1));
        }
        if (cJSON_GetArraySize(levels) > 0) cJSON_AddItemToObject(summary, "activity_levels", levels);
        else cJSON_Delete(levels);
        cJSON_Delete(decoded);
    }

    if (cJSON_GetArraySize(errors) > 0) cJSON_AddItemToObject(summary, "_errors", errors);
    else cJSON_Delete(errors);
    char *out = cJSON_PrintUnformatted(summary);
    cJSON_Delete(summary);
    return out;
}

/* Implement today/yesterday/summary with strict date validation before any network work. */
static char *handle_daily_summary(AuthState *auth, const char *kind, cJSON *args) {
    char today_buf[11];
    time_t now = time(NULL);
    if (strcmp(kind, "yesterday") == 0) now -= 86400;
    struct tm local;
    localtime_r(&now, &local);
    strftime(today_buf, sizeof(today_buf), "%Y-%m-%d", &local);

    const char *date = today_buf;
    if (strcmp(kind, "summary") == 0) {
        const char *provided = cJSON_GetStringValue(cJSON_GetObjectItem(args, "date"));
        if (provided && provided[0]) date = provided;
    }
    if (!valid_date_only(date)) return strdup("{\"error\":\"Invalid date format (YYYY-MM-DD)\"}");
    if (!auth) return strdup("{\"error\":\"GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN not configured\"}");
    return build_daily_summary(auth, date);
}

/* ─── MCP JSON-RPC dispatch ────────────────────────────────────────────────── */

/* Dispatch the implemented 15-tool subset and return malloc-owned JSON text. */
static char *dispatch_tool(AuthState *auth, const char *name, cJSON *args) {
    if (strcmp(name, "list_data_types") == 0) return handle_list_data_types(args);
    if (strcmp(name, "describe_data_type") == 0) return handle_describe_data_type(args);
    if (strcmp(name, "list_data_points") == 0) return handle_list_data_points(auth, args);
    if (strcmp(name, "get_data_point") == 0) {
        const char *dt = cJSON_GetStringValue(cJSON_GetObjectItem(args, "data_type"));
        const char *id = cJSON_GetStringValue(cJSON_GetObjectItem(args, "data_point_id"));
        if (!valid_segment(dt) || !valid_point_id(id)) {
            return strdup("{\"error\":\"data_type and data_point_id must be safe URL path values\"}");
        }
        size_t len = strncmp(id, "users/", 6) == 0
            ? strlen(id) + 1
            : strlen("dataTypes//dataPoints/") + strlen(dt) + strlen(id) + 1;
        char *path = malloc(len);
        if (!path) return strdup("{\"error\":\"out of memory\"}");
        if (strncmp(id, "users/", 6) == 0) snprintf(path, len, "%s", id);
        else snprintf(path, len, "dataTypes/%s/dataPoints/%s", dt, id);
        const char *resource_base = strncmp(id, "users/", 6) == 0 ? root_for_type(dt) : base_for_type(dt);
        char *out = handle_api_get_base(auth, resource_base, path);
        free(path);
        cJSON *raw_item = cJSON_GetObjectItem(args, "raw");
        return shape_api_response(out, cJSON_IsTrue(raw_item));
    }
    if (strcmp(name, "get_profile") == 0) return handle_api_get(auth, "profile");
    if (strcmp(name, "get_settings") == 0) return handle_api_get(auth, "settings");
    if (strcmp(name, "get_identity") == 0) return handle_api_get(auth, "identity");
    if (strcmp(name, "list_paired_devices") == 0) return handle_api_get(auth, "pairedDevices");
    if (strcmp(name, "get_irn_profile") == 0) return handle_api_get(auth, "irnProfile");
    if (strcmp(name, "clear_cache") == 0) return strdup("{\"success\":true,\"message\":\"Cache cleared\"}");
    if (strcmp(name, "add_weight_sample") == 0) return handle_add_weight_sample(auth, args);
    if (strcmp(name, "export_exercise_tcx") == 0) {
        const char *id = cJSON_GetStringValue(cJSON_GetObjectItem(args, "data_point_id"));
        if (!valid_segment(id)) return strdup("{\"error\":\"data_point_id must be a URL path segment\"}");
        cJSON *partial_item = cJSON_GetObjectItem(args, "partial_data");
        const char *partial = cJSON_IsTrue(partial_item) ? "&partialData=true" : "";
        size_t len = strlen("dataTypes/exercise/dataPoints/:exportExerciseTcx?alt=media") + strlen(id) + strlen(partial) + 1;
        char *path = malloc(len);
        if (!path) return strdup("{\"error\":\"out of memory\"}");
        snprintf(path, len, "dataTypes/exercise/dataPoints/%s:exportExerciseTcx?alt=media%s", id, partial);
        char *out = handle_api_get(auth, path);
        free(path);
        return out;
    }
    if (strcmp(name, "today") == 0) return handle_daily_summary(auth, "today", args);
    if (strcmp(name, "yesterday") == 0) return handle_daily_summary(auth, "yesterday", args);
    if (strcmp(name, "summary") == 0) return handle_daily_summary(auth, "summary", args);

    char err[256];
    snprintf(err, sizeof(err), "{\"error\":\"Unknown tool: %s\"}", name);
    return strdup(err);
}

/* ─── MCP object constructors ─────────────────────────────────────────────── */

/* Substitute the single template token used by the static prompt bodies. */
static char *replace_token(const char *template_text, const char *token, const char *value) {
    const char *pos = strstr(template_text, token);
    if (!pos) return strdup(template_text);
    size_t before = (size_t)(pos - template_text);
    size_t token_len = strlen(token);
    size_t value_len = strlen(value);
    size_t after_len = strlen(pos + token_len);
    char *out = malloc(before + value_len + after_len + 1);
    if (!out) return NULL;
    memcpy(out, template_text, before);
    memcpy(out + before, value, value_len);
    memcpy(out + before + value_len, pos + token_len, after_len + 1);
    return out;
}

/* Build a protocol-level JSON-RPC error for invalid resource/prompt parameters. */
static char *rpc_error(const char *id_str, int code, const char *message) {
    size_t n = strlen(id_str) + strlen(message) + 96;
    char *out = malloc(n);
    if (!out) return NULL;
    snprintf(out, n, "{\"jsonrpc\":\"2.0\",\"id\":%s,\"error\":{\"code\":%d,\"message\":\"%s\"}}", id_str, code, message);
    return out;
}

/* Read one advertised health resource. The summary resource deliberately
 * delegates to the partial summary tool so the transport shape is correct because the resource
 * and tool share one implementation. */
static char *resource_read_result(AuthState *auth, const char *uri) {
    if (!uri) return NULL;
    const char *path = NULL;
    if (strcmp(uri, "health://profile") == 0) path = "profile";
    else if (strcmp(uri, "health://settings") == 0) path = "settings";
    else if (strcmp(uri, "health://devices") == 0) path = "pairedDevices";

    char *text = NULL;
    if (path) {
        text = handle_api_get(auth, path);
    } else if (strncmp(uri, "health://summary/", 17) == 0) {
        cJSON *args = cJSON_CreateObject();
        cJSON_AddStringToObject(args, "date", uri + 17);
        text = dispatch_tool(auth, "summary", args);
        cJSON_Delete(args);
    } else {
        return NULL;
    }
    if (!text) return NULL;

    cJSON *root = cJSON_CreateObject();
    cJSON *contents = cJSON_AddArrayToObject(root, "contents");
    cJSON *item = cJSON_CreateObject();
    cJSON_AddStringToObject(item, "uri", uri);
    cJSON_AddStringToObject(item, "mimeType", "application/json");
    cJSON_AddStringToObject(item, "text", text);
    cJSON_AddItemToArray(contents, item);
    char *out = cJSON_PrintUnformatted(root);
    cJSON_Delete(root);
    free(text);
    return out;
}

/* Render one static prompt template with the same defaults as the reference implementations. */
static char *prompt_get_result(const char *name, cJSON *args) {
    const char *template_text = NULL;
    const char *token = NULL;
    const char *fallback = NULL;
    if (strcmp(name, "health_weekly_review") == 0) {
        template_text = PROMPT_WEEKLY_REVIEW;
        token = "{{end_date}}";
        fallback = "today";
    } else if (strcmp(name, "sleep_quality_analysis") == 0) {
        template_text = PROMPT_SLEEP_QUALITY;
        token = "{{days}}";
        fallback = "7";
    } else if (strcmp(name, "workout_summary") == 0) {
        template_text = PROMPT_WORKOUT_SUMMARY;
        token = "{{days}}";
        fallback = "7";
    } else {
        return NULL;
    }

    const char *value = fallback;
    if (args) {
        const char *arg_name = strcmp(token, "{{days}}") == 0 ? "days" : "end_date";
        const char *provided = cJSON_GetStringValue(cJSON_GetObjectItem(args, arg_name));
        if (provided && provided[0]) value = provided;
    }
    char *text = replace_token(template_text, token, value);
    if (!text) return NULL;

    char description[128];
    snprintf(description, sizeof(description), "Health analysis prompt: %s", name);
    cJSON *root = cJSON_CreateObject();
    cJSON_AddStringToObject(root, "description", description);
    cJSON *messages = cJSON_AddArrayToObject(root, "messages");
    cJSON *message = cJSON_CreateObject();
    cJSON_AddStringToObject(message, "role", "user");
    cJSON *content = cJSON_CreateObject();
    cJSON_AddStringToObject(content, "type", "text");
    cJSON_AddStringToObject(content, "text", text);
    cJSON_AddItemToObject(message, "content", content);
    cJSON_AddItemToArray(messages, message);

    char *out = cJSON_PrintUnformatted(root);
    cJSON_Delete(root);
    free(text);
    return out;
}

/* ─── MCP protocol ─────────────────────────────────────────────────────────── */

/* Wrap an already-serialized result object in a JSON-RPC success envelope. */
static char *wrap_result(const char *id_str, const char *result_json) {
    size_t n = strlen(result_json) + strlen(id_str) + 64;
    char *out = malloc(n);
    snprintf(out, n, "{\"jsonrpc\":\"2.0\",\"id\":%s,\"result\":%s}", id_str, result_json);
    return out;
}

/* Build the full JSON-RPC response for `line`; returns NULL for notifications. */
char *build_response(AuthState *auth, const char *line) {
    cJSON *req = cJSON_Parse(line);
    if (!req) return NULL;

    cJSON *id = cJSON_GetObjectItem(req, "id");
    cJSON *method = cJSON_GetObjectItem(req, "method");
    cJSON *params = cJSON_GetObjectItem(req, "params");

    if (!method || !cJSON_IsString(method)) { cJSON_Delete(req); return NULL; }
    const char *m = method->valuestring;

    char id_str[32] = "null";
    if (id && cJSON_IsNumber(id)) snprintf(id_str, sizeof(id_str), "%d", id->valueint);

    char *response = NULL;

    if (strcmp(m, "initialize") == 0) {
        response = wrap_result(id_str, "{\"protocolVersion\":\"2025-11-25\",\"capabilities\":{\"tools\":{},\"resources\":{},\"prompts\":{}},\"serverInfo\":{\"name\":\"google-health-mcp\",\"version\":\"0.2.0\"}}");
    } else if (strcmp(m, "notifications/initialized") == 0) {
        /* no response for notifications */
    } else if (strcmp(m, "tools/list") == 0) {
        cJSON *root = cJSON_CreateObject();
        cJSON *arr = cJSON_AddArrayToObject(root, "tools");
        for (int i = 0; i < NUM_TOOLS; i++) {
            cJSON *t = cJSON_CreateObject();
            cJSON_AddStringToObject(t, "name", TOOLS[i].name);
            if (TOOLS[i].title) cJSON_AddStringToObject(t, "title", TOOLS[i].title);
            cJSON_AddStringToObject(t, "description", TOOLS[i].description);

            /* Parse the exact generated schema/annotation literals instead of
             * approximating them; a parse failure falls back to a valid empty object. */
            cJSON *schema = cJSON_Parse(TOOLS[i].input_schema_json);
            if (!schema) {
                schema = cJSON_CreateObject();
                cJSON_AddStringToObject(schema, "type", "object");
                cJSON_AddItemToObject(schema, "properties", cJSON_CreateObject());
            }
            cJSON_AddItemToObject(t, "inputSchema", schema);
            if (TOOLS[i].annotations_json) {
                cJSON *annotations = cJSON_Parse(TOOLS[i].annotations_json);
                if (annotations) cJSON_AddItemToObject(t, "annotations", annotations);
            }
            cJSON_AddItemToArray(arr, t);
        }
        char *out = cJSON_PrintUnformatted(root);
        response = wrap_result(id_str, out);
        free(out);
        cJSON_Delete(root);
    } else if (strcmp(m, "resources/list") == 0) {
        response = wrap_result(id_str, RESOURCES_LIST_JSON);
    } else if (strcmp(m, "resources/templates/list") == 0) {
        response = wrap_result(id_str, RESOURCE_TEMPLATES_LIST_JSON);
    } else if (strcmp(m, "resources/read") == 0) {
        const char *uri = cJSON_GetStringValue(cJSON_GetObjectItem(params, "uri"));
        char *result = resource_read_result(auth, uri);
        if (result) {
            response = wrap_result(id_str, result);
            free(result);
        } else {
            response = rpc_error(id_str, -32602, "Unknown resource URI");
        }
    } else if (strcmp(m, "prompts/list") == 0) {
        response = wrap_result(id_str, PROMPTS_LIST_JSON);
    } else if (strcmp(m, "prompts/get") == 0) {
        const char *prompt_name = cJSON_GetStringValue(cJSON_GetObjectItem(params, "name"));
        cJSON *args = cJSON_GetObjectItem(params, "arguments");
        char *result = prompt_name ? prompt_get_result(prompt_name, args) : NULL;
        if (result) {
            response = wrap_result(id_str, result);
            free(result);
        } else {
            response = rpc_error(id_str, -32602, "Unknown prompt");
        }
    } else if (strcmp(m, "tools/call") == 0) {
        const char *tool_name = cJSON_GetStringValue(cJSON_GetObjectItem(params, "name"));
        cJSON *args = cJSON_GetObjectItem(params, "arguments");
        int owned_args = 0;
        if (!args) {
            args = cJSON_CreateObject();
            owned_args = 1;
        }

        char *result = dispatch_tool(auth, tool_name ? tool_name : "", args);
        if (owned_args) cJSON_Delete(args);

        /* Wrap in CallToolResult format. Object payloads are also exposed as
         * structuredContent, matching the full implementations; a top-level
         * error field maps to MCP's explicit isError signal. */
        cJSON *root = cJSON_CreateObject();
        cJSON *content = cJSON_AddArrayToObject(root, "content");
        cJSON *item = cJSON_CreateObject();
        cJSON_AddStringToObject(item, "type", "text");
        cJSON_AddStringToObject(item, "text", result);
        cJSON_AddItemToArray(content, item);

        cJSON *structured = cJSON_Parse(result);
        if (structured && cJSON_IsObject(structured)) {
            if (cJSON_GetObjectItem(structured, "error")) cJSON_AddBoolToObject(root, "isError", 1);
            cJSON_AddItemToObject(root, "structuredContent", structured);
        } else if (structured) {
            cJSON_Delete(structured);
        }

        char *out = cJSON_PrintUnformatted(root);
        response = wrap_result(id_str, out);
        free(out);
        free(result);
        cJSON_Delete(root);
    } else {
        char err[128];
        snprintf(err, sizeof(err), "{\"jsonrpc\":\"2.0\",\"id\":%s,\"error\":{\"code\":-32601,\"message\":\"Method not found\"}}", id_str);
        response = strdup(err);
    }

    cJSON_Delete(req);
    return response;
}

/* ─── Main ─────────────────────────────────────────────────────────────────── */

int http_serve(AuthState *auth, const char *host, int port, const char *api_key);

/* Process entry point: stdio by default or the deliberately minimal HTTP transport. */
int main(int argc, char **argv) {
    AuthState *auth = auth_init();

    if (argc > 1 && strcmp(argv[1], "--http") == 0) {
        const char *api_key = getenv("MCP_API_KEY");
        if (!api_key || !api_key[0]) {
            fprintf(stderr, "MCP_API_KEY env var required for --http mode\n");
            auth_free(auth);
            return 1;
        }
        const char *host = getenv("HOST");
        if (!host || !host[0]) host = "127.0.0.1";
        const char *port_s = getenv("PORT");
        int port = port_s ? atoi(port_s) : 3000;
        if (port <= 0 || port > 65535) port = 3000;
        fprintf(stderr, "google-health-mcp (C) — HTTP mode on %s:%d/mcp\n", host, port);
        return http_serve(auth, host, port, api_key);
    }

    fprintf(stderr, "google-health-mcp (C) — stdio mode, %d types, %d tools\n", NUM_TYPES, NUM_TOOLS);

    char *line = NULL;
    size_t len = 0;
    while (getline(&line, &len, stdin) != -1) {
        /* Strip newline */
        size_t l = strlen(line);
        if (l > 0 && line[l-1] == '\n') line[l-1] = '\0';
        if (strlen(line) == 0) continue;

        char *resp = build_response(auth, line);
        if (resp) {
            printf("%s\n", resp);
            fflush(stdout);
            free(resp);
        }
    }

    free(line);
    auth_free(auth);
    return 0;
}
