package main

// Shared result shaping, validation, date, filter, and numeric helpers used by all Go tool handlers.

import (
	"encoding/json"
	"fmt"
	"math"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/mark3labs/mcp-go/mcp"
)

func getenvDefault(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

var apiRoot = strings.TrimSuffix(getenvDefault("GOOGLE_HEALTH_API_BASE", "https://health.googleapis.com"), "/")
var base = apiRoot + "/v4/users/me"
var oauthTokenURL = getenvDefault("GOOGLE_OAUTH_TOKEN_URL", "https://oauth2.googleapis.com/token")

// baseForType returns the user-scoped stable/beta API base for a data type.
func baseForType(dataType string) string {
	return fmt.Sprintf("%s/%s/users/me", apiRoot, APIVersionForType(dataType))
}

// typeSupports reports whether canonical registry metadata documents an operation.
func typeSupports(dataType, operation string) bool {
	info := FindType(dataType)
	if info == nil {
		return true
	}
	for _, candidate := range info.Operations {
		if candidate == operation {
			return true
		}
	}
	return false
}

// checkOperation returns an actionable tool error when a catalogued type lacks an operation.
func checkOperation(dataType, operation string) *mcp.CallToolResult {
	if typeSupports(dataType, operation) {
		return nil
	}
	r, _ := errResult(fmt.Sprintf("data type '%s' does not support %s; use list_data_types or describe_data_type to inspect supported operations", dataType, operation))
	return r
}

// validatePageSize checks positive list/reconcile sizes against canonical upstream caps.
func validatePageSize(dataType string, pageSize int) string {
	if pageSize == 0 {
		return ""
	}
	cap := 10000
	if info := FindType(dataType); info != nil {
		cap = info.PageCap
	}
	if pageSize < 0 {
		return "page_size must be positive"
	}
	if pageSize > cap {
		return fmt.Sprintf("page_size %d exceeds the %d maximum for data type '%s'", pageSize, cap, dataType)
	}
	return ""
}

// validateDataSourceFamily enforces the full resource URI form; operation/list adds documented exclusions.
func validateDataSourceFamily(value, dataType, operation string) string {
	prefix := "users/"
	if !strings.HasPrefix(value, prefix) || len(value) <= len(prefix) {
		return "data_source_family must be a full resource URI such as users/me/dataSourceFamilies/all-sources"
	}
	for _, r := range value {
		if !((r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '/' || r == '-' || r == '_') {
			return "data_source_family contains unsupported characters"
		}
	}
	parts := strings.Split(value, "/")
	validUser := len(parts) == 4 && (parts[1] == "me" || (parts[1] != "" && strings.TrimLeft(parts[1], "0123456789") == ""))
	validFamily := len(parts) == 4 && (parts[3] == "all-sources" || parts[3] == "google-wearables" || parts[3] == "google-sources" || parts[3] == "self-sources")
	if len(parts) != 4 || parts[0] != "users" || !validUser || parts[2] != "dataSourceFamilies" || !validFamily {
		return "data_source_family must be users/{me-or-numeric-user-id}/dataSourceFamilies/{all-sources|google-wearables|google-sources|self-sources}"
	}
	if operation == "list" && (dataType == "sleep" || dataType == "food" || dataType == "food-measurement-unit") {
		return fmt.Sprintf("data_source_family is not supported for list on data type '%s'", dataType)
	}
	return ""
}

// validateFilter catches locally determinable AIP-160 misuse before upstream calls.
func validateFilter(dataType, filter string) string {
	f := strings.TrimSpace(filter)
	if f == "" {
		return "filter must not be empty when provided"
	}
	info := FindType(dataType)
	if info != nil && info.TimeField == TimeFieldNone {
		return fmt.Sprintf("data type '%s' does not support filters", dataType)
	}
	if dataType != "sleep" {
		for _, token := range strings.Fields(f) {
			if strings.EqualFold(token, "OR") {
				return "filter does not support OR for this data type; sleep end-time filters are the documented exception"
			}
		}
	}
	if strings.Contains(dataType, "-") && strings.Contains(f, dataType+".") {
		return fmt.Sprintf("filter identifiers use snake_case ('%s'), not kebab-case ('%s')", KebabToSnake(dataType), dataType)
	}
	if info != nil && !strings.Contains(f, info.FilterName+".") {
		return fmt.Sprintf("filter must reference '%s' fields for data type '%s'", info.FilterName, dataType)
	}
	if info != nil {
		validTimeField := false
		switch info.TimeField {
		case TimeFieldIntervalStart:
			validTimeField = strings.Contains(f, ".interval.start_time")
		case TimeFieldIntervalCivilStart:
			validTimeField = strings.Contains(f, ".interval.civil_start_time")
		case TimeFieldIntervalEnd:
			validTimeField = strings.Contains(f, ".interval.end_time") || strings.Contains(f, ".interval.civil_end_time")
		case TimeFieldSamplePhysical:
			validTimeField = strings.Contains(f, ".sample_time.physical_time")
		case TimeFieldSampleCivil:
			validTimeField = strings.Contains(f, ".sample_time.civil_time")
		case TimeFieldDaily:
			validTimeField = strings.Contains(f, ".date")
		}
		if !validTimeField {
			return fmt.Sprintf("filter uses an unsupported time field for data type '%s'; expected %s", dataType, info.TimeField)
		}
	}
	hasPhysical := strings.Contains(f, ".sample_time.physical_time") || strings.Contains(f, ".interval.start_time")
	hasCivil := strings.Contains(f, ".interval.civil_start_time") || strings.Contains(f, ".interval.civil_end_time") || strings.Contains(f, ".sample_time.civil_time")
	if hasPhysical && hasCivil {
		return "filter cannot mix physical and civil time restrictions"
	}
	if dataType == "electrocardiogram" && strings.Contains(f, "<") {
		return "electrocardiogram filters support only >=; upper bounds are not supported"
	}
	inQuote := false
	for i := 0; i < len(f); i++ {
		ch := f[i]
		if ch == '"' && (i == 0 || f[i-1] != '\\') {
			inQuote = !inQuote
			continue
		}
		if inQuote {
			continue
		}
		next := byte(0)
		if i+1 < len(f) {
			next = f[i+1]
		}
		prev := byte(0)
		if i > 0 {
			prev = f[i-1]
		}
		if ch == '<' && next == '=' {
			return "filter operator <= is not supported; use < as an exclusive upper bound"
		}
		if ch == '>' && next != '=' {
			return "filter operator > is not supported; use >= as an inclusive lower bound"
		}
		if ch == '=' && prev != '>' {
			return "filter equality is not supported for time ranges; use >= and < boundaries"
		}
	}
	return ""
}

// writesEnabled reports whether this process explicitly opted in to upstream writes.
func writesEnabled() bool {
	switch strings.ToLower(os.Getenv("GOOGLE_HEALTH_ENABLE_WRITES")) {
	case "1", "true", "yes", "on":
		return true
	default:
		return false
	}
}

// checkWriteAllowed enforces process-level write opt-in plus explicit per-call confirmation.
func checkWriteAllowed(args map[string]interface{}) *mcp.CallToolResult {
	if dryRun, _ := args["dry_run"].(bool); dryRun {
		return nil
	}
	if !writesEnabled() {
		r, _ := errResult("write operations are disabled by default; set GOOGLE_HEALTH_ENABLE_WRITES=true to enable them, or use dry_run=true to preview the request")
		return r
	}
	if confirm, _ := args["confirm_write"].(bool); !confirm {
		r, _ := errResult("write operations require explicit confirmation; call again with confirm_write=true, or use dry_run=true to preview the request")
		return r
	}
	return nil
}

// durationSeconds parses protobuf-style duration strings such as 60s or 1.5s.
func durationSeconds(value string) (float64, bool) {
	if !strings.HasSuffix(value, "s") {
		return 0, false
	}
	number := strings.TrimSuffix(value, "s")
	if number == "" || strings.HasPrefix(number, "+") || strings.ContainsAny(number, " \t\n") {
		return 0, false
	}
	v, err := strconv.ParseFloat(number, 64)
	if err != nil || math.IsNaN(v) || math.IsInf(v, 0) {
		return 0, false
	}
	return v, true
}

// validateQuantity checks a finite Google quantity scalar in the documented 0..100000 range.
func validateQuantity(value float64, name string) string {
	if math.IsNaN(value) || math.IsInf(value, 0) || value < 0 || value > 100000 {
		return fmt.Sprintf("%s must be a finite number between 0 and 100000", name)
	}
	return ""
}

var nutrientTypes = map[string]bool{
	"BIOTIN": true, "CAFFEINE": true, "CALCIUM": true, "CHLORIDE": true,
	"CARBOHYDRATES": true, "CHOLESTEROL": true, "CHROMIUM": true, "COPPER": true,
	"DIETARY_FIBER": true, "FOLIC_ACID": true, "IODINE": true, "IRON": true,
	"MAGNESIUM": true, "MANGANESE": true, "MOLYBDENUM": true, "MONOUNSATURATED_FAT": true,
	"NIACIN": true, "PANTOTHENIC_ACID": true, "PHOSPHORUS": true, "POLYUNSATURATED_FAT": true,
	"POTASSIUM": true, "PROTEIN": true, "RIBOFLAVIN": true, "SATURATED_FAT": true,
	"SELENIUM": true, "SODIUM": true, "SUGAR": true, "THIAMIN": true,
	"TRANS_FAT": true, "UNSATURATED_FAT": true, "VITAMIN_A": true, "VITAMIN_B12": true,
	"VITAMIN_B6": true, "VITAMIN_C": true, "VITAMIN_D": true, "VITAMIN_E": true,
	"VITAMIN_K": true, "ZINC": true, "FOLATE": true,
}

// validateNutrients validates detailed nutrient entries before nutrition write construction.
func validateNutrients(value interface{}) string {
	items, ok := value.([]interface{})
	if !ok {
		return "nutrients must be a JSON array"
	}
	for index, raw := range items {
		item, ok := raw.(map[string]interface{})
		if !ok {
			return fmt.Sprintf("nutrients[%d].nutrient must be a string", index)
		}
		nutrient, ok := item["nutrient"].(string)
		if !ok {
			return fmt.Sprintf("nutrients[%d].nutrient must be a string", index)
		}
		if !nutrientTypes[nutrient] {
			return fmt.Sprintf("nutrients[%d].nutrient '%s' is not a supported Google Health nutrient enum", index, nutrient)
		}
		quantity, ok := item["quantity"].(map[string]interface{})
		if !ok {
			return fmt.Sprintf("nutrients[%d].quantity.grams must be a number", index)
		}
		grams, ok := quantity["grams"].(float64)
		if !ok {
			return fmt.Sprintf("nutrients[%d].quantity.grams must be a number", index)
		}
		if bad := validateQuantity(grams, fmt.Sprintf("nutrients[%d].quantity.grams", index)); bad != "" {
			return bad
		}
	}
	return ""
}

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
			"Call list_data_types to see all 50 supported types",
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
	timeField := TimeFieldIntervalStart
	if info := FindType(dataType); info != nil {
		timeField = info.TimeField
	}
	if timeField == TimeFieldNone {
		return ""
	}
	civilSince := sinceTime
	if len(civilSince) > 10 {
		civilSince = civilSince[:10]
	}
	lower := sinceTime
	var upper *string
	if untilTime != nil {
		u := *untilTime
		upper = &u
	}
	var field string
	switch timeField {
	case TimeFieldIntervalStart:
		field = snakeType + ".interval.start_time"
	case TimeFieldIntervalCivilStart:
		field = snakeType + ".interval.civil_start_time"
		lower = civilSince
		if upper != nil && len(*upper) > 10 {
			u := (*upper)[:10]
			upper = &u
		}
	case TimeFieldIntervalEnd:
		field = snakeType + ".interval.end_time"
	case TimeFieldSamplePhysical:
		field = snakeType + ".sample_time.physical_time"
	case TimeFieldSampleCivil:
		field = snakeType + ".sample_time.civil_time"
		lower = civilSince
		if upper != nil && len(*upper) > 10 {
			u := (*upper)[:10]
			upper = &u
		}
	default:
		field = snakeType + ".date"
		lower = civilSince
		if upper != nil && len(*upper) > 10 {
			u := (*upper)[:10]
			upper = &u
		}
	}
	filter := fmt.Sprintf("%s >= \"%s\"", field, lower)
	// ECG only supports >= filters; no upper bound.
	if dataType != "electrocardiogram" && upper != nil {
		filter += fmt.Sprintf(" AND %s < \"%s\"", field, *upper)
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
