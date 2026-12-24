package main

// Read-only data-point, reconcile, sync, rollup, and daily-rollup MCP tool handlers.

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/mark3labs/mcp-go/mcp"
)

// ─── Tool: list_data_points ──────────────────────────────────────────────────

// listDataPointsHandler implements `list_data_points`: path validation, manual or generated AIP-160 filters, pagination, and optional response simplification.
func listDataPointsHandler(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
	auth := ctx.Value(authKey{}).(*AuthState)
	args := req.GetArguments()
	dataType, _ := args["data_type"].(string)
	filter, _ := args["filter"].(string)
	startTime, _ := args["start_time"].(string)
	endTime, _ := args["end_time"].(string)
	raw, _ := args["raw"].(bool)

	pageSize := 0
	if ps, ok := args["page_size"].(float64); ok {
		pageSize = int(ps)
	}
	pageToken, _ := args["page_token"].(string)
	dataSourceFamily, _ := args["data_source_family"].(string)

	if r := checkSegment(dataType, "data_type"); r != nil {
		return r, nil
	}
	if r := checkOperation(dataType, "list"); r != nil {
		return r, nil
	}
	if bad := validatePageSize(dataType, pageSize); bad != "" {
		return errResult(bad)
	}

	apiURL := fmt.Sprintf("%s/dataTypes/%s/dataPoints", baseForType(dataType), dataType)
	var params []string

	// Build effective filter.
	effectiveFilter := filter
	if effectiveFilter == "" && startTime != "" {
		var until *string
		if endTime != "" {
			until = &endTime
		}
		effectiveFilter = buildFilter(dataType, startTime, until)
	}
	if effectiveFilter != "" {
		if bad := validateFilter(dataType, effectiveFilter); bad != "" {
			return errResult(bad)
		}
		params = append(params, "filter="+urlenc(effectiveFilter))
	}
	if pageSize > 0 {
		params = append(params, fmt.Sprintf("pageSize=%d", pageSize))
	}
	if pageToken != "" {
		params = append(params, "pageToken="+urlenc(pageToken))
	}
	if dataSourceFamily != "" {
		if bad := validateDataSourceFamily(dataSourceFamily, dataType, "list"); bad != "" {
			return errResult(bad)
		}
		params = append(params, "dataSourceFamily="+urlenc(dataSourceFamily))
	}
	if len(params) > 0 {
		apiURL += "?" + strings.Join(params, "&")
	}

	body, err := auth.APIGet(apiURL)
	if err != nil {
		return apiErr(err.Error())
	}

	var v map[string]interface{}
	json.Unmarshal(body, &v)
	addPaginationHint(v)
	if !raw {
		simplifyResponse(v)
	}
	return okResult(v)
}

// ─── Tool: get_data_point ────────────────────────────────────────────────────

// getDataPointHandler implements `get_data_point` for both bare IDs and full users/... resource names without allowing path traversal.
func getDataPointHandler(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
	auth := ctx.Value(authKey{}).(*AuthState)
	args := req.GetArguments()
	dataType, _ := args["data_type"].(string)
	dataPointID, _ := args["data_point_id"].(string)
	raw, _ := args["raw"].(bool)

	if r := checkSegment(dataType, "data_type"); r != nil {
		return r, nil
	}
	if r := checkPointID(dataPointID); r != nil {
		return r, nil
	}
	if r := checkOperation(dataType, "get"); r != nil {
		return r, nil
	}

	var apiURL string
	if strings.HasPrefix(dataPointID, "users/") {
		apiURL = fmt.Sprintf("https://health.googleapis.com/%s/%s", APIVersionForType(dataType), dataPointID)
	} else {
		apiURL = fmt.Sprintf("%s/dataTypes/%s/dataPoints/%s", baseForType(dataType), dataType, dataPointID)
	}

	body, err := auth.APIGet(apiURL)
	if err != nil {
		return apiErr(err.Error())
	}

	var v map[string]interface{}
	json.Unmarshal(body, &v)
	if !raw {
		simplifyResponse(v)
	}
	return okResult(v)
}

// ─── Tool: reconcile_data_points ─────────────────────────────────────────────

// reconcileDataPointsHandler implements the read-only reconcile endpoint used for deduplication/merge inspection.
func reconcileDataPointsHandler(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
	auth := ctx.Value(authKey{}).(*AuthState)
	args := req.GetArguments()
	dataType, _ := args["data_type"].(string)
	filter, _ := args["filter"].(string)
	raw, _ := args["raw"].(bool)
	dataSourceFamily, _ := args["data_source_family"].(string)

	pageSize := 0
	if ps, ok := args["page_size"].(float64); ok {
		pageSize = int(ps)
	}
	pageToken, _ := args["page_token"].(string)

	if r := checkSegment(dataType, "data_type"); r != nil {
		return r, nil
	}
	if r := checkOperation(dataType, "reconcile"); r != nil {
		return r, nil
	}
	if bad := validatePageSize(dataType, pageSize); bad != "" {
		return errResult(bad)
	}

	apiURL := fmt.Sprintf("%s/dataTypes/%s/dataPoints:reconcile", baseForType(dataType), dataType)
	var params []string
	if filter != "" {
		if bad := validateFilter(dataType, filter); bad != "" {
			return errResult(bad)
		}
		params = append(params, "filter="+urlenc(filter))
	}
	if pageSize > 0 {
		params = append(params, fmt.Sprintf("pageSize=%d", pageSize))
	}
	if pageToken != "" {
		params = append(params, "pageToken="+urlenc(pageToken))
	}
	if dataSourceFamily != "" {
		if bad := validateDataSourceFamily(dataSourceFamily, "", ""); bad != "" {
			return errResult(bad)
		}
		params = append(params, "dataSourceFamily="+urlenc(dataSourceFamily))
	}
	if len(params) > 0 {
		apiURL += "?" + strings.Join(params, "&")
	}

	body, err := auth.APIGet(apiURL)
	if err != nil {
		return apiErr(err.Error())
	}

	var v map[string]interface{}
	json.Unmarshal(body, &v)
	addPaginationHint(v)
	if !raw {
		simplifyResponse(v)
	}
	return okResult(v)
}

// ─── Tool: sync_data_points ──────────────────────────────────────────────────

// syncDataPointsHandler builds the correct type-specific delta-sync filter and delegates to reconcile.
func syncDataPointsHandler(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
	auth := ctx.Value(authKey{}).(*AuthState)
	args := req.GetArguments()
	dataType, _ := args["data_type"].(string)
	sinceTime, _ := args["since_time"].(string)
	raw, _ := args["raw"].(bool)
	dataSourceFamily, _ := args["data_source_family"].(string)

	var untilTime *string
	if ut, ok := args["until_time"].(string); ok && ut != "" {
		untilTime = &ut
	}
	pageSize := 0
	if ps, ok := args["page_size"].(float64); ok {
		pageSize = int(ps)
	}
	pageToken, _ := args["page_token"].(string)

	if r := checkSegment(dataType, "data_type"); r != nil {
		return r, nil
	}
	if r := checkOperation(dataType, "reconcile"); r != nil {
		return r, nil
	}

	filter := buildFilter(dataType, sinceTime, untilTime)

	// Delegate to reconcile.
	apiURL := fmt.Sprintf("%s/dataTypes/%s/dataPoints:reconcile", baseForType(dataType), dataType)
	var params []string
	params = append(params, "filter="+urlenc(filter))
	if pageSize > 0 {
		params = append(params, fmt.Sprintf("pageSize=%d", pageSize))
	}
	if pageToken != "" {
		params = append(params, "pageToken="+urlenc(pageToken))
	}
	if dataSourceFamily != "" {
		if bad := validateDataSourceFamily(dataSourceFamily, "", ""); bad != "" {
			return errResult(bad)
		}
		params = append(params, "dataSourceFamily="+urlenc(dataSourceFamily))
	}
	apiURL += "?" + strings.Join(params, "&")

	body, err := auth.APIGet(apiURL)
	if err != nil {
		return apiErr(err.Error())
	}

	var v map[string]interface{}
	json.Unmarshal(body, &v)
	addPaginationHint(v)
	if !raw {
		simplifyResponse(v)
	}
	return okResult(v)
}

// ─── Tool: rollup_data_points ────────────────────────────────────────────────

// rollUpDataPointsHandler posts a fixed aggregation body; because the body names no new record, retry remains idempotent.
func rollUpDataPointsHandler(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
	auth := ctx.Value(authKey{}).(*AuthState)
	args := req.GetArguments()
	dataType, _ := args["data_type"].(string)
	startTime, _ := args["start_time"].(string)
	endTime, _ := args["end_time"].(string)
	windowSize, _ := args["window_size"].(string)
	raw, _ := args["raw"].(bool)
	dataSourceFamily, _ := args["data_source_family"].(string)

	pageSize := 0
	if ps, ok := args["page_size"].(float64); ok {
		pageSize = int(ps)
	}
	pageToken, _ := args["page_token"].(string)

	if r := checkSegment(dataType, "data_type"); r != nil {
		return r, nil
	}
	if r := checkOperation(dataType, "rollup"); r != nil {
		return r, nil
	}
	startDt, startErr := time.Parse(time.RFC3339, startTime)
	if startErr != nil {
		return errResult(fmt.Sprintf("Invalid start_time RFC3339: %v", startErr))
	}
	endDt, endErr := time.Parse(time.RFC3339, endTime)
	if endErr != nil {
		return errResult(fmt.Sprintf("Invalid end_time RFC3339: %v", endErr))
	}
	if !endDt.After(startDt) {
		return errResult("end_time must be after start_time")
	}
	if seconds, ok := durationSeconds(windowSize); !ok || seconds < 1 {
		return errResult("window_size must be a positive duration string of at least 1s")
	}
	maxDays := 90
	if info := FindType(dataType); info != nil {
		maxDays = info.RollupRangeDays
	}
	if endDt.Sub(startDt) > time.Duration(maxDays)*24*time.Hour {
		return errResult(fmt.Sprintf("rollup range exceeds the %d-day maximum for data type '%s'", maxDays, dataType))
	}
	if pageSize < 0 || pageSize > 10000 {
		return errResult("page_size must be between 1 and 10000")
	}

	apiURL := fmt.Sprintf("%s/dataTypes/%s/dataPoints:rollUp", baseForType(dataType), dataType)
	body := map[string]interface{}{
		"range": map[string]interface{}{
			"startTime": startTime,
			"endTime":   endTime,
		},
		"windowSize": windowSize,
	}
	if pageSize > 0 {
		body["pageSize"] = pageSize
	}
	if pageToken != "" {
		body["pageToken"] = pageToken
	}
	if dataSourceFamily != "" {
		if bad := validateDataSourceFamily(dataSourceFamily, "", ""); bad != "" {
			return errResult(bad)
		}
		body["dataSourceFamily"] = dataSourceFamily
	}

	resp, err := auth.APIPostIdempotent(apiURL, body)
	if err != nil {
		return apiErr(err.Error())
	}

	var v map[string]interface{}
	json.Unmarshal(resp, &v)
	addPaginationHint(v)
	if !raw {
		simplifyResponse(v)
	}
	return okResult(v)
}

// ─── Tool: daily_rollup_data_points ──────────────────────────────────────────

// dailyRollUpDataPointsHandler converts inclusive civil dates into Google's exclusive range and requests day-sized buckets.
func dailyRollUpDataPointsHandler(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
	auth := ctx.Value(authKey{}).(*AuthState)
	args := req.GetArguments()
	dataType, _ := args["data_type"].(string)
	startDate, _ := args["start_date"].(string)
	endDate, _ := args["end_date"].(string)
	raw, _ := args["raw"].(bool)
	dataSourceFamily, _ := args["data_source_family"].(string)

	windowSizeDays := 0
	if w, ok := args["window_size_days"].(float64); ok {
		windowSizeDays = int(w)
	}
	pageSize := 0
	if ps, ok := args["page_size"].(float64); ok {
		pageSize = int(ps)
	}
	pageToken, _ := args["page_token"].(string)

	start, err := parseCivilDate(startDate)
	if err != nil {
		return errResult(err.Error())
	}
	end, err := parseCivilDate(endDate)
	if err != nil {
		return errResult(err.Error())
	}

	if r := checkSegment(dataType, "data_type"); r != nil {
		return r, nil
	}
	if r := checkOperation(dataType, "dailyRollup"); r != nil {
		return r, nil
	}
	if !end.After(start) {
		return errResult("end_date must be after start_date")
	}
	maxDays := 90
	if info := FindType(dataType); info != nil {
		maxDays = info.RollupRangeDays
	}
	if int(end.Sub(start).Hours()/24) > maxDays {
		return errResult(fmt.Sprintf("daily rollup range exceeds the %d-day maximum for data type '%s'; split the request into chunks", maxDays, dataType))
	}
	if windowSizeDays == 0 {
		windowSizeDays = 1
	}
	if windowSizeDays < 0 {
		return errResult("window_size_days must be positive")
	}
	if pageSize == 0 {
		pageSize = maxDays
	}
	if pageSize < 0 || pageSize > maxDays {
		return errResult(fmt.Sprintf("page_size must be between 1 and the %d-day maximum for data type '%s'", maxDays, dataType))
	}
	if windowSizeDays*pageSize > maxDays {
		return errResult(fmt.Sprintf("window_size_days * page_size must not exceed %d days for data type '%s'", maxDays, dataType))
	}

	apiURL := fmt.Sprintf("%s/dataTypes/%s/dataPoints:dailyRollUp", baseForType(dataType), dataType)
	body := map[string]interface{}{
		"range": map[string]interface{}{
			"start": map[string]interface{}{"date": dateObj(start)},
			"end":   map[string]interface{}{"date": dateObj(end)},
		},
	}
	if windowSizeDays > 0 {
		body["windowSizeDays"] = windowSizeDays
	}
	if pageSize > 0 {
		body["pageSize"] = pageSize
	}
	if pageToken != "" {
		body["pageToken"] = pageToken
	}
	if dataSourceFamily != "" {
		if bad := validateDataSourceFamily(dataSourceFamily, "", ""); bad != "" {
			return errResult(bad)
		}
		body["dataSourceFamily"] = dataSourceFamily
	}

	resp, err2 := auth.APIPostIdempotent(apiURL, body)
	if err2 != nil {
		return apiErr(err2.Error())
	}

	var v map[string]interface{}
	json.Unmarshal(resp, &v)
	addPaginationHint(v)
	if !raw {
		simplifyResponse(v)
	}
	return okResult(v)
}
