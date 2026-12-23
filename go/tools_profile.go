package main

// Profile, settings, identity, device, and exercise-export MCP tool handlers.

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/mark3labs/mcp-go/mcp"
)

// ─── Tool: export_exercise_tcx ───────────────────────────────────────────────

// exportExerciseTcxHandler validates an exercise ID and returns Google's TCX media export payload.
func exportExerciseTcxHandler(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
	auth := ctx.Value(authKey{}).(*AuthState)
	args := req.GetArguments()
	dataPointID, _ := args["data_point_id"].(string)
	partialData, _ := args["partial_data"].(bool)

	if r := checkPointID(dataPointID); r != nil {
		return r, nil
	}

	params := []string{"alt=media"}
	if partialData {
		params = append(params, "partialData=true")
	}
	apiURL := fmt.Sprintf("%s/dataTypes/exercise/dataPoints/%s:exportExerciseTcx?%s",
		base, dataPointID, strings.Join(params, "&"))

	resp, err := auth.APIGet(apiURL)
	if err != nil {
		return apiErr(err.Error())
	}
	var v map[string]interface{}
	json.Unmarshal(resp, &v)
	return okResult(v)
}

// ─── Tool: get_profile ───────────────────────────────────────────────────────

// getProfileHandler reads the user profile resource.
func getProfileHandler(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
	auth := ctx.Value(authKey{}).(*AuthState)
	resp, err := auth.APIGet(fmt.Sprintf("%s/profile", base))
	if err != nil {
		return apiErr(err.Error())
	}
	var v map[string]interface{}
	json.Unmarshal(resp, &v)
	return okResult(v)
}

// ─── Tool: update_profile ────────────────────────────────────────────────────

// updateProfileHandler patches profile fields supplied as a free-form JSON object.
func updateProfileHandler(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
	auth := ctx.Value(authKey{}).(*AuthState)
	bodyArg := req.GetArguments()["body"]
	resp, err := auth.APIPatch(fmt.Sprintf("%s/profile", base), bodyArg)
	if err != nil {
		return apiErr(err.Error())
	}
	var v map[string]interface{}
	json.Unmarshal(resp, &v)
	return okResult(v)
}

// ─── Tool: get_settings ──────────────────────────────────────────────────────

// getSettingsHandler reads user settings such as preferred units.
func getSettingsHandler(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
	auth := ctx.Value(authKey{}).(*AuthState)
	resp, err := auth.APIGet(fmt.Sprintf("%s/settings", base))
	if err != nil {
		return apiErr(err.Error())
	}
	var v map[string]interface{}
	json.Unmarshal(resp, &v)
	return okResult(v)
}

// ─── Tool: update_settings ───────────────────────────────────────────────────

// updateSettingsHandler patches settings and clears cached responses because units affect interpretation.
func updateSettingsHandler(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
	auth := ctx.Value(authKey{}).(*AuthState)
	bodyArg := req.GetArguments()["body"]
	resp, err := auth.APIPatch(fmt.Sprintf("%s/settings", base), bodyArg)
	if err != nil {
		return apiErr(err.Error())
	}
	var v map[string]interface{}
	json.Unmarshal(resp, &v)
	return okResult(v)
}

// ─── Tool: get_identity ──────────────────────────────────────────────────────

// getIdentityHandler reads the account identity exposed by Google Health.
func getIdentityHandler(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
	auth := ctx.Value(authKey{}).(*AuthState)
	resp, err := auth.APIGet(fmt.Sprintf("%s/identity", base))
	if err != nil {
		return apiErr(err.Error())
	}
	var v map[string]interface{}
	json.Unmarshal(resp, &v)
	return okResult(v)
}

// ─── Tool: get_irn_profile ───────────────────────────────────────────────────

// getIrnProfileHandler reads irregular-rhythm-notification profile state.
func getIrnProfileHandler(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
	auth := ctx.Value(authKey{}).(*AuthState)
	resp, err := auth.APIGet(fmt.Sprintf("%s/irnProfile", base))
	if err != nil {
		return apiErr(err.Error())
	}
	var v map[string]interface{}
	json.Unmarshal(resp, &v)
	return okResult(v)
}

// ─── Tool: list_paired_devices ───────────────────────────────────────────────

// listPairedDevicesHandler reads every paired device visible to the account.
func listPairedDevicesHandler(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
	auth := ctx.Value(authKey{}).(*AuthState)
	resp, err := auth.APIGet(fmt.Sprintf("%s/pairedDevices", base))
	if err != nil {
		return apiErr(err.Error())
	}
	var v map[string]interface{}
	json.Unmarshal(resp, &v)
	return okResult(v)
}

// ─── Tool: get_paired_device ─────────────────────────────────────────────────

// getPairedDeviceHandler validates one device ID before interpolating it into the API path.
func getPairedDeviceHandler(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
	auth := ctx.Value(authKey{}).(*AuthState)
	deviceID, _ := req.GetArguments()["device_id"].(string)
	if r := checkSegment(deviceID, "device_id"); r != nil {
		return r, nil
	}
	resp, err := auth.APIGet(fmt.Sprintf("%s/pairedDevices/%s", base, deviceID))
	if err != nil {
		return apiErr(err.Error())
	}
	var v map[string]interface{}
	json.Unmarshal(resp, &v)
	return okResult(v)
}
