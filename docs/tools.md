# MCP Tool Reference

<!-- GENERATED FROM spec/ BY scripts/generate-docs.py; edit the Rust reference/spec and regenerate instead of editing this file. -->

The canonical surface contains **35 tools**. Rust (`src/`) is the reference; Go, TypeScript, and Python expose the same schemas. C, Zig, and PHP document their smaller supported subset in their own README files.

Annotations use the MCP hints: `readOnlyHint=true` means the tool does not intentionally mutate Google Health state; `destructiveHint=true` means it can delete or overwrite data.

## Daily summaries

### `today` (read-only)

Get a full health summary for today: steps, heart rate (avg/min/max/resting), calories (active/total), distance, active minutes, active zone minutes, floors, sleep (stages + summary), exercises, HRV, SpO2, respiratory rate, sleep temperature, weight, sedentary periods.

No input parameters.

### `yesterday` (read-only)

Get a full health summary for yesterday: steps, heart rate (avg/min/max/resting), calories (active/total), distance, active minutes, active zone minutes, floors, sleep (stages + summary), exercises, HRV, SpO2, respiratory rate, sleep temperature, weight, sedentary periods.

No input parameters.

### `summary` (read-only)

Full health summary for any date: steps, heart rate (avg/min/max/resting), calories (active/total), distance, active minutes, active zone minutes, floors, sleep (stages + summary), exercises, HRV, SpO2, respiratory rate, sleep temperature, weight, VO2max, nutrition, hydration, sedentary periods, activity levels. `today` and `yesterday` are shortcuts for this tool. Per-metric fetch failures, if any, are listed in `_errors`.

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `date` | `string or null` | no | Date in YYYY-MM-DD format. Defaults to today (server local time) if omitted. |

## Analytics and trends

### `compare_health_periods` (read-only)

Compare health metrics (steps, active calories, etc.) between two date ranges (Period A vs Period B).

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `period_a_end` | `string` | yes | End date for Period A (YYYY-MM-DD) |
| `period_a_start` | `string` | yes | Start date for Period A (YYYY-MM-DD) |
| `period_b_end` | `string` | yes | End date for Period B (YYYY-MM-DD) |
| `period_b_start` | `string` | yes | Start date for Period B (YYYY-MM-DD) |

### `get_hrv_recovery_trend` (read-only)

Analyze HRV (Heart Rate Variability) and resting heart rate trends over past N days to evaluate physical recovery status.

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `days` | `integer or null` | no | Number of past days to analyze (default 14, max 90) |
| `end_date` | `string or null` | no | End date (YYYY-MM-DD, defaults to today) |

### `get_temperature_summary` (read-only)

Get core body temperature and daily sleep temperature derivations for a period.

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `end_date` | `string` | yes | End date (YYYY-MM-DD) |
| `start_date` | `string` | yes | Start date (YYYY-MM-DD) |

### `clear_cache`

Clear in-memory response cache to force fresh live API fetches on subsequent queries.

No input parameters.

### `get_trends` (read-only)

Get daily time series for a health metric over a date range. Returns per-day aggregated values. Only works with dailyRollUp-compatible types. Use list_data_types to check.

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `data_type` | `string` | yes | Data type (e.g. steps, heart-rate, active-energy-burned, distance, floors) |
| `end_date` | `string` | yes | End date (YYYY-MM-DD) |
| `start_date` | `string` | yes | Start date (YYYY-MM-DD) |

## Data points and synchronization

### `list_data_points` (read-only)

List data points for any Google Health data type. Filter syntax depends on record type: Interval types use '{type}.interval.start_time >= "RFC3339" AND {type}.interval.start_time < "RFC3339"'; Sample types use '{type}.sample_time.physical_time >= "RFC3339"'; Daily types use '{type}.date >= "YYYY-MM-DD"'; Sleep uses 'sleep.interval.end_time'; Exercise/hydration-log/nutrition-log/irregular-rhythm-notification use '{type}.interval.civil_start_time >= "YYYY-MM-DD"'; ECG uses 'electrocardiogram.interval.start_time >= "RFC3339"' (only >=). In filters use snake_case (heart_rate), in data_type use kebab-case (heart-rate). Types without list support: floors, calories-in-heart-rate-zone, total-calories (use rollup instead). food and food-measurement-unit do not support filters. TIP: Use list_data_types to discover available types. Use dailyRollUp for steps/distance/floors totals (list returns intervals without values).

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `data_type` | `string` | yes | Data type ID (kebab-case): steps, sleep, heart-rate, active-energy-burned, oxygen-saturation, distance, exercise, weight, height, body-fat, blood-glucose, core-body-temperature, heart-rate-variability, daily-resting-heart-rate, daily-heart-rate-variability, daily-heart-rate-zones, daily-oxygen-saturation, daily-respiratory-rate, daily-sleep-temperature-derivations, daily-vo2-max, vo2-max, run-vo2-max, active-minutes, active-zone-minutes, activity-level, altitude, electrocardiogram, food, food-measurement-unit, hydration-log, irregular-rhythm-notification, nutrition-log, respiratory-rate-sleep-summary, sedentary-period, swim-lengths-data, time-in-heart-rate-zone |
| `end_time` | `string or null` | no | Optional end time (RFC3339 or YYYY-MM-DD). Used with start_time. |
| `filter` | `string or null` | no | Filter expression (AIP-160 syntax). Leave empty for types that don't support filters (food, food-measurement-unit). If provided, overrides any auto-built filter from start_time/end_time. |
| `page_size` | `integer or null` | no | Page size (default 1440, max 10000; exercise/sleep max 25) |
| `page_token` | `string or null` | no | Page token for pagination |
| `raw` | `boolean or null` | no | If true, return the full raw API response. Default false returns simplified output (strips dataSource/createTime/updateTime and empty objects from each point). |
| `start_time` | `string or null` | no | Optional start time (RFC3339 or YYYY-MM-DD). If provided with end_time, builds the filter automatically. |

### `get_data_point` (read-only)

Get a single data point by its ID.

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `data_point_id` | `string` | yes | Data point ID (from the name field of a listed data point) |
| `data_type` | `string` | yes | Data type ID (kebab-case) |
| `raw` | `boolean or null` | no | If true, return the full raw API response. Default false returns simplified output. |

### `reconcile_data_points` (read-only)

Reconcile (deduplicate/merge) data points for a data type. Same filter syntax as list. Supports dataSourceFamily filter. This is a read-only operation (GET request).

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `data_source_family` | `string or null` | no | Data source family: users/me/dataSourceFamilies/all-sources (default), users/me/dataSourceFamilies/google-wearables, users/me/dataSourceFamilies/google-sources |
| `data_type` | `string` | yes | Data type ID (kebab-case) |
| `filter` | `string or null` | no | Filter expression (same syntax as list) |
| `page_size` | `integer or null` | no | Page size |
| `page_token` | `string or null` | no | Page token |
| `raw` | `boolean or null` | no | If true, return the full raw API response. Default false returns simplified output. |

### `sync_data_points` (read-only)

Perform incremental synchronization (Delta Sync) for a data type using the reconcile endpoint. Automatically builds time filter for data created or updated after `since_time`. This is a read-only operation.

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `data_source_family` | `string or null` | no | Data source family filter (optional) |
| `data_type` | `string` | yes | Data type ID (kebab-case), e.g. steps, heart-rate, sleep, weight |
| `page_size` | `integer or null` | no | Page size for pagination |
| `page_token` | `string or null` | no | Page token for pagination |
| `raw` | `boolean or null` | no | If true, return the full raw API response. Default false returns simplified output. |
| `since_time` | `string` | yes | Start timestamp for incremental sync (RFC3339, e.g. 2026-07-26T00:00:00Z or YYYY-MM-DD for daily types) |
| `until_time` | `string or null` | no | Optional end timestamp for sync window (RFC3339 or YYYY-MM-DD) |

### `rollup_data_points` (read-only)

Aggregate data points into time buckets. Body: range (Interval with startTime/endTime RFC3339), windowSize (duration e.g. '3600s', '86400s'). Max range: 14 days for heart-rate/active-minutes/total-calories/calories-in-heart-rate-zone, 90 days for others. Response field: rollupDataPoints. Note: heart-rate, active-minutes, total-calories, calories-in-heart-rate-zone have a 14-day range limit.

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `data_source_family` | `string or null` | no | Data source family (optional) |
| `data_type` | `string` | yes | Data type ID (kebab-case): steps, heart-rate, active-energy-burned, distance, weight, altitude, body-fat, floors, total-calories, active-zone-minutes, sedentary-period, run-vo2-max, calories-in-heart-rate-zone, activity-level, nutrition-log, hydration-log, time-in-heart-rate-zone, active-minutes, swim-lengths-data, core-body-temperature, blood-glucose |
| `end_time` | `string` | yes | Range end time (RFC3339, e.g. 2026-07-22T00:00:00Z) |
| `page_size` | `integer or null` | no | Page size (default 1440, max 10000) |
| `page_token` | `string or null` | no | Page token |
| `raw` | `boolean or null` | no | If true, return the full raw API response. Default false returns simplified output. |
| `start_time` | `string` | yes | Range start time (RFC3339, e.g. 2026-07-15T00:00:00Z) |
| `window_size` | `string` | yes | Window size as duration string (e.g. 3600s for hourly, 86400s for daily) |

### `daily_rollup_data_points` (read-only)

Aggregate data points into daily buckets using civil (local) time. Range uses date objects: start/end with year/month/day. Response field: rollupDataPoints with civilStartTime/civilEndTime. Note: heart-rate, active-minutes, total-calories, calories-in-heart-rate-zone have a 14-day range limit.

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `data_source_family` | `string or null` | no | Data source family (optional) |
| `data_type` | `string` | yes | Data type ID (kebab-case): same as rollup |
| `end_date` | `string` | yes | End date (YYYY-MM-DD, exclusive) |
| `page_size` | `integer or null` | no | Page size |
| `page_token` | `string or null` | no | Page token |
| `raw` | `boolean or null` | no | If true, return the full raw API response. Default false returns simplified output. |
| `start_date` | `string` | yes | Start date (YYYY-MM-DD) |
| `window_size_days` | `integer or null` | no | Window size in days (default 1) |

## Writes

### `create_data_point`

Create a new data point. Supported types: sleep, exercise, weight, height, body-fat, hydration-log, nutrition-log. Provide the DataPoint body as a JSON object. Example for weight: {"weight":{"sampleTime":{"physicalTime":"2026-07-22T08:00:00Z","utcOffset":"0s"},"weightGrams":70000}}

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `body` | `any` | yes | The DataPoint body as JSON |
| `data_type` | `string` | yes | Data type ID (kebab-case): sleep, exercise, weight, height, body-fat, hydration-log, nutrition-log |
| `dry_run` | `boolean or null` | no | If true, show the API request that would be made without executing it. |

### `add_weight_sample`

Add a weight measurement in kg.

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `dry_run` | `boolean or null` | no | If true, show the API request that would be made without executing it. |
| `timestamp` | `string or null` | no | Timestamp in RFC3339 format (defaults to current time if omitted) |
| `utc_offset` | `string or null` | no | UTC offset string (e.g. "0s", "3600s"). Default "0s". |
| `weight_kg` | `number` | yes | Weight in kilograms (e.g. 70.0) |

### `add_hydration_log`

Log a hydration event (time of drinking). Note: Google Health API v4 does not support recording volume.

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `dry_run` | `boolean or null` | no | If true, show the API request that would be made without executing it. |
| `end_time` | `string or null` | no | End timestamp in RFC3339 format (defaults to start_time) |
| `start_time` | `string or null` | no | Start timestamp in RFC3339 format (defaults to current time) |
| `utc_offset` | `string or null` | no | UTC offset string (e.g. "0s", "3600s"). Default "0s". |

### `add_sleep_session`

Log a sleep session specifying start and end times. The API does not support titles/notes on sleep sessions.

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `dry_run` | `boolean or null` | no | If true, show the API request without executing it. |
| `end_time` | `string` | yes | End timestamp in RFC3339 format (e.g. 2026-07-26T07:00:00Z) |
| `start_time` | `string` | yes | Start timestamp in RFC3339 format (e.g. 2026-07-25T23:00:00Z) |
| `utc_offset` | `string or null` | no | UTC offset string (e.g. "0s", "3600s"). Default "0s". |

### `add_exercise_session`

Log an exercise session (workout). Exercise types: RUNNING, WALKING, CYCLING, STRENGTH_TRAINING, SWIMMING, YOGA, TREADMILL, HIIT, etc. The API does not support titles/notes on exercise sessions.

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `dry_run` | `boolean or null` | no | If true, show the API request without executing it. |
| `end_time` | `string` | yes | End timestamp in RFC3339 format (e.g. 2026-07-26T10:30:00Z) |
| `exercise_type` | `string` | yes | Exercise type (e.g. RUNNING, WALKING, CYCLING, STRENGTH_TRAINING, SWIMMING) |
| `start_time` | `string` | yes | Start timestamp in RFC3339 format (e.g. 2026-07-26T10:00:00Z) |
| `utc_offset` | `string or null` | no | UTC offset string (e.g. "0s", "3600s"). Default "0s". |

### `add_nutrition_log`

Log a meal by type and time. The API only supports mealType and interval; nutrient details and food names are not supported.

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `dry_run` | `boolean or null` | no | If true, show the API request without executing it. |
| `end_time` | `string or null` | no | End timestamp in RFC3339 format (defaults to start_time + 30min) |
| `meal_type` | `string` | yes | Meal type: BREAKFAST, LUNCH, DINNER, SNACK |
| `start_time` | `string or null` | no | Start timestamp in RFC3339 format (defaults to current time) |
| `utc_offset` | `string or null` | no | UTC offset string (e.g. "0s", "3600s"). Default "0s". |

### `patch_data_point`

Update an existing data point. Provide data type, data point ID, and the fields to update as a JSON object.

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `body` | `any` | yes | Fields to update as JSON (DataPoint structure) |
| `data_point_id` | `string` | yes | Data point ID |
| `data_type` | `string` | yes | Data type ID (kebab-case) |

## Deletes

### `delete_data_point` (destructive)

Delete a single data point by its data type and data point ID.

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `data_point_id` | `string` | yes | Data point ID (from listed data point name or ID) |
| `data_type` | `string` | yes | Data type ID (kebab-case) |

### `batch_delete_data_points` (destructive)

Delete multiple data points by their full resource names. Max 10000 per request. Supported types: sleep, exercise, weight, height, body-fat, hydration-log, nutrition-log.

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `data_type` | `string` | yes | Data type ID (kebab-case), or '-' for cross-type delete |
| `names` | `array` | yes | List of full resource names to delete (e.g. ["users/me/dataTypes/weight/dataPoints/123456"]) |

### `delete_by_filter` (destructive)

Delete all data points matching a filter. Use with caution - this is destructive.

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `data_type` | `string` | yes | Data type (kebab-case) |
| `filter` | `string` | yes | AIP-160 filter expression |
| `max_count` | `integer or null` | no | Maximum number of points to delete (default 100, max 10000) |

## Profile, settings, and devices

### `get_profile` (read-only)

Get the user's Google Health profile (name, birthdate, gender, etc).

No input parameters.

### `update_profile`

Update the user's Google Health profile fields. Provide fields as a JSON object.

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `body` | `any` | yes | Profile fields to update as JSON |

### `get_settings` (read-only)

Get the user's Google Health settings (units, preferences).

No input parameters.

### `update_settings`

Update the user's Google Health settings. Provide fields as a JSON object.

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `body` | `any` | yes | Settings fields to update as JSON |

### `get_identity` (read-only)

Get the user's Google Health identity information.

No input parameters.

### `get_irn_profile` (read-only)

Get the user's Irregular Rhythm Notification profile.

No input parameters.

### `list_paired_devices` (read-only)

List all devices paired with the user's Google Health account.

No input parameters.

### `get_paired_device` (read-only)

Get details of a specific paired device.

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `device_id` | `string` | yes | Device ID |

## Export and discovery

### `export_exercise_tcx` (read-only)

Export an exercise data point as TCX (Training Center XML). Requires both activity_and_fitness.readonly and location.readonly scopes. Add ?alt=media for raw TCX download.

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `data_point_id` | `string` | yes | Data point ID of the exercise (numeric) |
| `partial_data` | `boolean or null` | no | Include partial data when GPS unavailable (default false) |

### `list_data_types` (read-only)

List all 39 supported Google Health API v4 data types with their categories, supported operations, and key fields. Use this to discover what data is available before calling other tools.

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `category` | `string or null` | no | Optional category filter (activity, cardiac, body, sleep, nutrition, respiratory, oxygen, temperature, clinical) |

### `describe_data_type` (read-only)

Get detailed information about a specific data type: supported operations, filter syntax, page limits, rollup range, key response fields, and gotchas.

| Parameter | Type | Required | Description |
|-----------|------|:--------:|-------------|
| `data_type` | `string` | yes | Data type ID (kebab-case, e.g. "heart-rate", "daily-resting-heart-rate") |
