<?php
// Generated from canonical spec/tools.json for the 15 tools implemented in main.php.
// Regenerate with scripts/generate-tool-metadata.py; do not hand-edit the literals.

const TOOL_METADATA = [
    [
        'name' => 'list_data_types',
        'description' => 'List all 50 catalogued Google Health API v4/v4beta data types with their categories, supported operations, API channel, key fields, and OAuth scopes. Use this to discover what data is available before calling other tools.',
        'title' => 'List Data Types',
        'annotations_json' => '{"readOnlyHint":true}',
        'input_schema_json' => '{"properties":{"category":{"description":"Optional category filter (activity, cardiac, body, sleep, nutrition, respiratory, oxygen, temperature, clinical, mindfulness, reproductive, symptoms)","type":["string","null"]}},"type":"object"}',
    ],
    [
        'name' => 'describe_data_type',
        'description' => 'Get detailed information about a specific data type: supported operations, filter syntax, page limits, rollup range, key response fields, and gotchas.',
        'title' => 'Describe Data Type',
        'annotations_json' => '{"readOnlyHint":true}',
        'input_schema_json' => '{"properties":{"data_type":{"description":"Data type ID (kebab-case, e.g. \\"heart-rate\\", \\"daily-resting-heart-rate\\")","type":"string"}},"required":["data_type"],"type":"object"}',
    ],
    [
        'name' => 'list_data_points',
        'description' => 'List data points for any Google Health data type. Filter syntax depends on record type: Interval types use \'{type}.interval.start_time >= "RFC3339" AND {type}.interval.start_time < "RFC3339"\'; Sample types use \'{type}.sample_time.physical_time >= "RFC3339"\'; Daily types use \'{type}.date >= "YYYY-MM-DD"\'; Sleep uses \'sleep.interval.end_time\'; Exercise/hydration-log/nutrition-log/irregular-rhythm-notification/mindfulness-session use \'{type}.interval.civil_start_time >= "YYYY-MM-DD"\'; ECG uses \'electrocardiogram.interval.start_time >= "RFC3339"\' (only >=). In filters use snake_case (heart_rate), in data_type use kebab-case (heart-rate). Types without list support: floors, calories-in-heart-rate-zone, total-calories (rollup-only) and menstrual-period, moods, ovulation-test, symptoms (write-only). food and food-measurement-unit do not support filters. v4beta types are routed automatically. TIP: Use list_data_types to discover available types. Use dailyRollUp for steps/distance/floors totals (list returns intervals without values).',
        'title' => 'List Data Points',
        'annotations_json' => '{"readOnlyHint":true}',
        'input_schema_json' => '{"properties":{"data_source_family":{"description":"Data source family: users/{user}/dataSourceFamilies/{all-sources|google-wearables|google-sources|self-sources}; all-sources is default and user may be me or the numeric Health User ID. Not supported for sleep, food, or food-measurement-unit.","type":["string","null"]},"data_type":{"description":"Data type ID (kebab-case). Use list_data_types to discover the current catalog; stable v4 and beta v4beta types are routed automatically.","type":"string"},"end_time":{"description":"Optional end time (RFC3339 or YYYY-MM-DD). Used with start_time.","type":["string","null"]},"filter":{"description":"Filter expression (AIP-160 syntax). Leave empty for types that don\'t support filters (food, food-measurement-unit). If provided, overrides any auto-built filter from start_time/end_time.","type":["string","null"]},"page_size":{"description":"Page size (default 1440, max 10000; exercise/sleep max 25)","type":["integer","null"]},"page_token":{"description":"Page token for pagination","type":["string","null"]},"raw":{"description":"If true, return the full raw API response. Default false returns simplified output (strips dataSource/createTime/updateTime and empty objects from each point).","type":["boolean","null"]},"start_time":{"description":"Optional start time (RFC3339 or YYYY-MM-DD). If provided with end_time, builds the filter automatically.","type":["string","null"]}},"required":["data_type"],"type":"object"}',
    ],
    [
        'name' => 'get_data_point',
        'description' => 'Get a single data point by its ID.',
        'title' => 'Get Data Point',
        'annotations_json' => '{"readOnlyHint":true}',
        'input_schema_json' => '{"properties":{"data_point_id":{"description":"Data point ID (from the name field of a listed data point)","type":"string"},"data_type":{"description":"Data type ID (kebab-case)","type":"string"},"raw":{"description":"If true, return the full raw API response. Default false returns simplified output.","type":["boolean","null"]}},"required":["data_type","data_point_id"],"type":"object"}',
    ],
    [
        'name' => 'get_profile',
        'description' => 'Get the user\'s Google Health profile (name, birthdate, gender, etc).',
        'title' => 'Get Profile',
        'annotations_json' => '{"readOnlyHint":true}',
        'input_schema_json' => '{"properties":{},"type":"object"}',
    ],
    [
        'name' => 'get_settings',
        'description' => 'Get the user\'s Google Health settings (units, preferences).',
        'title' => 'Get Settings',
        'annotations_json' => '{"readOnlyHint":true}',
        'input_schema_json' => '{"properties":{},"type":"object"}',
    ],
    [
        'name' => 'get_identity',
        'description' => 'Get the user\'s Google Health identity information.',
        'title' => 'Get Identity',
        'annotations_json' => '{"readOnlyHint":true}',
        'input_schema_json' => '{"properties":{},"type":"object"}',
    ],
    [
        'name' => 'list_paired_devices',
        'description' => 'List all devices paired with the user\'s Google Health account.',
        'title' => 'List Paired Devices',
        'annotations_json' => '{"readOnlyHint":true}',
        'input_schema_json' => '{"properties":{},"type":"object"}',
    ],
    [
        'name' => 'get_irn_profile',
        'description' => 'Get the user\'s Irregular Rhythm Notification profile.',
        'title' => 'Get IRN Profile',
        'annotations_json' => '{"readOnlyHint":true}',
        'input_schema_json' => '{"properties":{},"type":"object"}',
    ],
    [
        'name' => 'clear_cache',
        'description' => 'Clear in-memory response cache to force fresh live API fetches on subsequent queries.',
        'title' => 'Clear Response Cache',
        'annotations_json' => '{"readOnlyHint":false}',
        'input_schema_json' => '{"properties":{},"type":"object"}',
    ],
    [
        'name' => 'today',
        'description' => 'Get a full health summary for today: steps, heart rate (avg/min/max/resting), calories (active/total), distance, active minutes, active zone minutes, floors, sleep (stages + summary), exercises, HRV, SpO2, respiratory rate, sleep temperature, weight, sedentary periods.',
        'title' => 'Today Summary',
        'annotations_json' => '{"readOnlyHint":true}',
        'input_schema_json' => '{"properties":{},"type":"object"}',
    ],
    [
        'name' => 'yesterday',
        'description' => 'Get a full health summary for yesterday: steps, heart rate (avg/min/max/resting), calories (active/total), distance, active minutes, active zone minutes, floors, sleep (stages + summary), exercises, HRV, SpO2, respiratory rate, sleep temperature, weight, sedentary periods.',
        'title' => 'Yesterday Summary',
        'annotations_json' => '{"readOnlyHint":true}',
        'input_schema_json' => '{"properties":{},"type":"object"}',
    ],
    [
        'name' => 'summary',
        'description' => 'Full health summary for any date: steps, heart rate (avg/min/max/resting), calories (active/total), distance, active minutes, active zone minutes, floors, sleep (stages + summary), exercises, HRV, SpO2, respiratory rate, sleep temperature, weight, VO2max, nutrition, hydration, sedentary periods, activity levels. `today` and `yesterday` are shortcuts for this tool. Per-metric fetch failures, if any, are listed in `_errors`.',
        'title' => 'Daily Summary',
        'annotations_json' => '{"readOnlyHint":true}',
        'input_schema_json' => '{"properties":{"date":{"description":"Date in YYYY-MM-DD format. Defaults to today (server local time) if omitted.","type":["string","null"]}},"type":"object"}',
    ],
    [
        'name' => 'add_weight_sample',
        'description' => 'Add a weight measurement in kg.',
        'title' => 'Add Weight Sample',
        'annotations_json' => '{"readOnlyHint":false}',
        'input_schema_json' => '{"properties":{"confirm_write":{"description":"Must be true to execute a real write. Omit or use false for a safe rejection.","type":["boolean","null"]},"dry_run":{"description":"If true, show the API request that would be made without executing it.","type":["boolean","null"]},"timestamp":{"description":"Timestamp in RFC3339 format (defaults to current time if omitted)","type":["string","null"]},"utc_offset":{"description":"UTC offset string (e.g. \\"0s\\", \\"3600s\\"). Default \\"0s\\".","type":["string","null"]},"weight_kg":{"description":"Weight in kilograms (e.g. 70.0)","type":"number"}},"required":["weight_kg"],"type":"object"}',
    ],
    [
        'name' => 'export_exercise_tcx',
        'description' => 'Export an exercise data point as TCX (Training Center XML). Requires both activity_and_fitness.readonly and location.readonly scopes. Add ?alt=media for raw TCX download.',
        'title' => 'Export Exercise TCX',
        'annotations_json' => '{"readOnlyHint":true}',
        'input_schema_json' => '{"properties":{"data_point_id":{"description":"Data point ID of the exercise (numeric)","type":"string"},"partial_data":{"description":"Include partial data when GPS unavailable (default false)","type":["boolean","null"]}},"required":["data_point_id"],"type":"object"}',
    ],
];

const RESOURCES_LIST_JSON = '{"resources":[{"description":"Google Health user profile (name, birth date, gender)","mimeType":"application/json","name":"Health Profile","uri":"health://profile"},{"description":"Google Health settings (units, preferences)","mimeType":"application/json","name":"Health Settings","uri":"health://settings"},{"description":"Devices paired with the Google Health account","mimeType":"application/json","name":"Paired Devices","uri":"health://devices"}]}';
const RESOURCE_TEMPLATES_LIST_JSON = '{"resourceTemplates":[{"description":"Full daily health summary for a date (YYYY-MM-DD)","mimeType":"application/json","name":"Daily Summary","uriTemplate":"health://summary/{date}"}]}';
const PROMPTS_LIST_JSON = '{"prompts":[{"arguments":[{"description":"End date in YYYY-MM-DD format (defaults to today)","name":"end_date","required":false,"title":"End Date"}],"description":"Comprehensive 7-day health, sleep, and workout review","name":"health_weekly_review","title":"Weekly Health Review"},{"arguments":[{"description":"Number of past days to analyze (default 7)","name":"days","required":false,"title":"Days Count"}],"description":"Detailed sleep stages, HRV, and recovery analysis","name":"sleep_quality_analysis","title":"Sleep Quality Analysis"},{"arguments":[{"description":"Number of past days to analyze (default 7)","name":"days","required":false,"title":"Days Count"}],"description":"Exercise sessions and heart rate zone breakdown","name":"workout_summary","title":"Workout Summary"}]}';
const PROMPT_WEEKLY_REVIEW = 'Please review my health data up to {{end_date}}. Use `summary` for the past 7 days to evaluate step trends, sleep duration/stages, resting heart rate, active calories, and overall recovery. Highlight any key trends or anomalies.

Additional analysis to include:
- Evaluate sleep stage distribution (deep/REM percentages, sleep efficiency)
- Analyze HR zone breakdown across activities
- Check temperature anomalies from daily-sleep-temperature-derivations
- Review respiratory rate trends from daily-respiratory-rate';
const PROMPT_SLEEP_QUALITY = 'Please analyze my sleep quality for the past {{days}} days. Use `sync_data_points` or `list_data_points` for `sleep`, `heart-rate-variability`, and `daily-resting-heart-rate`. Detail my sleep efficiency, deep/REM sleep percentages, and HRV trends.

Additional analysis to include:
- Analyze sleep efficiency (minutesAsleep / minutesInSleepPeriod)
- Evaluate deep+REM ratio (normal: 20-40%)
- Check per-stage respiratory rate from respiratory-rate-sleep-summary (deep/light/REM breathing rates)
- Correlate HRV with sleep stages';
const PROMPT_WORKOUT_SUMMARY = 'Please compile a summary of my workouts over the past {{days}} days. Use `list_data_points` for `exercise`, `active-zone-minutes`, and `calories-in-heart-rate-zone`. Show workout types, total durations, calories burned, and intensity zones.

Additional analysis to include:
- Analyze heart rate zone durations per workout (lightTime/moderateTime/vigorousTime/peakTime)
- Track active zone minutes across sessions
- Compare pace and heart rate trends over time';
