# Google Health Data Types

<!-- GENERATED FROM spec/ BY scripts/generate-docs.py; edit the Rust reference/spec and regenerate instead of editing this file. -->

The registry contains **50 data types**. Filter names are snake_case; API data-type IDs are kebab-case. `time_field` determines the AIP-160 filter field used by `list_data_points` and sync tools.

## Capability matrix

| Type | API | Category | Operations | List | Rollup | Daily rollup | Writable | Reconcilable | Time field | Page cap | Range days |
|------|-----|----------|------------|:----:|:------:|:------------:|:--------:|:------------:|------------|---------:|-----------:|
| `steps` | `v4` | activity | list, reconcile, rollup, dailyRollup | yes | yes | yes | — | yes | `interval_start` | 10000 | 90 |
| `active-energy-burned` | `v4` | activity | list, reconcile, rollup, dailyRollup | yes | yes | yes | — | yes | `interval_start` | 10000 | 90 |
| `distance` | `v4` | activity | list, reconcile, rollup, dailyRollup | yes | yes | yes | — | yes | `interval_start` | 10000 | 90 |
| `active-minutes` | `v4` | activity | list, reconcile, rollup, dailyRollup | yes | yes | yes | — | yes | `interval_start` | 10000 | 14 |
| `active-zone-minutes` | `v4` | activity | list, reconcile, rollup, dailyRollup | yes | yes | yes | — | yes | `interval_start` | 10000 | 90 |
| `activity-level` | `v4` | activity | list, reconcile | yes | — | — | — | yes | `interval_start` | 10000 | 90 |
| `altitude` | `v4` | activity | list, reconcile, rollup, dailyRollup | yes | yes | yes | — | yes | `interval_start` | 10000 | 90 |
| `sedentary-period` | `v4` | activity | list, reconcile, rollup, dailyRollup | yes | yes | yes | — | yes | `interval_start` | 10000 | 90 |
| `swim-lengths-data` | `v4` | activity | list, reconcile, rollup, dailyRollup | yes | yes | yes | — | yes | `interval_start` | 10000 | 90 |
| `time-in-heart-rate-zone` | `v4` | activity | list, reconcile, rollup, dailyRollup | yes | yes | yes | — | yes | `interval_start` | 10000 | 90 |
| `heart-rate` | `v4` | cardiac | list, reconcile, rollup, dailyRollup | yes | yes | yes | — | yes | `sample_physical` | 10000 | 14 |
| `heart-rate-notification` | `v4beta` | cardiac | list, get | yes | — | — | — | — | `interval_start` | 10000 | 90 |
| `weight` | `v4` | body | list, get, reconcile, rollup, dailyRollup, create, update, batchDelete | yes | yes | yes | yes | yes | `sample_physical` | 10000 | 90 |
| `height` | `v4` | body | list, get, reconcile, create, update, batchDelete | yes | — | — | yes | yes | `sample_physical` | 10000 | 90 |
| `body-fat` | `v4` | body | list, get, reconcile, rollup, dailyRollup, create, update, batchDelete | yes | yes | yes | yes | yes | `sample_physical` | 10000 | 90 |
| `blood-glucose` | `v4` | nutrition | list, get, reconcile, rollup, dailyRollup | yes | yes | yes | — | yes | `sample_physical` | 10000 | 90 |
| `core-body-temperature` | `v4` | temperature | list, get, reconcile, rollup, dailyRollup | yes | yes | yes | — | yes | `sample_physical` | 10000 | 90 |
| `skin-temperature-sensors` | `v4beta` | temperature | list | yes | — | — | — | — | `sample_physical` | 10000 | 90 |
| `heart-rate-variability` | `v4` | cardiac | list, reconcile | yes | — | — | — | yes | `sample_physical` | 10000 | 90 |
| `oxygen-saturation` | `v4` | oxygen | list, reconcile | yes | — | — | — | yes | `sample_physical` | 10000 | 90 |
| `respiratory-rate-sleep-summary` | `v4` | respiratory | list, reconcile | yes | — | — | — | yes | `sample_physical` | 10000 | 90 |
| `vo2-max` | `v4` | activity | list, reconcile | yes | — | — | — | yes | `sample_physical` | 10000 | 90 |
| `run-vo2-max` | `v4` | activity | list, reconcile, rollup, dailyRollup | yes | yes | yes | — | yes | `sample_physical` | 10000 | 90 |
| `running-vertical-oscillation` | `v4beta` | activity | list, reconcile, rollup, dailyRollup | yes | yes | yes | — | yes | `sample_physical` | 10000 | 90 |
| `stride-length` | `v4beta` | activity | list, reconcile, rollup, dailyRollup | yes | yes | yes | — | yes | `sample_physical` | 10000 | 90 |
| `step-cadence` | `v4beta` | activity | list, reconcile, rollup, dailyRollup | yes | yes | yes | — | yes | `sample_physical` | 10000 | 90 |
| `speed` | `v4beta` | activity | list, reconcile, rollup, dailyRollup | yes | yes | yes | — | yes | `sample_physical` | 10000 | 90 |
| `daily-resting-heart-rate` | `v4` | cardiac | list, reconcile | yes | — | — | — | yes | `daily` | 10000 | 90 |
| `daily-heart-rate-variability` | `v4` | cardiac | list, reconcile | yes | — | — | — | yes | `daily` | 10000 | 90 |
| `daily-heart-rate-zones` | `v4` | cardiac | list, reconcile | yes | — | — | — | yes | `daily` | 10000 | 90 |
| `daily-oxygen-saturation` | `v4` | oxygen | list, reconcile | yes | — | — | — | yes | `daily` | 10000 | 90 |
| `daily-respiratory-rate` | `v4` | respiratory | list, reconcile | yes | — | — | — | yes | `daily` | 10000 | 90 |
| `daily-sleep-temperature-derivations` | `v4` | sleep | list, reconcile | yes | — | — | — | yes | `daily` | 10000 | 90 |
| `daily-vo2-max` | `v4` | activity | list, reconcile | yes | — | — | — | yes | `daily` | 10000 | 90 |
| `mindfulness-session` | `v4beta` | mindfulness | list, get, reconcile, rollup, dailyRollup | yes | yes | yes | — | yes | `interval_civil_start` | 10000 | 90 |
| `sleep` | `v4` | sleep | list, get, reconcile, create, update, batchDelete | yes | — | — | yes | yes | `interval_end` | 25 | 90 |
| `exercise` | `v4` | activity | list, get, reconcile, create, update, batchDelete | yes | — | — | yes | yes | `interval_civil_start` | 25 | 90 |
| `hydration-log` | `v4` | nutrition | list, get, reconcile, rollup, dailyRollup, create, update, batchDelete | yes | yes | yes | yes | yes | `interval_civil_start` | 10000 | 90 |
| `nutrition-log` | `v4` | nutrition | list, get, reconcile, rollup, dailyRollup, create, update, batchDelete | yes | yes | yes | yes | yes | `interval_civil_start` | 10000 | 90 |
| `irregular-rhythm-notification` | `v4` | clinical | list | yes | — | — | — | — | `interval_civil_start` | 10000 | 90 |
| `electrocardiogram` | `v4` | clinical | list | yes | — | — | — | — | `interval_start` | 10000 | 90 |
| `menstrual-period` | `v4` | reproductive | create, update, batchDelete | — | — | — | yes | — | `interval_start` | 10000 | 90 |
| `moods` | `v4` | mindfulness | create, update, batchDelete | — | — | — | yes | — | `sample_physical` | 10000 | 90 |
| `ovulation-test` | `v4` | reproductive | create, update, batchDelete | — | — | — | yes | — | `sample_physical` | 10000 | 90 |
| `symptoms` | `v4` | symptoms | create, update, batchDelete | — | — | — | yes | — | `sample_physical` | 10000 | 90 |
| `food` | `v4` | nutrition | list, get | yes | — | — | — | — | `none` | 10000 | 90 |
| `food-measurement-unit` | `v4` | nutrition | list, get | yes | — | — | — | — | `none` | 10000 | 90 |
| `floors` | `v4` | activity | reconcile, rollup, dailyRollup | — | yes | yes | — | yes | `interval_start` | 10000 | 90 |
| `total-calories` | `v4` | activity | rollup, dailyRollup | — | yes | yes | — | — | `interval_start` | 10000 | 14 |
| `calories-in-heart-rate-zone` | `v4` | activity | rollup, dailyRollup | — | yes | yes | — | — | `interval_start` | 10000 | 14 |

## Activity

### `steps`

Step counts over time intervals.

- API channel: `v4`
- Record type: `interval`
- Official operations: `list`, `reconcile`, `rollup`, `dailyRollup`
- OAuth scopes: `.activity_and_fitness.readonly`
- Filter name: `steps`
- Time field: `interval_start`
- Key fields: `count`, `countSum`
- Gotchas:
  - list returns intervals WITHOUT values; use dailyRollUp for totals

### `active-energy-burned`

Active (exercise) calories burned over intervals.

- API channel: `v4`
- Record type: `interval`
- Official operations: `list`, `reconcile`, `rollup`, `dailyRollup`
- OAuth scopes: `.activity_and_fitness.readonly`
- Filter name: `active_energy_burned`
- Time field: `interval_start`
- Key fields: `kcal`, `kcalSum`
- Gotchas:
  - list returns intervals WITHOUT values; use rollUp/dailyRollUp for kcalSum

### `distance`

Distance travelled over intervals (millimeters).

- API channel: `v4`
- Record type: `interval`
- Official operations: `list`, `reconcile`, `rollup`, `dailyRollup`
- OAuth scopes: `.activity_and_fitness.readonly`
- Filter name: `distance`
- Time field: `interval_start`
- Key fields: `millimeters`, `millimetersSum`
- Gotchas:
  - values are in millimeters; divide by 1_000_000 for km

### `active-minutes`

Active minutes bucketed by activity level.

- API channel: `v4`
- Record type: `interval`
- Official operations: `list`, `reconcile`, `rollup`, `dailyRollup`
- OAuth scopes: `.activity_and_fitness.readonly`
- Filter name: `active_minutes`
- Time field: `interval_start`
- Key fields: `activeMinutesByActivityLevel`, `activeMinutesRollupByActivityLevel`
- Gotchas:
  - 14-day rollup range limit

### `active-zone-minutes`

Minutes spent in fat-burn / cardio / peak heart-rate zones.

- API channel: `v4`
- Record type: `interval`
- Official operations: `list`, `reconcile`, `rollup`, `dailyRollup`
- OAuth scopes: `.activity_and_fitness.readonly`
- Filter name: `active_zone_minutes`
- Time field: `interval_start`
- Key fields: `activeZoneMinutes`, `heartRateZone`, `sumInFatBurnHeartZone`, `sumInCardioHeartZone`, `sumInPeakHeartZone`

### `activity-level`

Discrete activity-level segments (still, walking, running, ...).

- API channel: `v4`
- Record type: `interval`
- Official operations: `list`, `reconcile`
- OAuth scopes: `.activity_and_fitness.readonly`
- Filter name: `activity_level`
- Time field: `interval_start`
- Key fields: `activityLevelType`
- Gotchas:
  - no rollUp/dailyRollUp support

### `altitude`

Altitude readings over intervals (meters).

- API channel: `v4`
- Record type: `interval`
- Official operations: `list`, `reconcile`, `rollup`, `dailyRollup`
- OAuth scopes: `.activity_and_fitness.readonly`
- Filter name: `altitude`
- Time field: `interval_start`
- Key fields: `gainMillimeters`, `millimetersAvg`, `millimetersMax`, `millimetersMin`

### `sedentary-period`

Continuous sedentary (inactive) periods.

- API channel: `v4`
- Record type: `interval`
- Official operations: `list`, `reconcile`, `rollup`, `dailyRollup`
- OAuth scopes: `.activity_and_fitness.readonly`
- Filter name: `sedentary_period`
- Time field: `interval_start`
- Key fields: `interval`

### `swim-lengths-data`

Swim pool-length counts per interval.

- API channel: `v4`
- Record type: `interval`
- Official operations: `list`, `reconcile`, `rollup`, `dailyRollup`
- OAuth scopes: `.activity_and_fitness.readonly`
- Filter name: `swim_lengths_data`
- Time field: `interval_start`
- Key fields: `strokeCount`, `swimStrokeType`, `swimLengthsSum`

### `time-in-heart-rate-zone`

Time spent in each heart-rate zone.

- API channel: `v4`
- Record type: `interval`
- Official operations: `list`, `reconcile`, `rollup`, `dailyRollup`
- OAuth scopes: `.activity_and_fitness.readonly`
- Filter name: `time_in_heart_rate_zone`
- Time field: `interval_start`
- Key fields: `heartRateZoneType`, `timeInHeartRateZone`

### `vo2-max`

VO2 max samples (ml/min/kg).

- API channel: `v4`
- Record type: `sample`
- Official operations: `list`, `reconcile`
- OAuth scopes: `.activity_and_fitness.readonly`
- Filter name: `vo2_max`
- Time field: `sample_physical`
- Key fields: `vo2Max`, `measurementMethod`
- Gotchas:
  - no rollUp support; use daily-vo2-max for daily aggregates

### `run-vo2-max`

Running-specific VO2 max samples (ml/min/kg).

- API channel: `v4`
- Record type: `sample`
- Official operations: `list`, `reconcile`, `rollup`, `dailyRollup`
- OAuth scopes: `.activity_and_fitness.readonly`
- Filter name: `run_vo2_max`
- Time field: `sample_physical`
- Key fields: `runVo2Max`

### `running-vertical-oscillation`

Running vertical oscillation in millimeters.

- API channel: `v4beta`
- Record type: `sample`
- Official operations: `list`, `reconcile`, `rollup`, `dailyRollup`
- OAuth scopes: `.activity_and_fitness.readonly`
- Filter name: `running_vertical_oscillation`
- Time field: `sample_physical`
- Key fields: `millimeters`
- Gotchas:
  - v4beta endpoint required
  - compatible with selected Pixel Watch models

### `stride-length`

Stride length samples in millimeters.

- API channel: `v4beta`
- Record type: `sample`
- Official operations: `list`, `reconcile`, `rollup`, `dailyRollup`
- OAuth scopes: `.activity_and_fitness.readonly`
- Filter name: `stride_length`
- Time field: `sample_physical`
- Key fields: `millimeters`
- Gotchas:
  - v4beta endpoint required
  - compatible with selected Pixel Watch models

### `step-cadence`

Step cadence samples in steps per minute.

- API channel: `v4beta`
- Record type: `sample`
- Official operations: `list`, `reconcile`, `rollup`, `dailyRollup`
- OAuth scopes: `.activity_and_fitness.readonly`
- Filter name: `step_cadence`
- Time field: `sample_physical`
- Key fields: `stepsPerMinute`
- Gotchas:
  - v4beta endpoint required
  - compatible with selected Pixel Watch models

### `speed`

Instantaneous speed samples in millimeters per second.

- API channel: `v4beta`
- Record type: `sample`
- Official operations: `list`, `reconcile`, `rollup`, `dailyRollup`
- OAuth scopes: `.activity_and_fitness.readonly`
- Filter name: `speed`
- Time field: `sample_physical`
- Key fields: `millimetersPerSecond`
- Gotchas:
  - v4beta endpoint required

### `daily-vo2-max`

Daily VO2 max aggregate (ml/min/kg).

- API channel: `v4`
- Record type: `daily`
- Official operations: `list`, `reconcile`
- OAuth scopes: `.activity_and_fitness.readonly`
- Filter name: `daily_vo2_max`
- Time field: `daily`
- Key fields: `vo2Max`, `cardioFitnessLevel`, `vo2MaxCovariance`, `estimated`
- Gotchas:
  - already daily; filter on .date (YYYY-MM-DD)

### `exercise`

Exercise sessions with type, duration, and metrics.

- API channel: `v4`
- Record type: `session`
- Official operations: `list`, `get`, `reconcile`, `create`, `update`, `batchDelete`
- OAuth scopes: `.activity_and_fitness.readonly`, `.activity_and_fitness.writeonly`
- Filter name: `exercise`
- Time field: `interval_civil_start`
- Key fields: `exerciseType`, `metricsSummary`, `activeDuration`, `splits`, `splitSummaries`, `exerciseEvents`
- Gotchas:
  - page size capped at 25
  - filter uses exercise.interval.civil_start_time (date)
  - exportable to TCX via export_exercise_tcx

### `floors`

Floors climbed aggregates.

- API channel: `v4`
- Record type: `interval`
- Official operations: `reconcile`, `rollup`, `dailyRollup`
- OAuth scopes: `.activity_and_fitness.readonly`
- Filter name: `floors`
- Time field: `interval_start`
- Key fields: `count`, `countSum`
- Gotchas:
  - no list support; use reconcile/rollUp/dailyRollUp

### `total-calories`

Total (resting + active) calories burned aggregates.

- API channel: `v4`
- Record type: `interval`
- Official operations: `rollup`, `dailyRollup`
- OAuth scopes: `.activity_and_fitness.readonly`
- Filter name: `total_calories`
- Time field: `interval_start`
- Key fields: `kcalSum`
- Gotchas:
  - no list support; use rollUp/dailyRollUp
  - 14-day rollup range limit

### `calories-in-heart-rate-zone`

Calories burned per heart-rate zone aggregates.

- API channel: `v4`
- Record type: `interval`
- Official operations: `rollup`, `dailyRollup`
- OAuth scopes: `.activity_and_fitness.readonly`
- Filter name: `calories_in_heart_rate_zone`
- Time field: `interval_start`
- Key fields: `caloriesInHeartRateZones`
- Gotchas:
  - no list support; use rollUp/dailyRollUp
  - 14-day rollup range limit


## Body

### `weight`

Body weight samples (weightGrams; grams).

- API channel: `v4`
- Record type: `sample`
- Official operations: `list`, `get`, `reconcile`, `rollup`, `dailyRollup`, `create`, `update`, `batchDelete`
- OAuth scopes: `.health_metrics_and_measurements.readonly`, `.health_metrics_and_measurements.writeonly`
- Filter name: `weight`
- Time field: `sample_physical`
- Key fields: `weightGrams`
- Gotchas:
  - writable via add_weight_sample

### `height`

Body height samples (heightMillimeters; millimeters).

- API channel: `v4`
- Record type: `sample`
- Official operations: `list`, `get`, `reconcile`, `create`, `update`, `batchDelete`
- OAuth scopes: `.health_metrics_and_measurements.readonly`, `.health_metrics_and_measurements.writeonly`
- Filter name: `height`
- Time field: `sample_physical`
- Key fields: `heightMillimeters`
- Gotchas:
  - no rollUp support; one summary per eligible sleep session; sample timestamp equals endTime, so use an upper bound strictly after endTime
  - writable via create/update/batchDelete

### `body-fat`

Body fat percentage samples.

- API channel: `v4`
- Record type: `sample`
- Official operations: `list`, `get`, `reconcile`, `rollup`, `dailyRollup`, `create`, `update`, `batchDelete`
- OAuth scopes: `.health_metrics_and_measurements.readonly`, `.health_metrics_and_measurements.writeonly`
- Filter name: `body_fat`
- Time field: `sample_physical`
- Key fields: `percentage`
- Gotchas:
  - writable via create/update/batchDelete


## Cardiac

### `heart-rate`

Instantaneous heart-rate samples (BPM).

- API channel: `v4`
- Record type: `sample`
- Official operations: `list`, `reconcile`, `rollup`, `dailyRollup`
- OAuth scopes: `.health_metrics_and_measurements.readonly`
- Filter name: `heart_rate`
- Time field: `sample_physical`
- Key fields: `beatsPerMinute`, `beatsPerMinuteAvg`, `beatsPerMinuteMax`, `beatsPerMinuteMin`
- Gotchas:
  - 14-day rollup range limit

### `heart-rate-notification`

High or low heart-rate notification episodes.

- API channel: `v4beta`
- Record type: `interval`
- Official operations: `list`, `get`
- OAuth scopes: `.health_metrics_and_measurements.readonly`
- Filter name: `heart_rate_notification`
- Time field: `interval_start`
- Key fields: `notificationType`, `triggerValueBeatsPerMinute`, `thresholdBeatsPerMinute`
- Gotchas:
  - v4beta endpoint required
  - read-only notification events

### `heart-rate-variability`

HRV (RMSSD) samples in milliseconds.

- API channel: `v4`
- Record type: `sample`
- Official operations: `list`, `reconcile`
- OAuth scopes: `.health_metrics_and_measurements.readonly`
- Filter name: `heart_rate_variability`
- Time field: `sample_physical`
- Key fields: `rootMeanSquareOfSuccessiveDifferencesMilliseconds`, `standardDeviationMilliseconds`
- Gotchas:
  - no rollUp support; use daily-heart-rate-variability for daily aggregates; Fitbit/Pixel Watch 5-minute samples require eligible sleep sessions of at least 3 hours

### `daily-resting-heart-rate`

Daily resting heart rate (BPM).

- API channel: `v4`
- Record type: `daily`
- Official operations: `list`, `reconcile`
- OAuth scopes: `.health_metrics_and_measurements.readonly`
- Filter name: `daily_resting_heart_rate`
- Time field: `daily`
- Key fields: `beatsPerMinute`
- Gotchas:
  - already daily; filter on .date (YYYY-MM-DD) using the local wake date; sleep sessions under 3 hours do not produce metrics; same-day naps use the primary sleep, but date is the UTC calendar date of sleep endTime rather than local wake date; query one day before through one day after when timezone ambiguity matters using the local wake date; sleep sessions under 3 hours do not produce metrics; same-day naps use the primary sleep

### `daily-heart-rate-variability`

Daily HRV aggregate (RMSSD avg, ms).

- API channel: `v4`
- Record type: `daily`
- Official operations: `list`, `reconcile`
- OAuth scopes: `.health_metrics_and_measurements.readonly`
- Filter name: `daily_heart_rate_variability`
- Time field: `daily`
- Key fields: `averageHeartRateVariabilityMilliseconds`, `deepSleepRootMeanSquareOfSuccessiveDifferencesMilliseconds`, `entropy`, `nonRemHeartRateBeatsPerMinute`
- Gotchas:
  - already daily; filter on .date (YYYY-MM-DD)

### `daily-heart-rate-zones`

Daily time-in-heart-rate-zone aggregate.

- API channel: `v4`
- Record type: `daily`
- Official operations: `list`, `reconcile`
- OAuth scopes: `.health_metrics_and_measurements.readonly`
- Filter name: `daily_heart_rate_zones`
- Time field: `daily`
- Key fields: `heartRateZones`
- Gotchas:
  - already daily; filter on .date (YYYY-MM-DD)


## Clinical

### `irregular-rhythm-notification`

Irregular rhythm (AFib) notification events.

- API channel: `v4`
- Record type: `session`
- Official operations: `list`
- OAuth scopes: `.irn.readonly`
- Filter name: `irregular_rhythm_notification`
- Time field: `interval_civil_start`
- Key fields: `alertWindows`, `medicalDeviceInfo`
- Gotchas:
  - filter uses irregular_rhythm_notification.interval.civil_start_time (date)
  - list-only; no reconcile support

### `electrocardiogram`

ECG recordings with classification and signal.

- API channel: `v4`
- Record type: `session`
- Official operations: `list`
- OAuth scopes: `.ecg.readonly`
- Filter name: `electrocardiogram`
- Time field: `interval_start`
- Key fields: `resultClassification`, `waveformSamples`, `samplingFrequencyHertz`, `beatsPerMinuteAvg`, `leadNumber`
- Gotchas:
  - filter supports >= only, no upper bound
  - list-only; no reconcile support


## Mindfulness

### `mindfulness-session`

Mindfulness sessions such as meditation or guided breathing.

- API channel: `v4beta`
- Record type: `session`
- Official operations: `list`, `get`, `reconcile`, `rollup`, `dailyRollup`
- OAuth scopes: `.mindfulness.readonly`, `.health_metrics_and_measurements.readonly`
- Filter name: `mindfulness_session`
- Time field: `interval_civil_start`
- Key fields: `interval`, `pauseIntervals`, `heartRateSummary`
- Gotchas:
  - v4beta endpoint required
  - filter uses mindfulness_session.interval.civil_start_time
  - heartRateSummary requires health_metrics_and_measurements.readonly in addition to mindfulness.readonly

### `moods`

Logged mood and valence samples.

- API channel: `v4`
- Record type: `sample`
- Official operations: `create`, `update`, `batchDelete`
- OAuth scopes: `.mindfulness.writeonly`
- Filter name: `moods`
- Time field: `sample_physical`
- Key fields: `moods`, `valences`
- Gotchas:
  - write-only catalog entry: create/update/batchDelete only
  - requires mindfulness.writeonly


## Nutrition

### `blood-glucose`

Blood glucose samples (mg/dL), with measurement timing/source context.

- API channel: `v4`
- Record type: `sample`
- Official operations: `list`, `get`, `reconcile`, `rollup`, `dailyRollup`
- OAuth scopes: `.health_metrics_and_measurements.readonly`
- Filter name: `blood_glucose`
- Time field: `sample_physical`
- Key fields: `bloodGlucoseMilligramsPerDeciliter`, `measurementTiming`, `specimen`, `measurementSource`, `mealType`
- Gotchas:
  - unit depends on user settings

### `hydration-log`

Hydration events with amount consumed and time interval.

- API channel: `v4`
- Record type: `session`
- Official operations: `list`, `get`, `reconcile`, `rollup`, `dailyRollup`, `create`, `update`, `batchDelete`
- OAuth scopes: `.nutrition.readonly`, `.nutrition.writeonly`
- Filter name: `hydration_log`
- Time field: `interval_civil_start`
- Key fields: `amountConsumed`, `interval`
- Gotchas:
  - amountConsumed is stored in milliliters
  - filter uses hydration_log.interval.civil_start_time (date)

### `nutrition-log`

Meal logs with meal type, foods, serving, energy, and nutrients.

- API channel: `v4`
- Record type: `session`
- Official operations: `list`, `get`, `reconcile`, `rollup`, `dailyRollup`, `create`, `update`, `batchDelete`
- OAuth scopes: `.nutrition.readonly`, `.nutrition.writeonly`
- Filter name: `nutrition_log`
- Time field: `interval_civil_start`
- Key fields: `mealType`, `foodDisplayName`, `nutrients`, `energy`, `totalCarbohydrate`, `totalFat`, `energyFromFat`, `serving`, `food`
- Gotchas:
  - anonymous food logs are not editable in Google Health
  - nutrient quantities are stored in grams
  - filter uses nutrition_log.interval.civil_start_time (date)

### `food`

Reference catalog of foods.

- API channel: `v4`
- Record type: `food`
- Official operations: `list`, `get`
- OAuth scopes: `.nutrition.readonly`
- Filter name: `food`
- Time field: `none`
- Key fields: `displayName`, `brand`, `nutrients`, `energyAvg`, `totalCarbohydrate`, `totalFat`, `defaultServing`, `servings`
- Gotchas:
  - reference catalog, no time filter

### `food-measurement-unit`

Reference catalog of food measurement units.

- API channel: `v4`
- Record type: `food`
- Official operations: `list`, `get`
- OAuth scopes: `.nutrition.readonly`
- Filter name: `food_measurement_unit`
- Time field: `none`
- Key fields: `displayName`, `pluralDisplayName`
- Gotchas:
  - reference catalog, no time filter


## Oxygen

### `oxygen-saturation`

Blood oxygen saturation (SpO2) samples, percentage.

- API channel: `v4`
- Record type: `sample`
- Official operations: `list`, `reconcile`
- OAuth scopes: `.health_metrics_and_measurements.readonly`
- Filter name: `oxygen_saturation`
- Time field: `sample_physical`
- Key fields: `percentage`
- Gotchas:
  - no rollUp support; use daily-oxygen-saturation for daily aggregates; minute-level samples are validated and can be sparse

### `daily-oxygen-saturation`

Daily SpO2 aggregate (percentage avg).

- API channel: `v4`
- Record type: `daily`
- Official operations: `list`, `reconcile`
- OAuth scopes: `.health_metrics_and_measurements.readonly`
- Filter name: `daily_oxygen_saturation`
- Time field: `daily`
- Key fields: `averagePercentage`, `lowerBoundPercentage`, `upperBoundPercentage`, `standardDeviationPercentage`
- Gotchas:
  - already daily; filter on .date (YYYY-MM-DD)


## Reproductive

### `menstrual-period`

Manually logged menstrual period intervals.

- API channel: `v4`
- Record type: `interval`
- Official operations: `create`, `update`, `batchDelete`
- OAuth scopes: `.reproductive_health.writeonly`
- Filter name: `menstrual_period`
- Time field: `interval_start`
- Key fields: `interval`, `notes`
- Gotchas:
  - write-only catalog entry: create/update/batchDelete only
  - requires reproductive_health.writeonly

### `ovulation-test`

Ovulation test results.

- API channel: `v4`
- Record type: `sample`
- Official operations: `create`, `update`, `batchDelete`
- OAuth scopes: `.reproductive_health.writeonly`
- Filter name: `ovulation_test`
- Time field: `sample_physical`
- Key fields: `result`, `testType`
- Gotchas:
  - write-only catalog entry: create/update/batchDelete only
  - requires reproductive_health.writeonly


## Respiratory

### `respiratory-rate-sleep-summary`

Per-sleep-stage respiratory rate summary (breaths/min).

- API channel: `v4`
- Record type: `sample`
- Official operations: `list`, `reconcile`
- OAuth scopes: `.health_metrics_and_measurements.readonly`
- Filter name: `respiratory_rate_sleep_summary`
- Time field: `sample_physical`
- Key fields: `deepSleepStats`, `lightSleepStats`, `remSleepStats`, `fullSleepStats`
- Gotchas:
  - no rollUp support

### `daily-respiratory-rate`

Daily respiratory rate aggregate (breaths/min).

- API channel: `v4`
- Record type: `daily`
- Official operations: `list`, `reconcile`
- OAuth scopes: `.health_metrics_and_measurements.readonly`
- Filter name: `daily_respiratory_rate`
- Time field: `daily`
- Key fields: `breathsPerMinute`
- Gotchas:
  - already daily; filter on .date (YYYY-MM-DD)


## Sleep

### `daily-sleep-temperature-derivations`

Nightly skin/sleep temperature deviation from baseline (Celsius).

- API channel: `v4`
- Record type: `daily`
- Official operations: `list`, `reconcile`
- OAuth scopes: `.health_metrics_and_measurements.readonly`
- Filter name: `daily_sleep_temperature_derivations`
- Time field: `daily`
- Key fields: `nightlyTemperatureCelsius`, `baselineTemperatureCelsius`, `relativeNightlyStddev30dCelsius`
- Gotchas:
  - already daily; filter on .date (YYYY-MM-DD)

### `sleep`

Sleep sessions with stages and summary.

- API channel: `v4`
- Record type: `session`
- Official operations: `list`, `get`, `reconcile`, `create`, `update`, `batchDelete`
- OAuth scopes: `.sleep.readonly`, `.sleep.writeonly`
- Filter name: `sleep`
- Time field: `interval_end`
- Key fields: `stages`, `summary`, `type`, `shortAwakenings`, `outOfBedSegments`
- Gotchas:
  - page size capped at 25
  - filter on sleep.interval.end_time (or civil_end_time), not start_time


## Symptoms

### `symptoms`

User-logged physical symptom samples.

- API channel: `v4`
- Record type: `sample`
- Official operations: `create`, `update`, `batchDelete`
- OAuth scopes: `.logged_symptoms.writeonly`
- Filter name: `symptoms`
- Time field: `sample_physical`
- Key fields: `symptoms`
- Gotchas:
  - write-only catalog entry: create/update/batchDelete only
  - requires logged_symptoms.writeonly


## Temperature

### `core-body-temperature`

Core body temperature samples (temperatureCelsius).

- API channel: `v4`
- Record type: `sample`
- Official operations: `list`, `get`, `reconcile`, `rollup`, `dailyRollup`
- OAuth scopes: `.health_metrics_and_measurements.readonly`
- Filter name: `core_body_temperature`
- Time field: `sample_physical`
- Key fields: `temperatureCelsius`, `measurementLocation`

### `skin-temperature-sensors`

Multi-sensor skin temperature readings.

- API channel: `v4beta`
- Record type: `sample`
- Official operations: `list`
- OAuth scopes: `.health_metrics_and_measurements.readonly`
- Filter name: `skin_temperature_sensors`
- Time field: `sample_physical`
- Key fields: `sensorData`
- Gotchas:
  - v4beta endpoint required
  - list-only beta data type
