package main

// Canonical Go copy of the 50-type Google Health registry; keep it byte-for-byte semantically aligned with src/types.rs.

import "strings"

// TimeField indicates which time field a data type is filtered on (AIP-160 filters).
type TimeField string

const (
	TimeFieldIntervalStart      TimeField = "interval_start"
	TimeFieldIntervalCivilStart TimeField = "interval_civil_start"
	TimeFieldIntervalEnd        TimeField = "interval_end"
	TimeFieldSamplePhysical     TimeField = "sample_physical"
	TimeFieldSampleCivil        TimeField = "sample_civil"
	TimeFieldDaily              TimeField = "daily"
	TimeFieldNone               TimeField = "none"
)

// Label returns a human-readable label for the time field.
func (tf TimeField) Label() string {
	switch tf {
	case TimeFieldIntervalStart:
		return "interval.start_time (RFC3339)"
	case TimeFieldIntervalCivilStart:
		return "interval.civil_start_time (date)"
	case TimeFieldIntervalEnd:
		return "interval.end_time / civil_end_time"
	case TimeFieldSamplePhysical:
		return "sample_time.physical_time (RFC3339)"
	case TimeFieldSampleCivil:
		return "sample_time.civil_time (date)"
	case TimeFieldDaily:
		return "date (YYYY-MM-DD)"
	case TimeFieldNone:
		return "none (no time filter)"
	default:
		return "unknown"
	}
}

// FilterPath builds the concrete filter field path for a snake_case type name.
// Returns empty string for reference catalogs that take no time filter.
func (tf TimeField) FilterPath(snakeType string) string {
	var suffix string
	switch tf {
	case TimeFieldIntervalStart:
		suffix = "interval.start_time"
	case TimeFieldIntervalCivilStart:
		suffix = "interval.civil_start_time"
	case TimeFieldIntervalEnd:
		suffix = "interval.end_time"
	case TimeFieldSamplePhysical:
		suffix = "sample_time.physical_time"
	case TimeFieldSampleCivil:
		suffix = "sample_time.civil_time"
	case TimeFieldDaily:
		suffix = "date"
	case TimeFieldNone:
		return ""
	default:
		return ""
	}
	return snakeType + "." + suffix
}

// DataTypeInfo holds full metadata for a single Google Health API v4/v4beta data type.
type DataTypeInfo struct {
	ID              string    `json:"id"`
	FilterName      string    `json:"filter_name"`
	Category        string    `json:"category"`
	APIVersion      string    `json:"api_version"`
	RecordType      string    `json:"record_type"`
	Operations      []string  `json:"operations"`
	Scopes          []string  `json:"scopes"`
	Listable        bool      `json:"listable"`
	Rollup          bool      `json:"rollup"`
	DailyRollup     bool      `json:"daily_rollup"`
	Writable        bool      `json:"writable"`
	Reconcilable    bool      `json:"reconcilable"`
	TimeField       TimeField `json:"time_field"`
	PageCap         int       `json:"page_cap"`
	RollupRangeDays int       `json:"rollup_range_days"`
	Description     string    `json:"description"`
	KeyFields       []string  `json:"key_fields"`
	Gotchas         []string  `json:"gotchas"`
}

// DataTypes is the canonical registry of supported Google Health data types.
var DataTypes = []DataTypeInfo{
	{
		ID: "steps", FilterName: "steps", Category: "activity",
		APIVersion: "v4", RecordType: "interval",
		Operations: []string{"list", "reconcile", "rollup", "dailyRollup"}, Scopes: []string{".activity_and_fitness.readonly"},
		Listable: true, Rollup: true, DailyRollup: true, Writable: false, Reconcilable: true,
		TimeField: TimeFieldIntervalStart, PageCap: 10000, RollupRangeDays: 90,
		Description: "Step counts over time intervals.",
		KeyFields:   []string{"count", "countSum"},
		Gotchas:     []string{"list returns intervals WITHOUT values; use dailyRollUp for totals"},
	},
	{
		ID: "active-energy-burned", FilterName: "active_energy_burned", Category: "activity",
		APIVersion: "v4", RecordType: "interval",
		Operations: []string{"list", "reconcile", "rollup", "dailyRollup"}, Scopes: []string{".activity_and_fitness.readonly"},
		Listable: true, Rollup: true, DailyRollup: true, Writable: false, Reconcilable: true,
		TimeField: TimeFieldIntervalStart, PageCap: 10000, RollupRangeDays: 90,
		Description: "Active (exercise) calories burned over intervals.",
		KeyFields:   []string{"kcal", "kcalSum"},
		Gotchas:     []string{"list returns intervals WITHOUT values; use rollUp/dailyRollUp for kcalSum"},
	},
	{
		ID: "distance", FilterName: "distance", Category: "activity",
		APIVersion: "v4", RecordType: "interval",
		Operations: []string{"list", "reconcile", "rollup", "dailyRollup"}, Scopes: []string{".activity_and_fitness.readonly"},
		Listable: true, Rollup: true, DailyRollup: true, Writable: false, Reconcilable: true,
		TimeField: TimeFieldIntervalStart, PageCap: 10000, RollupRangeDays: 90,
		Description: "Distance travelled over intervals (millimeters).",
		KeyFields:   []string{"millimeters", "millimetersSum"},
		Gotchas:     []string{"values are in millimeters; divide by 1_000_000 for km"},
	},
	{
		ID: "active-minutes", FilterName: "active_minutes", Category: "activity",
		APIVersion: "v4", RecordType: "interval",
		Operations: []string{"list", "reconcile", "rollup", "dailyRollup"}, Scopes: []string{".activity_and_fitness.readonly"},
		Listable: true, Rollup: true, DailyRollup: true, Writable: false, Reconcilable: true,
		TimeField: TimeFieldIntervalStart, PageCap: 10000, RollupRangeDays: 14,
		Description: "Active minutes bucketed by activity level.",
		KeyFields:   []string{"activeMinutesByActivityLevel", "activeMinutesRollupByActivityLevel"},
		Gotchas:     []string{"14-day rollup range limit"},
	},
	{
		ID: "active-zone-minutes", FilterName: "active_zone_minutes", Category: "activity",
		APIVersion: "v4", RecordType: "interval",
		Operations: []string{"list", "reconcile", "rollup", "dailyRollup"}, Scopes: []string{".activity_and_fitness.readonly"},
		Listable: true, Rollup: true, DailyRollup: true, Writable: false, Reconcilable: true,
		TimeField: TimeFieldIntervalStart, PageCap: 10000, RollupRangeDays: 90,
		Description: "Minutes spent in fat-burn / cardio / peak heart-rate zones.",
		KeyFields:   []string{"activeZoneMinutes", "heartRateZone", "sumInFatBurnHeartZone", "sumInCardioHeartZone", "sumInPeakHeartZone"},
		Gotchas:     []string{},
	},
	{
		ID: "activity-level", FilterName: "activity_level", Category: "activity",
		APIVersion: "v4", RecordType: "interval",
		Operations: []string{"list", "reconcile"}, Scopes: []string{".activity_and_fitness.readonly"},
		Listable: true, Rollup: false, DailyRollup: false, Writable: false, Reconcilable: true,
		TimeField: TimeFieldIntervalStart, PageCap: 10000, RollupRangeDays: 90,
		Description: "Discrete activity-level segments (still, walking, running, ...).",
		KeyFields:   []string{"activityLevelType"},
		Gotchas:     []string{"no rollUp/dailyRollUp support"},
	},
	{
		ID: "altitude", FilterName: "altitude", Category: "activity",
		APIVersion: "v4", RecordType: "interval",
		Operations: []string{"list", "reconcile", "rollup", "dailyRollup"}, Scopes: []string{".activity_and_fitness.readonly"},
		Listable: true, Rollup: true, DailyRollup: true, Writable: false, Reconcilable: true,
		TimeField: TimeFieldIntervalStart, PageCap: 10000, RollupRangeDays: 90,
		Description: "Altitude readings over intervals (meters).",
		KeyFields:   []string{"gainMillimeters", "millimetersAvg", "millimetersMax", "millimetersMin"},
		Gotchas:     []string{},
	},
	{
		ID: "sedentary-period", FilterName: "sedentary_period", Category: "activity",
		APIVersion: "v4", RecordType: "interval",
		Operations: []string{"list", "reconcile", "rollup", "dailyRollup"}, Scopes: []string{".activity_and_fitness.readonly"},
		Listable: true, Rollup: true, DailyRollup: true, Writable: false, Reconcilable: true,
		TimeField: TimeFieldIntervalStart, PageCap: 10000, RollupRangeDays: 90,
		Description: "Continuous sedentary (inactive) periods.",
		KeyFields:   []string{"interval"},
		Gotchas:     []string{},
	},
	{
		ID: "swim-lengths-data", FilterName: "swim_lengths_data", Category: "activity",
		APIVersion: "v4", RecordType: "interval",
		Operations: []string{"list", "reconcile", "rollup", "dailyRollup"}, Scopes: []string{".activity_and_fitness.readonly"},
		Listable: true, Rollup: true, DailyRollup: true, Writable: false, Reconcilable: true,
		TimeField: TimeFieldIntervalStart, PageCap: 10000, RollupRangeDays: 90,
		Description: "Swim pool-length counts per interval.",
		KeyFields:   []string{"strokeCount", "swimStrokeType", "swimLengthsSum"},
		Gotchas:     []string{},
	},
	{
		ID: "time-in-heart-rate-zone", FilterName: "time_in_heart_rate_zone", Category: "activity",
		APIVersion: "v4", RecordType: "interval",
		Operations: []string{"list", "reconcile", "rollup", "dailyRollup"}, Scopes: []string{".activity_and_fitness.readonly"},
		Listable: true, Rollup: true, DailyRollup: true, Writable: false, Reconcilable: true,
		TimeField: TimeFieldIntervalStart, PageCap: 10000, RollupRangeDays: 90,
		Description: "Time spent in each heart-rate zone.",
		KeyFields:   []string{"heartRateZoneType", "timeInHeartRateZone"},
		Gotchas:     []string{},
	},
	{
		ID: "heart-rate", FilterName: "heart_rate", Category: "cardiac",
		APIVersion: "v4", RecordType: "sample",
		Operations: []string{"list", "reconcile", "rollup", "dailyRollup"}, Scopes: []string{".health_metrics_and_measurements.readonly"},
		Listable: true, Rollup: true, DailyRollup: true, Writable: false, Reconcilable: true,
		TimeField: TimeFieldSamplePhysical, PageCap: 10000, RollupRangeDays: 14,
		Description: "Instantaneous heart-rate samples (BPM).",
		KeyFields:   []string{"beatsPerMinute", "beatsPerMinuteAvg", "beatsPerMinuteMax", "beatsPerMinuteMin"},
		Gotchas:     []string{"14-day rollup range limit"},
	},
	{
		ID: "heart-rate-notification", FilterName: "heart_rate_notification", Category: "cardiac",
		APIVersion: "v4beta", RecordType: "interval",
		Operations: []string{"list", "get"}, Scopes: []string{".health_metrics_and_measurements.readonly"},
		Listable: true, Rollup: false, DailyRollup: false, Writable: false, Reconcilable: false,
		TimeField: TimeFieldIntervalStart, PageCap: 10000, RollupRangeDays: 90,
		Description: "High or low heart-rate notification episodes.",
		KeyFields:   []string{"notificationType", "triggerValueBeatsPerMinute", "thresholdBeatsPerMinute"},
		Gotchas:     []string{"v4beta endpoint required", "read-only notification events"},
	},
	{
		ID: "weight", FilterName: "weight", Category: "body",
		APIVersion: "v4", RecordType: "sample",
		Operations: []string{"list", "get", "reconcile", "rollup", "dailyRollup", "create", "update", "batchDelete"}, Scopes: []string{".health_metrics_and_measurements.readonly", ".health_metrics_and_measurements.writeonly"},
		Listable: true, Rollup: true, DailyRollup: true, Writable: true, Reconcilable: true,
		TimeField: TimeFieldSamplePhysical, PageCap: 10000, RollupRangeDays: 90,
		Description: "Body weight samples (weightGrams; grams).",
		KeyFields:   []string{"weightGrams"},
		Gotchas:     []string{"writable via add_weight_sample"},
	},
	{
		ID: "height", FilterName: "height", Category: "body",
		APIVersion: "v4", RecordType: "sample",
		Operations: []string{"list", "get", "reconcile", "create", "update", "batchDelete"}, Scopes: []string{".health_metrics_and_measurements.readonly", ".health_metrics_and_measurements.writeonly"},
		Listable: true, Rollup: false, DailyRollup: false, Writable: true, Reconcilable: true,
		TimeField: TimeFieldSamplePhysical, PageCap: 10000, RollupRangeDays: 90,
		Description: "Body height samples (heightMillimeters; millimeters).",
		KeyFields:   []string{"heightMillimeters"},
		Gotchas:     []string{"no rollUp support; one summary per eligible sleep session; sample timestamp equals endTime, so use an upper bound strictly after endTime", "writable via create/update/batchDelete"},
	},
	{
		ID: "body-fat", FilterName: "body_fat", Category: "body",
		APIVersion: "v4", RecordType: "sample",
		Operations: []string{"list", "get", "reconcile", "rollup", "dailyRollup", "create", "update", "batchDelete"}, Scopes: []string{".health_metrics_and_measurements.readonly", ".health_metrics_and_measurements.writeonly"},
		Listable: true, Rollup: true, DailyRollup: true, Writable: true, Reconcilable: true,
		TimeField: TimeFieldSamplePhysical, PageCap: 10000, RollupRangeDays: 90,
		Description: "Body fat percentage samples.",
		KeyFields:   []string{"percentage"},
		Gotchas:     []string{"writable via create/update/batchDelete"},
	},
	{
		ID: "blood-glucose", FilterName: "blood_glucose", Category: "nutrition",
		APIVersion: "v4", RecordType: "sample",
		Operations: []string{"list", "get", "reconcile", "rollup", "dailyRollup"}, Scopes: []string{".health_metrics_and_measurements.readonly"},
		Listable: true, Rollup: true, DailyRollup: true, Writable: false, Reconcilable: true,
		TimeField: TimeFieldSamplePhysical, PageCap: 10000, RollupRangeDays: 90,
		Description: "Blood glucose samples (mg/dL), with measurement timing/source context.",
		KeyFields:   []string{"bloodGlucoseMilligramsPerDeciliter", "measurementTiming", "specimen", "measurementSource", "mealType"},
		Gotchas:     []string{"unit depends on user settings"},
	},
	{
		ID: "core-body-temperature", FilterName: "core_body_temperature", Category: "temperature",
		APIVersion: "v4", RecordType: "sample",
		Operations: []string{"list", "get", "reconcile", "rollup", "dailyRollup"}, Scopes: []string{".health_metrics_and_measurements.readonly"},
		Listable: true, Rollup: true, DailyRollup: true, Writable: false, Reconcilable: true,
		TimeField: TimeFieldSamplePhysical, PageCap: 10000, RollupRangeDays: 90,
		Description: "Core body temperature samples (temperatureCelsius).",
		KeyFields:   []string{"temperatureCelsius", "measurementLocation"},
		Gotchas:     []string{},
	},
	{
		ID: "skin-temperature-sensors", FilterName: "skin_temperature_sensors", Category: "temperature",
		APIVersion: "v4beta", RecordType: "sample",
		Operations: []string{"list"}, Scopes: []string{".health_metrics_and_measurements.readonly"},
		Listable: true, Rollup: false, DailyRollup: false, Writable: false, Reconcilable: false,
		TimeField: TimeFieldSamplePhysical, PageCap: 10000, RollupRangeDays: 90,
		Description: "Multi-sensor skin temperature readings.",
		KeyFields:   []string{"sensorData"},
		Gotchas:     []string{"v4beta endpoint required", "list-only beta data type"},
	},
	{
		ID: "heart-rate-variability", FilterName: "heart_rate_variability", Category: "cardiac",
		APIVersion: "v4", RecordType: "sample",
		Operations: []string{"list", "reconcile"}, Scopes: []string{".health_metrics_and_measurements.readonly"},
		Listable: true, Rollup: false, DailyRollup: false, Writable: false, Reconcilable: true,
		TimeField: TimeFieldSamplePhysical, PageCap: 10000, RollupRangeDays: 90,
		Description: "HRV (RMSSD) samples in milliseconds.",
		KeyFields:   []string{"rootMeanSquareOfSuccessiveDifferencesMilliseconds", "standardDeviationMilliseconds"},
		Gotchas:     []string{"no rollUp support; use daily-heart-rate-variability for daily aggregates; Fitbit/Pixel Watch 5-minute samples require eligible sleep sessions of at least 3 hours"},
	},
	{
		ID: "oxygen-saturation", FilterName: "oxygen_saturation", Category: "oxygen",
		APIVersion: "v4", RecordType: "sample",
		Operations: []string{"list", "reconcile"}, Scopes: []string{".health_metrics_and_measurements.readonly"},
		Listable: true, Rollup: false, DailyRollup: false, Writable: false, Reconcilable: true,
		TimeField: TimeFieldSamplePhysical, PageCap: 10000, RollupRangeDays: 90,
		Description: "Blood oxygen saturation (SpO2) samples, percentage.",
		KeyFields:   []string{"percentage"},
		Gotchas:     []string{"no rollUp support; use daily-oxygen-saturation for daily aggregates; minute-level samples are validated and can be sparse"},
	},
	{
		ID: "respiratory-rate-sleep-summary", FilterName: "respiratory_rate_sleep_summary", Category: "respiratory",
		APIVersion: "v4", RecordType: "sample",
		Operations: []string{"list", "reconcile"}, Scopes: []string{".health_metrics_and_measurements.readonly"},
		Listable: true, Rollup: false, DailyRollup: false, Writable: false, Reconcilable: true,
		TimeField: TimeFieldSamplePhysical, PageCap: 10000, RollupRangeDays: 90,
		Description: "Per-sleep-stage respiratory rate summary (breaths/min).",
		KeyFields:   []string{"deepSleepStats", "lightSleepStats", "remSleepStats", "fullSleepStats"},
		Gotchas:     []string{"no rollUp support"},
	},
	{
		ID: "vo2-max", FilterName: "vo2_max", Category: "activity",
		APIVersion: "v4", RecordType: "sample",
		Operations: []string{"list", "reconcile"}, Scopes: []string{".activity_and_fitness.readonly"},
		Listable: true, Rollup: false, DailyRollup: false, Writable: false, Reconcilable: true,
		TimeField: TimeFieldSamplePhysical, PageCap: 10000, RollupRangeDays: 90,
		Description: "VO2 max samples (ml/min/kg).",
		KeyFields:   []string{"vo2Max", "measurementMethod"},
		Gotchas:     []string{"no rollUp support; use daily-vo2-max for daily aggregates"},
	},
	{
		ID: "run-vo2-max", FilterName: "run_vo2_max", Category: "activity",
		APIVersion: "v4", RecordType: "sample",
		Operations: []string{"list", "reconcile", "rollup", "dailyRollup"}, Scopes: []string{".activity_and_fitness.readonly"},
		Listable: true, Rollup: true, DailyRollup: true, Writable: false, Reconcilable: true,
		TimeField: TimeFieldSamplePhysical, PageCap: 10000, RollupRangeDays: 90,
		Description: "Running-specific VO2 max samples (ml/min/kg).",
		KeyFields:   []string{"runVo2Max"},
		Gotchas:     []string{},
	},
	{
		ID: "running-vertical-oscillation", FilterName: "running_vertical_oscillation", Category: "activity",
		APIVersion: "v4beta", RecordType: "sample",
		Operations: []string{"list", "reconcile", "rollup", "dailyRollup"}, Scopes: []string{".activity_and_fitness.readonly"},
		Listable: true, Rollup: true, DailyRollup: true, Writable: false, Reconcilable: true,
		TimeField: TimeFieldSamplePhysical, PageCap: 10000, RollupRangeDays: 90,
		Description: "Running vertical oscillation in millimeters.",
		KeyFields:   []string{"millimeters"},
		Gotchas:     []string{"v4beta endpoint required", "compatible with selected Pixel Watch models"},
	},
	{
		ID: "stride-length", FilterName: "stride_length", Category: "activity",
		APIVersion: "v4beta", RecordType: "sample",
		Operations: []string{"list", "reconcile", "rollup", "dailyRollup"}, Scopes: []string{".activity_and_fitness.readonly"},
		Listable: true, Rollup: true, DailyRollup: true, Writable: false, Reconcilable: true,
		TimeField: TimeFieldSamplePhysical, PageCap: 10000, RollupRangeDays: 90,
		Description: "Stride length samples in millimeters.",
		KeyFields:   []string{"millimeters"},
		Gotchas:     []string{"v4beta endpoint required", "compatible with selected Pixel Watch models"},
	},
	{
		ID: "step-cadence", FilterName: "step_cadence", Category: "activity",
		APIVersion: "v4beta", RecordType: "sample",
		Operations: []string{"list", "reconcile", "rollup", "dailyRollup"}, Scopes: []string{".activity_and_fitness.readonly"},
		Listable: true, Rollup: true, DailyRollup: true, Writable: false, Reconcilable: true,
		TimeField: TimeFieldSamplePhysical, PageCap: 10000, RollupRangeDays: 90,
		Description: "Step cadence samples in steps per minute.",
		KeyFields:   []string{"stepsPerMinute"},
		Gotchas:     []string{"v4beta endpoint required", "compatible with selected Pixel Watch models"},
	},
	{
		ID: "speed", FilterName: "speed", Category: "activity",
		APIVersion: "v4beta", RecordType: "sample",
		Operations: []string{"list", "reconcile", "rollup", "dailyRollup"}, Scopes: []string{".activity_and_fitness.readonly"},
		Listable: true, Rollup: true, DailyRollup: true, Writable: false, Reconcilable: true,
		TimeField: TimeFieldSamplePhysical, PageCap: 10000, RollupRangeDays: 90,
		Description: "Instantaneous speed samples in millimeters per second.",
		KeyFields:   []string{"millimetersPerSecond"},
		Gotchas:     []string{"v4beta endpoint required"},
	},
	{
		ID: "daily-resting-heart-rate", FilterName: "daily_resting_heart_rate", Category: "cardiac",
		APIVersion: "v4", RecordType: "daily",
		Operations: []string{"list", "reconcile"}, Scopes: []string{".health_metrics_and_measurements.readonly"},
		Listable: true, Rollup: false, DailyRollup: false, Writable: false, Reconcilable: true,
		TimeField: TimeFieldDaily, PageCap: 10000, RollupRangeDays: 90,
		Description: "Daily resting heart rate (BPM).",
		KeyFields:   []string{"beatsPerMinute"},
		Gotchas:     []string{"already daily; filter on .date (YYYY-MM-DD) using the local wake date; sleep sessions under 3 hours do not produce metrics; same-day naps use the primary sleep, but date is the UTC calendar date of sleep endTime rather than local wake date; query one day before through one day after when timezone ambiguity matters using the local wake date; sleep sessions under 3 hours do not produce metrics; same-day naps use the primary sleep"},
	},
	{
		ID: "daily-heart-rate-variability", FilterName: "daily_heart_rate_variability", Category: "cardiac",
		APIVersion: "v4", RecordType: "daily",
		Operations: []string{"list", "reconcile"}, Scopes: []string{".health_metrics_and_measurements.readonly"},
		Listable: true, Rollup: false, DailyRollup: false, Writable: false, Reconcilable: true,
		TimeField: TimeFieldDaily, PageCap: 10000, RollupRangeDays: 90,
		Description: "Daily HRV aggregate (RMSSD avg, ms).",
		KeyFields:   []string{"averageHeartRateVariabilityMilliseconds", "deepSleepRootMeanSquareOfSuccessiveDifferencesMilliseconds", "entropy", "nonRemHeartRateBeatsPerMinute"},
		Gotchas:     []string{"already daily; filter on .date (YYYY-MM-DD)"},
	},
	{
		ID: "daily-heart-rate-zones", FilterName: "daily_heart_rate_zones", Category: "cardiac",
		APIVersion: "v4", RecordType: "daily",
		Operations: []string{"list", "reconcile"}, Scopes: []string{".health_metrics_and_measurements.readonly"},
		Listable: true, Rollup: false, DailyRollup: false, Writable: false, Reconcilable: true,
		TimeField: TimeFieldDaily, PageCap: 10000, RollupRangeDays: 90,
		Description: "Daily time-in-heart-rate-zone aggregate.",
		KeyFields:   []string{"heartRateZones"},
		Gotchas:     []string{"already daily; filter on .date (YYYY-MM-DD)"},
	},
	{
		ID: "daily-oxygen-saturation", FilterName: "daily_oxygen_saturation", Category: "oxygen",
		APIVersion: "v4", RecordType: "daily",
		Operations: []string{"list", "reconcile"}, Scopes: []string{".health_metrics_and_measurements.readonly"},
		Listable: true, Rollup: false, DailyRollup: false, Writable: false, Reconcilable: true,
		TimeField: TimeFieldDaily, PageCap: 10000, RollupRangeDays: 90,
		Description: "Daily SpO2 aggregate (percentage avg).",
		KeyFields:   []string{"averagePercentage", "lowerBoundPercentage", "upperBoundPercentage", "standardDeviationPercentage"},
		Gotchas:     []string{"already daily; filter on .date (YYYY-MM-DD)"},
	},
	{
		ID: "daily-respiratory-rate", FilterName: "daily_respiratory_rate", Category: "respiratory",
		APIVersion: "v4", RecordType: "daily",
		Operations: []string{"list", "reconcile"}, Scopes: []string{".health_metrics_and_measurements.readonly"},
		Listable: true, Rollup: false, DailyRollup: false, Writable: false, Reconcilable: true,
		TimeField: TimeFieldDaily, PageCap: 10000, RollupRangeDays: 90,
		Description: "Daily respiratory rate aggregate (breaths/min).",
		KeyFields:   []string{"breathsPerMinute"},
		Gotchas:     []string{"already daily; filter on .date (YYYY-MM-DD)"},
	},
	{
		ID: "daily-sleep-temperature-derivations", FilterName: "daily_sleep_temperature_derivations", Category: "sleep",
		APIVersion: "v4", RecordType: "daily",
		Operations: []string{"list", "reconcile"}, Scopes: []string{".health_metrics_and_measurements.readonly"},
		Listable: true, Rollup: false, DailyRollup: false, Writable: false, Reconcilable: true,
		TimeField: TimeFieldDaily, PageCap: 10000, RollupRangeDays: 90,
		Description: "Nightly skin/sleep temperature deviation from baseline (Celsius).",
		KeyFields:   []string{"nightlyTemperatureCelsius", "baselineTemperatureCelsius", "relativeNightlyStddev30dCelsius"},
		Gotchas:     []string{"already daily; filter on .date (YYYY-MM-DD)"},
	},
	{
		ID: "daily-vo2-max", FilterName: "daily_vo2_max", Category: "activity",
		APIVersion: "v4", RecordType: "daily",
		Operations: []string{"list", "reconcile"}, Scopes: []string{".activity_and_fitness.readonly"},
		Listable: true, Rollup: false, DailyRollup: false, Writable: false, Reconcilable: true,
		TimeField: TimeFieldDaily, PageCap: 10000, RollupRangeDays: 90,
		Description: "Daily VO2 max aggregate (ml/min/kg).",
		KeyFields:   []string{"vo2Max", "cardioFitnessLevel", "vo2MaxCovariance", "estimated"},
		Gotchas:     []string{"already daily; filter on .date (YYYY-MM-DD)"},
	},
	{
		ID: "mindfulness-session", FilterName: "mindfulness_session", Category: "mindfulness",
		APIVersion: "v4beta", RecordType: "session",
		Operations: []string{"list", "get", "reconcile", "rollup", "dailyRollup"}, Scopes: []string{".mindfulness.readonly", ".health_metrics_and_measurements.readonly"},
		Listable: true, Rollup: true, DailyRollup: true, Writable: false, Reconcilable: true,
		TimeField: TimeFieldIntervalCivilStart, PageCap: 10000, RollupRangeDays: 90,
		Description: "Mindfulness sessions such as meditation or guided breathing.",
		KeyFields:   []string{"interval", "pauseIntervals", "heartRateSummary"},
		Gotchas:     []string{"v4beta endpoint required", "filter uses mindfulness_session.interval.civil_start_time", "heartRateSummary requires health_metrics_and_measurements.readonly in addition to mindfulness.readonly"},
	},
	{
		ID: "sleep", FilterName: "sleep", Category: "sleep",
		APIVersion: "v4", RecordType: "session",
		Operations: []string{"list", "get", "reconcile", "create", "update", "batchDelete"}, Scopes: []string{".sleep.readonly", ".sleep.writeonly"},
		Listable: true, Rollup: false, DailyRollup: false, Writable: true, Reconcilable: true,
		TimeField: TimeFieldIntervalEnd, PageCap: 25, RollupRangeDays: 90,
		Description: "Sleep sessions with stages and summary.",
		KeyFields:   []string{"stages", "summary", "type", "shortAwakenings", "outOfBedSegments"},
		Gotchas:     []string{"page size capped at 25", "filter on sleep.interval.end_time (or civil_end_time), not start_time"},
	},
	{
		ID: "exercise", FilterName: "exercise", Category: "activity",
		APIVersion: "v4", RecordType: "session",
		Operations: []string{"list", "get", "reconcile", "create", "update", "batchDelete"}, Scopes: []string{".activity_and_fitness.readonly", ".activity_and_fitness.writeonly"},
		Listable: true, Rollup: false, DailyRollup: false, Writable: true, Reconcilable: true,
		TimeField: TimeFieldIntervalCivilStart, PageCap: 25, RollupRangeDays: 90,
		Description: "Exercise sessions with type, duration, and metrics.",
		KeyFields:   []string{"exerciseType", "metricsSummary", "activeDuration", "splits", "splitSummaries", "exerciseEvents"},
		Gotchas:     []string{"page size capped at 25", "filter uses exercise.interval.civil_start_time (date)", "exportable to TCX via export_exercise_tcx"},
	},
	{
		ID: "hydration-log", FilterName: "hydration_log", Category: "nutrition",
		APIVersion: "v4", RecordType: "session",
		Operations: []string{"list", "get", "reconcile", "rollup", "dailyRollup", "create", "update", "batchDelete"}, Scopes: []string{".nutrition.readonly", ".nutrition.writeonly"},
		Listable: true, Rollup: true, DailyRollup: true, Writable: true, Reconcilable: true,
		TimeField: TimeFieldIntervalCivilStart, PageCap: 10000, RollupRangeDays: 90,
		Description: "Hydration events with amount consumed and time interval.",
		KeyFields:   []string{"amountConsumed", "interval"},
		Gotchas:     []string{"amountConsumed is stored in milliliters", "filter uses hydration_log.interval.civil_start_time (date)"},
	},
	{
		ID: "nutrition-log", FilterName: "nutrition_log", Category: "nutrition",
		APIVersion: "v4", RecordType: "session",
		Operations: []string{"list", "get", "reconcile", "rollup", "dailyRollup", "create", "update", "batchDelete"}, Scopes: []string{".nutrition.readonly", ".nutrition.writeonly"},
		Listable: true, Rollup: true, DailyRollup: true, Writable: true, Reconcilable: true,
		TimeField: TimeFieldIntervalCivilStart, PageCap: 10000, RollupRangeDays: 90,
		Description: "Meal logs with meal type, foods, serving, energy, and nutrients.",
		KeyFields:   []string{"mealType", "foodDisplayName", "nutrients", "energy", "totalCarbohydrate", "totalFat", "energyFromFat", "serving", "food"},
		Gotchas:     []string{"anonymous food logs are not editable in Google Health", "nutrient quantities are stored in grams", "filter uses nutrition_log.interval.civil_start_time (date)"},
	},
	{
		ID: "irregular-rhythm-notification", FilterName: "irregular_rhythm_notification", Category: "clinical",
		APIVersion: "v4", RecordType: "session",
		Operations: []string{"list"}, Scopes: []string{".irn.readonly"},
		Listable: true, Rollup: false, DailyRollup: false, Writable: false, Reconcilable: false,
		TimeField: TimeFieldIntervalCivilStart, PageCap: 10000, RollupRangeDays: 90,
		Description: "Irregular rhythm (AFib) notification events.",
		KeyFields:   []string{"alertWindows", "medicalDeviceInfo"},
		Gotchas:     []string{"filter uses irregular_rhythm_notification.interval.civil_start_time (date)", "list-only; no reconcile support"},
	},
	{
		ID: "electrocardiogram", FilterName: "electrocardiogram", Category: "clinical",
		APIVersion: "v4", RecordType: "session",
		Operations: []string{"list"}, Scopes: []string{".ecg.readonly"},
		Listable: true, Rollup: false, DailyRollup: false, Writable: false, Reconcilable: false,
		TimeField: TimeFieldIntervalStart, PageCap: 10000, RollupRangeDays: 90,
		Description: "ECG recordings with classification and signal.",
		KeyFields:   []string{"resultClassification", "waveformSamples", "samplingFrequencyHertz", "beatsPerMinuteAvg", "leadNumber"},
		Gotchas:     []string{"filter supports >= only, no upper bound", "list-only; no reconcile support"},
	},
	{
		ID: "menstrual-period", FilterName: "menstrual_period", Category: "reproductive",
		APIVersion: "v4", RecordType: "interval",
		Operations: []string{"create", "update", "batchDelete"}, Scopes: []string{".reproductive_health.writeonly"},
		Listable: false, Rollup: false, DailyRollup: false, Writable: true, Reconcilable: false,
		TimeField: TimeFieldIntervalStart, PageCap: 10000, RollupRangeDays: 90,
		Description: "Manually logged menstrual period intervals.",
		KeyFields:   []string{"interval", "notes"},
		Gotchas:     []string{"write-only catalog entry: create/update/batchDelete only", "requires reproductive_health.writeonly"},
	},
	{
		ID: "moods", FilterName: "moods", Category: "mindfulness",
		APIVersion: "v4", RecordType: "sample",
		Operations: []string{"create", "update", "batchDelete"}, Scopes: []string{".mindfulness.writeonly"},
		Listable: false, Rollup: false, DailyRollup: false, Writable: true, Reconcilable: false,
		TimeField: TimeFieldSamplePhysical, PageCap: 10000, RollupRangeDays: 90,
		Description: "Logged mood and valence samples.",
		KeyFields:   []string{"moods", "valences"},
		Gotchas:     []string{"write-only catalog entry: create/update/batchDelete only", "requires mindfulness.writeonly"},
	},
	{
		ID: "ovulation-test", FilterName: "ovulation_test", Category: "reproductive",
		APIVersion: "v4", RecordType: "sample",
		Operations: []string{"create", "update", "batchDelete"}, Scopes: []string{".reproductive_health.writeonly"},
		Listable: false, Rollup: false, DailyRollup: false, Writable: true, Reconcilable: false,
		TimeField: TimeFieldSamplePhysical, PageCap: 10000, RollupRangeDays: 90,
		Description: "Ovulation test results.",
		KeyFields:   []string{"result", "testType"},
		Gotchas:     []string{"write-only catalog entry: create/update/batchDelete only", "requires reproductive_health.writeonly"},
	},
	{
		ID: "symptoms", FilterName: "symptoms", Category: "symptoms",
		APIVersion: "v4", RecordType: "sample",
		Operations: []string{"create", "update", "batchDelete"}, Scopes: []string{".logged_symptoms.writeonly"},
		Listable: false, Rollup: false, DailyRollup: false, Writable: true, Reconcilable: false,
		TimeField: TimeFieldSamplePhysical, PageCap: 10000, RollupRangeDays: 90,
		Description: "User-logged physical symptom samples.",
		KeyFields:   []string{"symptoms"},
		Gotchas:     []string{"write-only catalog entry: create/update/batchDelete only", "requires logged_symptoms.writeonly"},
	},
	{
		ID: "food", FilterName: "food", Category: "nutrition",
		APIVersion: "v4", RecordType: "food",
		Operations: []string{"list", "get"}, Scopes: []string{".nutrition.readonly"},
		Listable: true, Rollup: false, DailyRollup: false, Writable: false, Reconcilable: false,
		TimeField: TimeFieldNone, PageCap: 10000, RollupRangeDays: 90,
		Description: "Reference catalog of foods.",
		KeyFields:   []string{"displayName", "brand", "nutrients", "energyAvg", "totalCarbohydrate", "totalFat", "defaultServing", "servings"},
		Gotchas:     []string{"reference catalog, no time filter"},
	},
	{
		ID: "food-measurement-unit", FilterName: "food_measurement_unit", Category: "nutrition",
		APIVersion: "v4", RecordType: "food",
		Operations: []string{"list", "get"}, Scopes: []string{".nutrition.readonly"},
		Listable: true, Rollup: false, DailyRollup: false, Writable: false, Reconcilable: false,
		TimeField: TimeFieldNone, PageCap: 10000, RollupRangeDays: 90,
		Description: "Reference catalog of food measurement units.",
		KeyFields:   []string{"displayName", "pluralDisplayName"},
		Gotchas:     []string{"reference catalog, no time filter"},
	},
	{
		ID: "floors", FilterName: "floors", Category: "activity",
		APIVersion: "v4", RecordType: "interval",
		Operations: []string{"reconcile", "rollup", "dailyRollup"}, Scopes: []string{".activity_and_fitness.readonly"},
		Listable: false, Rollup: true, DailyRollup: true, Writable: false, Reconcilable: true,
		TimeField: TimeFieldIntervalStart, PageCap: 10000, RollupRangeDays: 90,
		Description: "Floors climbed aggregates.",
		KeyFields:   []string{"count", "countSum"},
		Gotchas:     []string{"no list support; use reconcile/rollUp/dailyRollUp"},
	},
	{
		ID: "total-calories", FilterName: "total_calories", Category: "activity",
		APIVersion: "v4", RecordType: "interval",
		Operations: []string{"rollup", "dailyRollup"}, Scopes: []string{".activity_and_fitness.readonly"},
		Listable: false, Rollup: true, DailyRollup: true, Writable: false, Reconcilable: false,
		TimeField: TimeFieldIntervalStart, PageCap: 10000, RollupRangeDays: 14,
		Description: "Total (resting + active) calories burned aggregates.",
		KeyFields:   []string{"kcalSum"},
		Gotchas:     []string{"no list support; use rollUp/dailyRollUp", "14-day rollup range limit"},
	},
	{
		ID: "calories-in-heart-rate-zone", FilterName: "calories_in_heart_rate_zone", Category: "activity",
		APIVersion: "v4", RecordType: "interval",
		Operations: []string{"rollup", "dailyRollup"}, Scopes: []string{".activity_and_fitness.readonly"},
		Listable: false, Rollup: true, DailyRollup: true, Writable: false, Reconcilable: false,
		TimeField: TimeFieldIntervalStart, PageCap: 10000, RollupRangeDays: 14,
		Description: "Calories burned per heart-rate zone aggregates.",
		KeyFields:   []string{"caloriesInHeartRateZones"},
		Gotchas:     []string{"no list support; use rollUp/dailyRollUp", "14-day rollup range limit"},
	},
}

// FindType looks up a data type by its kebab-case ID.
func FindType(id string) *DataTypeInfo {
	for i := range DataTypes {
		if DataTypes[i].ID == id {
			return &DataTypes[i]
		}
	}
	return nil
}

// APIVersionForType returns the stable or beta Google API channel for a data type.
func APIVersionForType(id string) string {
	if info := FindType(id); info != nil {
		return info.APIVersion
	}
	return "v4"
}

// Categories returns all distinct categories in stable order.
func Categories() []string {
	var seen []string
	for _, t := range DataTypes {
		found := false
		for _, s := range seen {
			if s == t.Category {
				found = true
				break
			}
		}
		if !found {
			seen = append(seen, t.Category)
		}
	}
	return seen
}

// SnakeToKebab converts snake_case to kebab-case.
func SnakeToKebab(s string) string {
	return strings.ReplaceAll(s, "_", "-")
}

// KebabToSnake converts kebab-case to snake_case.
func KebabToSnake(s string) string {
	return strings.ReplaceAll(s, "-", "_")
}
