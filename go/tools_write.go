package main

// Create/update MCP tool handlers, including validation of Google Health write payloads.

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/mark3labs/mcp-go/mcp"
)

// validUtcOffset validates Google's duration-style UTC offset (`0s`, signed seconds, optional fractional seconds).
func validUtcOffset(value string) bool {
	if value == "" || !strings.HasSuffix(value, "s") {
		return false
	}
	unsigned := strings.TrimSuffix(value, "s")
	unsigned = strings.TrimPrefix(strings.TrimPrefix(unsigned, "+"), "-")
	if unsigned == "" {
		return false
	}
	parts := strings.Split(unsigned, ".")
	if len(parts) > 2 || parts[0] == "" {
		return false
	}
	for _, r := range parts[0] {
		if r < '0' || r > '9' {
			return false
		}
	}
	if len(parts) == 2 {
		if parts[1] == "" || len(parts[1]) > 9 {
			return false
		}
		for _, r := range parts[1] {
			if r < '0' || r > '9' {
				return false
			}
		}
	}
	return true
}

// ─── Tool: create_data_point ─────────────────────────────────────────────────

// createDataPointHandler implements generic record creation and deliberately uses the non-idempotent POST path.
func createDataPointHandler(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
	auth := ctx.Value(authKey{}).(*AuthState)
	args := req.GetArguments()
	dataType, _ := args["data_type"].(string)
	bodyArg := args["body"]
	dryRun, _ := args["dry_run"].(bool)

	if r := checkSegment(dataType, "data_type"); r != nil {
		return r, nil
	}
	if r := checkWriteAllowed(args); r != nil {
		return r, nil
	}
	if r := checkOperation(dataType, "create"); r != nil {
		return r, nil
	}

	apiURL := fmt.Sprintf("%s/dataTypes/%s/dataPoints", baseForType(dataType), dataType)
	if dryRun {
		return okResult(map[string]interface{}{
			"dry_run": true,
			"method":  "POST",
			"url":     apiURL,
			"body":    bodyArg,
		})
	}

	resp, err := auth.APIPost(apiURL, bodyArg)
	if err != nil {
		return apiErr(err.Error())
	}
	auth.Cache.Clear()
	var v map[string]interface{}
	json.Unmarshal(resp, &v)
	return okResult(v)
}

// ─── Tool: add_weight_sample ─────────────────────────────────────────────────

// addWeightSampleHandler validates kilograms and constructs the weightGrams sample schema expected by Google Health.
func addWeightSampleHandler(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
	auth := ctx.Value(authKey{}).(*AuthState)
	args := req.GetArguments()
	weightKg, _ := args["weight_kg"].(float64)
	timestamp, _ := args["timestamp"].(string)
	utcOffset, _ := args["utc_offset"].(string)
	dryRun, _ := args["dry_run"].(bool)

	if r := checkWriteAllowed(args); r != nil {
		return r, nil
	}
	if weightKg <= 0 || weightKg > 500 {
		return errResult("weight_kg must be between 0 and 500 kg")
	}
	if timestamp != "" {
		if _, err := time.Parse(time.RFC3339, timestamp); err != nil {
			return errResult(fmt.Sprintf("Invalid timestamp RFC3339: %v", err))
		}
	} else {
		timestamp = time.Now().UTC().Format(time.RFC3339)
	}
	if utcOffset == "" {
		utcOffset = "0s"
	}
	if !validUtcOffset(utcOffset) {
		return errResult("utc_offset must be a duration string like \"0s\", \"3600s\", or \"-10800s\"")
	}
	grams := int64(math.Round(weightKg * 1000))

	body := map[string]interface{}{
		"weight": map[string]interface{}{
			"sampleTime": map[string]interface{}{
				"physicalTime": timestamp,
				"utcOffset":    utcOffset,
			},
			"weightGrams": grams,
		},
	}

	apiURL := fmt.Sprintf("%s/dataTypes/weight/dataPoints", base)
	if dryRun {
		return okResult(map[string]interface{}{"dry_run": true, "method": "POST", "url": apiURL, "body": body})
	}
	resp, err := auth.APIPost(apiURL, body)
	if err != nil {
		return apiErr(err.Error())
	}
	auth.Cache.Clear()
	var v map[string]interface{}
	json.Unmarshal(resp, &v)
	return okResult(v)
}

// ─── Tool: add_hydration_log ─────────────────────────────────────────────────

// addHydrationLogHandler validates civil timestamps/offsets and constructs a hydration interval record.
func addHydrationLogHandler(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
	auth := ctx.Value(authKey{}).(*AuthState)
	args := req.GetArguments()
	startTime, _ := args["start_time"].(string)
	endTime, _ := args["end_time"].(string)
	utcOffset, _ := args["utc_offset"].(string)
	dryRun, _ := args["dry_run"].(bool)
	amountMilliliters, _ := args["amount_milliliters"].(float64)

	if r := checkWriteAllowed(args); r != nil {
		return r, nil
	}
	if math.IsNaN(amountMilliliters) || math.IsInf(amountMilliliters, 0) || amountMilliliters < 0 || amountMilliliters > 100000 {
		return errResult("amount_milliliters must be a finite number between 0 and 100000")
	}
	if startTime != "" {
		if _, err := time.Parse(time.RFC3339, startTime); err != nil {
			return errResult(fmt.Sprintf("Invalid start_time RFC3339: %v", err))
		}
	} else {
		startTime = time.Now().UTC().Format(time.RFC3339)
	}
	if endTime != "" {
		if _, err := time.Parse(time.RFC3339, endTime); err != nil {
			return errResult(fmt.Sprintf("Invalid end_time RFC3339: %v", err))
		}
	} else {
		endTime = startTime
	}
	if startTime == endTime {
		if t, err := time.Parse(time.RFC3339, startTime); err == nil {
			endTime = t.Add(60 * time.Second).Format(time.RFC3339)
		}
	}
	startDt, err := time.Parse(time.RFC3339, startTime)
	if err != nil {
		return errResult(fmt.Sprintf("Invalid start_time RFC3339: %v", err))
	}
	endDt, err := time.Parse(time.RFC3339, endTime)
	if err != nil {
		return errResult(fmt.Sprintf("Invalid end_time RFC3339: %v", err))
	}
	if !startDt.Before(endDt) {
		return errResult("end_time must be after start_time")
	}
	if utcOffset == "" {
		utcOffset = "0s"
	}
	if !validUtcOffset(utcOffset) {
		return errResult("utc_offset must be a duration string like \"0s\", \"3600s\", or \"-10800s\"")
	}

	body := map[string]interface{}{
		"hydrationLog": map[string]interface{}{
			"amountConsumed": map[string]interface{}{"milliliters": amountMilliliters},
			"interval": map[string]interface{}{
				"startTime":      startTime,
				"startUtcOffset": utcOffset,
				"endTime":        endTime,
				"endUtcOffset":   utcOffset,
			},
		},
	}

	apiURL := fmt.Sprintf("%s/dataTypes/hydration-log/dataPoints", base)
	if dryRun {
		return okResult(map[string]interface{}{"dry_run": true, "method": "POST", "url": apiURL, "body": body})
	}
	resp, err := auth.APIPost(apiURL, body)
	if err != nil {
		return apiErr(err.Error())
	}
	auth.Cache.Clear()
	var v map[string]interface{}
	json.Unmarshal(resp, &v)
	return okResult(v)
}

// ─── Tool: add_sleep_session ─────────────────────────────────────────────────

// addSleepSessionHandler validates start/end ordering and writes a sleep interval with civil-time metadata.
func addSleepSessionHandler(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
	auth := ctx.Value(authKey{}).(*AuthState)
	args := req.GetArguments()
	startTime, _ := args["start_time"].(string)
	endTime, _ := args["end_time"].(string)
	utcOffset, _ := args["utc_offset"].(string)
	dryRun, _ := args["dry_run"].(bool)

	if r := checkWriteAllowed(args); r != nil {
		return r, nil
	}
	startDt, err := time.Parse(time.RFC3339, startTime)
	if err != nil {
		return errResult(fmt.Sprintf("Invalid start_time RFC3339: %v", err))
	}
	endDt, err := time.Parse(time.RFC3339, endTime)
	if err != nil {
		return errResult(fmt.Sprintf("Invalid end_time RFC3339: %v", err))
	}
	if !startDt.Before(endDt) {
		return errResult("end_time must be after start_time")
	}
	if utcOffset == "" {
		utcOffset = "0s"
	}
	if !validUtcOffset(utcOffset) {
		return errResult("utc_offset must be a duration string like \"0s\", \"3600s\", or \"-10800s\"")
	}

	body := map[string]interface{}{
		"sleep": map[string]interface{}{
			"interval": map[string]interface{}{
				"startTime":      startTime,
				"startUtcOffset": utcOffset,
				"endTime":        endTime,
				"endUtcOffset":   utcOffset,
			},
		},
	}

	apiURL := fmt.Sprintf("%s/dataTypes/sleep/dataPoints", base)
	if dryRun {
		return okResult(map[string]interface{}{"dry_run": true, "method": "POST", "url": apiURL, "body": body})
	}
	resp, err2 := auth.APIPost(apiURL, body)
	if err2 != nil {
		return apiErr(err2.Error())
	}
	auth.Cache.Clear()
	var v map[string]interface{}
	json.Unmarshal(resp, &v)
	return okResult(v)
}

// ─── Tool: add_exercise_session ──────────────────────────────────────────────

// addExerciseSessionHandler validates exercise type, time ordering, and UTC offsets before creating a session.
func exerciseDisplayName(exerciseType string) string {
	parts := strings.Split(exerciseType, "_")
	for i, part := range parts {
		if part == "" {
			continue
		}
		part = strings.ToLower(part)
		parts[i] = strings.ToUpper(part[:1]) + part[1:]
	}
	return strings.Join(parts, " ")
}

func addExerciseSessionHandler(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
	auth := ctx.Value(authKey{}).(*AuthState)
	args := req.GetArguments()
	exerciseType, _ := args["exercise_type"].(string)
	startTime, _ := args["start_time"].(string)
	endTime, _ := args["end_time"].(string)
	utcOffset, _ := args["utc_offset"].(string)
	dryRun, _ := args["dry_run"].(bool)

	if r := checkWriteAllowed(args); r != nil {
		return r, nil
	}
	startDt, err := time.Parse(time.RFC3339, startTime)
	if err != nil {
		return errResult(fmt.Sprintf("Invalid start_time RFC3339: %v", err))
	}
	endDt, err := time.Parse(time.RFC3339, endTime)
	if err != nil {
		return errResult(fmt.Sprintf("Invalid end_time RFC3339: %v", err))
	}
	if !startDt.Before(endDt) {
		return errResult("end_time must be after start_time")
	}
	if utcOffset == "" {
		utcOffset = "0s"
	}
	if !validUtcOffset(utcOffset) {
		return errResult("utc_offset must be a duration string like \"0s\", \"3600s\", or \"-10800s\"")
	}

	if raw, present := args["metrics_summary"]; present {
		if _, ok := raw.(map[string]interface{}); !ok {
			return errResult("metrics_summary must be a complete MetricsSummary JSON object")
		}
	}
	upperExerciseType := strings.ToUpper(exerciseType)
	displayName, _ := args["display_name"].(string)
	if displayName == "" {
		displayName = exerciseDisplayName(upperExerciseType)
	}
	metricsSummary := map[string]interface{}{}
	if raw, present := args["metrics_summary"].(map[string]interface{}); present {
		metricsSummary = raw
	}
	body := map[string]interface{}{
		"exercise": map[string]interface{}{
			"exerciseType":   upperExerciseType,
			"displayName":    displayName,
			"metricsSummary": metricsSummary,
			"interval": map[string]interface{}{
				"startTime":      startTime,
				"startUtcOffset": utcOffset,
				"endTime":        endTime,
				"endUtcOffset":   utcOffset,
			},
		},
	}

	apiURL := fmt.Sprintf("%s/dataTypes/exercise/dataPoints", base)
	if dryRun {
		return okResult(map[string]interface{}{"dry_run": true, "method": "POST", "url": apiURL, "body": body})
	}
	resp, err2 := auth.APIPost(apiURL, body)
	if err2 != nil {
		return apiErr(err2.Error())
	}
	auth.Cache.Clear()
	var v map[string]interface{}
	json.Unmarshal(resp, &v)
	return okResult(v)
}

// ─── Tool: add_nutrition_log ─────────────────────────────────────────────────

// addNutritionLogHandler validates meal type and civil-time fields before writing a nutrition event.
func addNutritionLogHandler(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
	auth := ctx.Value(authKey{}).(*AuthState)
	args := req.GetArguments()
	mealType, _ := args["meal_type"].(string)
	startTime, _ := args["start_time"].(string)
	endTime, _ := args["end_time"].(string)
	utcOffset, _ := args["utc_offset"].(string)
	dryRun, _ := args["dry_run"].(bool)
	foodDisplayName, _ := args["food_display_name"].(string)
	food, _ := args["food"].(string)

	if r := checkWriteAllowed(args); r != nil {
		return r, nil
	}
	validMeals := map[string]bool{"BREAKFAST": true, "LUNCH": true, "DINNER": true, "SNACK": true}
	if !validMeals[strings.ToUpper(mealType)] {
		return errResult("meal_type must be one of: BREAKFAST, LUNCH, DINNER, SNACK")
	}
	if food == "" && foodDisplayName == "" {
		return errResult("either food or food_display_name is required for a nutrition log")
	}
	quantityArgs := []struct {
		key  string
		name string
	}{
		{"energy_kcal", "energy_kcal"},
		{"energy_from_fat_kcal", "energy_from_fat_kcal"},
		{"total_carbohydrate_grams", "total_carbohydrate_grams"},
		{"total_fat_grams", "total_fat_grams"},
	}
	quantities := map[string]float64{}
	for _, item := range quantityArgs {
		if raw, present := args[item.key]; present {
			value, ok := raw.(float64)
			if !ok {
				return errResult(item.name + " must be a finite number between 0 and 100000")
			}
			if bad := validateQuantity(value, item.name); bad != "" {
				return errResult(bad)
			}
			quantities[item.key] = value
		}
	}
	if raw, present := args["nutrients"]; present {
		if bad := validateNutrients(raw); bad != "" {
			return errResult(bad)
		}
	}
	if raw, present := args["serving"]; present {
		serving, ok := raw.(map[string]interface{})
		if !ok {
			return errResult("serving must be a complete FoodServing JSON object")
		}
		unit, ok := serving["foodMeasurementUnit"].(string)
		if !ok || unit == "" {
			return errResult("serving.foodMeasurementUnit must be a non-empty string")
		}
	}
	if startTime != "" {
		if _, err := time.Parse(time.RFC3339, startTime); err != nil {
			return errResult(fmt.Sprintf("Invalid start_time RFC3339: %v", err))
		}
	} else {
		startTime = time.Now().UTC().Format(time.RFC3339)
	}
	if endTime != "" {
		if _, err := time.Parse(time.RFC3339, endTime); err != nil {
			return errResult(fmt.Sprintf("Invalid end_time RFC3339: %v", err))
		}
	} else {
		endTime = startTime
	}
	if startTime == endTime {
		if t, err := time.Parse(time.RFC3339, startTime); err == nil {
			endTime = t.Add(30 * time.Minute).Format(time.RFC3339)
		}
	}
	startDt, err := time.Parse(time.RFC3339, startTime)
	if err != nil {
		return errResult(fmt.Sprintf("Invalid start_time RFC3339: %v", err))
	}
	endDt, err := time.Parse(time.RFC3339, endTime)
	if err != nil {
		return errResult(fmt.Sprintf("Invalid end_time RFC3339: %v", err))
	}
	if !startDt.Before(endDt) {
		return errResult("end_time must be after start_time")
	}
	if utcOffset == "" {
		utcOffset = "0s"
	}
	if !validUtcOffset(utcOffset) {
		return errResult("utc_offset must be a duration string like \"0s\", \"3600s\", or \"-10800s\"")
	}

	nutritionLog := map[string]interface{}{
		"mealType": strings.ToUpper(mealType),
		"interval": map[string]interface{}{
			"startTime":      startTime,
			"startUtcOffset": utcOffset,
			"endTime":        endTime,
			"endUtcOffset":   utcOffset,
		},
	}
	if foodDisplayName != "" {
		nutritionLog["foodDisplayName"] = foodDisplayName
	}
	if food != "" {
		nutritionLog["food"] = food
	}
	if value, ok := quantities["energy_kcal"]; ok {
		nutritionLog["energy"] = map[string]interface{}{"kcal": value}
	}
	if value, ok := quantities["energy_from_fat_kcal"]; ok {
		nutritionLog["energyFromFat"] = map[string]interface{}{"kcal": value}
	}
	if value, ok := quantities["total_carbohydrate_grams"]; ok {
		nutritionLog["totalCarbohydrate"] = map[string]interface{}{"grams": value}
	}
	if value, ok := quantities["total_fat_grams"]; ok {
		nutritionLog["totalFat"] = map[string]interface{}{"grams": value}
	}
	if value, present := args["nutrients"]; present {
		nutritionLog["nutrients"] = value
	}
	if serving, present := args["serving"]; present {
		nutritionLog["serving"] = serving
	}
	body := map[string]interface{}{"nutritionLog": nutritionLog}

	apiURL := fmt.Sprintf("%s/dataTypes/nutrition-log/dataPoints", base)
	if dryRun {
		return okResult(map[string]interface{}{"dry_run": true, "method": "POST", "url": apiURL, "body": body})
	}
	resp, err := auth.APIPost(apiURL, body)
	if err != nil {
		return apiErr(err.Error())
	}
	auth.Cache.Clear()
	var v map[string]interface{}
	json.Unmarshal(resp, &v)
	return okResult(v)
}

// ─── Tool: patch_data_point ──────────────────────────────────────────────────

// patchDataPointHandler validates the target resource and performs an idempotent PATCH with a fixed payload.
func patchDataPointHandler(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
	auth := ctx.Value(authKey{}).(*AuthState)
	args := req.GetArguments()
	dataType, _ := args["data_type"].(string)
	dataPointID, _ := args["data_point_id"].(string)
	bodyArg := args["body"]

	if r := checkSegment(dataType, "data_type"); r != nil {
		return r, nil
	}
	if r := checkPointID(dataPointID); r != nil {
		return r, nil
	}
	if r := checkWriteAllowed(args); r != nil {
		return r, nil
	}
	if r := checkOperation(dataType, "update"); r != nil {
		return r, nil
	}

	var apiURL string
	if strings.HasPrefix(dataPointID, "users/") {
		apiURL = fmt.Sprintf("https://health.googleapis.com/%s/%s", APIVersionForType(dataType), dataPointID)
	} else {
		apiURL = fmt.Sprintf("%s/dataTypes/%s/dataPoints/%s", baseForType(dataType), dataType, dataPointID)
	}

	if dryRun, _ := args["dry_run"].(bool); dryRun {
		return okResult(map[string]interface{}{"dry_run": true, "method": "PATCH", "url": apiURL, "body": bodyArg})
	}
	resp, err := auth.APIPatch(apiURL, bodyArg)
	if err != nil {
		return apiErr(err.Error())
	}
	auth.Cache.Clear()
	var v map[string]interface{}
	json.Unmarshal(resp, &v)
	return okResult(v)
}
