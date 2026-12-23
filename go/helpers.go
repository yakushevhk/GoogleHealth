package main

// Shared result shaping, validation, date, filter, and numeric helpers used by all Go tool handlers.

import (
	"encoding/json"
	"fmt"
	"math"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/mark3labs/mcp-go/mcp"
)

const base = "https://health.googleapis.com/v4/users/me"

// ─── Result helpers ──────────────────────────────────────────────────────────

// okResult serializes a successful payload as pretty JSON text and structured content.
func okResult(v interface{}) (*mcp.CallToolResult, error) {
	data, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		data = []byte("{}")
	}
	result := mcp.NewToolResultText(string(data))
	// structuredContent must be an object; arrays/scalars are text-only.
	if m, ok := v.(map[string]interface{}); ok {
		result.StructuredContent = m
	}
	return result, nil
}

// errResult returns an MCP tool error while preserving a successful JSON-RPC envelope.
func errResult(msg string) (*mcp.CallToolResult, error) {
	return mcp.NewToolResultError("ERROR: " + msg), nil
}

// errWithSteps returns a structured error plus recovery instructions for the calling model.
func errWithSteps(msg string, steps []string) (*mcp.CallToolResult, error) {
	body := map[string]interface{}{
		"error":      msg,
		"next_steps": steps,
	}
	data, _ := json.MarshalIndent(body, "", "  ")
	result := mcp.NewToolResultError(string(data))
	return result, nil
}

// apiErr classifies an upstream API error and attaches scenario-specific next_steps.
func apiErr(e string) (*mcp.CallToolResult, error) {
	lower := strings.ToLower(e)
	if strings.Contains(e, "HTTP 403") || strings.Contains(lower, "forbidden") || strings.Contains(lower, "permission") {
		return errWithSteps(e, []string{
			"Check OAuth scopes include the required permission",
			"Run oauth_health.py to re-authorize",
		})
	}
	if strings.Contains(lower, "filter") {
		return errWithSteps(e, []string{
			"Call describe_data_type for the correct filter syntax",
			"Use start_time/end_time params instead of manual filter",
		})
	}
	if strings.Contains(e, "HTTP 404") || strings.Contains(lower, "not found") {
		return errWithSteps(e, []string{
			"Call list_data_types to see all 39 supported types",
			"Check the type ID is kebab-case (e.g. heart-rate, not heartRate)",
		})
	}
	if strings.Contains(e, "HTTP 400") {
		return errWithSteps(e, []string{
			"Check the request body format",
			"Call describe_data_type for field names",
		})
	}
	return errResult(e)
}

// ─── Path safety ────────────────────────────────────────────────────────────
// dataType/dataPointId/deviceId are interpolated into the Google API URL path.
// Without validation, %2F decodes to / and dot-segments get normalized,
// escaping into adjacent paths (dataPoints/../profile).

// isSegment reports whether s is a safe URL path segment: letters, digits, '-', '_'.
func isSegment(s string) bool {
	if s == "" {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '-' || c == '_') {
			return false
		}
	}
	return true
}

// isResourceName validates users/{user}/dataTypes/{type}/dataPoints/{id}.
// The API returns numeric user IDs as well as the "me" alias.
func isResourceName(s string) bool {
	parts := strings.Split(s, "/")
	if len(parts) != 6 || parts[0] != "users" || parts[2] != "dataTypes" || parts[4] != "dataPoints" {
		return false
	}
	u := parts[1]
	if u != "me" {
		if u == "" {
			return false
		}
		for i := 0; i < len(u); i++ {
			if u[i] < '0' || u[i] > '9' {
				return false
			}
		}
	}
	return isSegment(parts[3]) && isSegment(parts[5])
}

// checkSegment returns an error result if s is not a safe URL path segment, else nil.
func checkSegment(s, what string) *mcp.CallToolResult {
	if isSegment(s) {
		return nil
	}
	r, _ := errResult(fmt.Sprintf("%s must consist of letters, digits, '-', or '_': %q", what, s))
	return r
}

// checkPointID accepts a bare segment or a full resource name.
func checkPointID(id string) *mcp.CallToolResult {
	if strings.HasPrefix(id, "users/") {
		if isResourceName(id) {
			return nil
		}
	} else if isSegment(id) {
		return nil
	}
	r, _ := errResult(fmt.Sprintf("data_point_id must be a path segment or users/{user}/dataTypes/{type}/dataPoints/{id}: %q", id))
	return r
}

// addPaginationHint attaches a _hint to responses that carry a nextPageToken.
func addPaginationHint(v map[string]interface{}) {
	if _, ok := v["nextPageToken"]; ok {
		v["_hint"] = "More data available. Pass nextPageToken to fetch the next page."
	}
}

// ─── Simplify helpers ────────────────────────────────────────────────────────

// simplifyPoint removes repetitive provenance metadata and empty objects from one data point.
func simplifyPoint(obj map[string]interface{}) {
	delete(obj, "dataSource")
	delete(obj, "createTime")
	delete(obj, "updateTime")
	// Drop nested objects that are empty ({}).
	for k, val := range obj {
		if m, ok := val.(map[string]interface{}); ok && len(m) == 0 {
			delete(obj, k)
		}
	}
}

// simplifyResponse applies point simplification to list, rollup, and single-object responses.
func simplifyResponse(v map[string]interface{}) {
	handled := false
	for _, key := range []string{"dataPoints", "rollupDataPoints"} {
		if pts, ok := v[key].([]interface{}); ok {
			for _, pt := range pts {
				if obj, ok := pt.(map[string]interface{}); ok {
					simplifyPoint(obj)
				}
			}
			handled = true
		}
	}
	if !handled {
		simplifyPoint(v)
	}
}

// asNum extracts float64 from a JSON value that may be a number or a numeric string.
func asNum(v interface{}) (float64, bool) {
	switch n := v.(type) {
	case float64:
		return n, true
	case uint64:
		return float64(n), true
	case int:
		return float64(n), true
	case int64:
		return float64(n), true
	case json.Number:
		f, err := n.Float64()
		return f, err == nil
	case string:
		f, err := strconv.ParseFloat(n, 64)
		return f, err == nil
	default:
		return 0, false
	}
}

// ─── URL encoding ────────────────────────────────────────────────────────────

// urlenc percent-encodes one query component for AIP-160 filters and page tokens.
func urlenc(s string) string {
	return url.QueryEscape(s)
}

// ─── Date helpers ────────────────────────────────────────────────────────────

// parseCivilDate strictly parses a user-facing YYYY-MM-DD calendar date.
func parseCivilDate(s string) (time.Time, error) {
	t, err := time.Parse("2006-01-02", s)
	if err != nil {
		return time.Time{}, fmt.Errorf("Invalid date '%s': expected YYYY-MM-DD (e.g. 2026-07-25)", s)
	}
	return t, nil
}

// dateObj converts a date to Google's {year, month, day} JSON object form.
func dateObj(d time.Time) map[string]interface{} {
	return map[string]interface{}{
		"year":  d.Year(),
		"month": int(d.Month()),
		"day":   d.Day(),
	}
}

// dateObjToStr formats Google's date object as zero-padded YYYY-MM-DD.
func dateObjToStr(v interface{}) string {
	m, ok := v.(map[string]interface{})
	if !ok {
		return ""
	}
	y := getInt(m, "year")
	mo := getInt(m, "month")
	d := getInt(m, "day")
	return fmt.Sprintf("%04d-%02d-%02d", y, mo, d)
}

// getInt extracts an integer-like value or zero when the metric is absent.
func getInt(m map[string]interface{}, key string) int {
	if v, ok := m[key].(float64); ok {
		return int(v)
	}
	return 0
}

// snakeToCamel converts registry snake_case into Google response camelCase.
func snakeToCamel(s string) string {
	parts := strings.Split(s, "_")
	for i := 1; i < len(parts); i++ {
		if len(parts[i]) > 0 {
			parts[i] = strings.ToUpper(parts[i][:1]) + parts[i][1:]
		}
	}
	return strings.Join(parts, "")
}

// round1 rounds display metrics to one decimal place.
func round1(f float64) float64 {
	return math.Round(f*10) / 10
}

// round2 rounds display metrics to two decimal places.
func round2(f float64) float64 {
	return math.Round(f*100) / 100
}

// ─── Filter builder ──────────────────────────────────────────────────────────

// buildFilter maps a data type to the correct AIP-160 time field for incremental sync.
//
// This mirrors SyncDataPoints.build_filter in Rust: interval, physical-sample, civil-time,
// daily, sleep-end, and ECG types intentionally use different clocks.
func buildFilter(dataType, sinceTime string, untilTime *string) string {
	snakeType := KebabToSnake(dataType)
	var filter string

	switch dataType {
	case "sleep":
		filter = fmt.Sprintf("sleep.interval.end_time >= \"%s\"", sinceTime)
	case "exercise", "hydration-log", "nutrition-log", "irregular-rhythm-notification":
		civilDate := sinceTime
		if len(civilDate) > 10 {
			civilDate = civilDate[:10]
		}
		filter = fmt.Sprintf("%s.interval.civil_start_time >= \"%s\"", snakeType, civilDate)
	case "daily-resting-heart-rate", "daily-heart-rate-variability", "daily-heart-rate-zones",
		"daily-oxygen-saturation", "daily-respiratory-rate", "daily-sleep-temperature-derivations",
		"daily-vo2-max":
		civilDate := sinceTime
		if len(civilDate) > 10 {
			civilDate = civilDate[:10]
		}
		filter = fmt.Sprintf("%s.date >= \"%s\"", snakeType, civilDate)
	case "heart-rate", "weight", "height", "body-fat", "blood-glucose", "core-body-temperature",
		"heart-rate-variability", "oxygen-saturation", "respiratory-rate-sleep-summary",
		"vo2-max", "run-vo2-max":
		filter = fmt.Sprintf("%s.sample_time.physical_time >= \"%s\"", snakeType, sinceTime)
	case "electrocardiogram":
		filter = fmt.Sprintf("electrocardiogram.interval.start_time >= \"%s\"", sinceTime)
	default:
		filter = fmt.Sprintf("%s.interval.start_time >= \"%s\"", snakeType, sinceTime)
	}

	if untilTime != nil {
		until := *untilTime
		switch dataType {
		case "sleep":
			filter += fmt.Sprintf(" AND sleep.interval.end_time < \"%s\"", until)
		case "exercise", "hydration-log", "nutrition-log", "irregular-rhythm-notification":
			civilDate := until
			if len(civilDate) > 10 {
				civilDate = civilDate[:10]
			}
			filter += fmt.Sprintf(" AND %s.interval.civil_start_time < \"%s\"", snakeType, civilDate)
		case "daily-resting-heart-rate", "daily-heart-rate-variability", "daily-heart-rate-zones",
			"daily-oxygen-saturation", "daily-respiratory-rate", "daily-sleep-temperature-derivations",
			"daily-vo2-max":
			civilDate := until
			if len(civilDate) > 10 {
				civilDate = civilDate[:10]
			}
			filter += fmt.Sprintf(" AND %s.date < \"%s\"", snakeType, civilDate)
		case "heart-rate", "weight", "height", "body-fat", "blood-glucose", "core-body-temperature",
			"heart-rate-variability", "oxygen-saturation", "respiratory-rate-sleep-summary",
			"vo2-max", "run-vo2-max":
			filter += fmt.Sprintf(" AND %s.sample_time.physical_time < \"%s\"", snakeType, until)
		case "electrocardiogram":
			// ECG only supports >= filters; no upper bound.
		default:
			filter += fmt.Sprintf(" AND %s.interval.start_time < \"%s\"", snakeType, until)
		}
	}
	return filter
}

// ─── JSON pointer helper ─────────────────────────────────────────────────────

// jsonPointer navigates a nested map using "/" separated path.
func jsonPointer(m map[string]interface{}, path string) interface{} {
	parts := strings.Split(path, "/")
	var current interface{} = m
	for _, part := range parts {
		switch v := current.(type) {
		case map[string]interface{}:
			current = v[part]
		case []interface{}:
			idx, err := strconv.Atoi(part)
			if err != nil || idx < 0 || idx >= len(v) {
				return nil
			}
			current = v[idx]
		default:
			return nil
		}
	}
	return current
}

// jsonPointerUint walks a JSON path and normalizes numeric/string integer payloads.
func jsonPointerUint(m map[string]interface{}, path string) uint64 {
	v := jsonPointer(m, path)
	if v == nil {
		return 0
	}
	if n, ok := asNum(v); ok {
		return uint64(n)
	}
	return 0
}

// getFloat extracts a numeric metric or zero when it is absent.
func getFloat(m map[string]interface{}, key string) float64 {
	if v, ok := m[key]; ok {
		if n, ok := asNum(v); ok {
			return n
		}
	}
	return 0
}

// avgSlice averages non-empty metric samples and returns zero for no evidence.
func avgSlice(vals []float64) float64 {
	if len(vals) == 0 {
		return 0
	}
	var sum float64
	for _, v := range vals {
		sum += v
	}
	return sum / float64(len(vals))
}

// minMaxSlice returns the range of non-empty samples without inventing sentinel data.
func minMaxSlice(vals []float64) (float64, float64) {
	if len(vals) == 0 {
		return 0, 0
	}
	min, max := vals[0], vals[0]
	for _, v := range vals[1:] {
		if v < min {
			min = v
		}
		if v > max {
			max = v
		}
	}
	return min, max
}
