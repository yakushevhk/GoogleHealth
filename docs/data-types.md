# Google Health Data Types

<!-- GENERATED FROM spec/ BY scripts/generate-docs.py; edit the Rust reference/spec and regenerate instead of editing this file. -->

The registry contains **39 data types**. Filter names are snake_case; API data-type IDs are kebab-case. `time_field` determines the AIP-160 filter field used by `list_data_points` and sync tools.

## Capability matrix

| Type | Category | List | Rollup | Daily rollup | Writable | Reconcilable | Time field | Page cap | Range days |
|------|----------|:----:|:------:|:------------:|:--------:|:------------:|------------|---------:|-----------:|
| `steps` | activity | yes | yes | yes | — | yes | `interval_start` | 10000 | 90 |
| `active-energy-burned` | activity | yes | yes | yes | — | yes | `interval_start` | 10000 | 90 |
| `distance` | activity | yes | yes | yes | — | yes | `interval_start` | 10000 | 90 |
| `active-minutes` | activity | yes | yes | yes | — | yes | `interval_start` | 10000 | 14 |
| `active-zone-minutes` | activity | yes | yes | yes | — | yes | `interval_start` | 10000 | 90 |
| `activity-level` | activity | yes | yes | yes | — | yes | `interval_start` | 10000 | 90 |
| `altitude` | activity | yes | yes | yes | — | yes | `interval_start` | 10000 | 90 |
| `sedentary-period` | activity | yes | yes | yes | — | yes | `interval_start` | 10000 | 90 |
| `swim-lengths-data` | activity | yes | yes | yes | — | yes | `interval_start` | 10000 | 90 |
| `time-in-heart-rate-zone` | activity | yes | yes | yes | — | yes | `interval_start` | 10000 | 90 |
| `heart-rate` | cardiac | yes | yes | yes | — | yes | `sample_physical` | 10000 | 14 |
| `weight` | body | yes | yes | yes | yes | yes | `sample_physical` | 10000 | 90 |
| `height` | body | yes | — | — | — | yes | `sample_physical` | 10000 | 90 |
| `body-fat` | body | yes | yes | yes | — | yes | `sample_physical` | 10000 | 90 |
| `blood-glucose` | nutrition | yes | yes | yes | — | yes | `sample_physical` | 10000 | 90 |
| `core-body-temperature` | temperature | yes | yes | yes | — | yes | `sample_physical` | 10000 | 90 |
| `heart-rate-variability` | cardiac | yes | — | — | — | yes | `sample_physical` | 10000 | 90 |
| `oxygen-saturation` | oxygen | yes | — | — | — | yes | `sample_physical` | 10000 | 90 |
| `respiratory-rate-sleep-summary` | respiratory | yes | — | — | — | yes | `sample_physical` | 10000 | 90 |
| `vo2-max` | activity | yes | — | — | — | yes | `sample_physical` | 10000 | 90 |
| `run-vo2-max` | activity | yes | yes | yes | — | yes | `sample_physical` | 10000 | 90 |
| `daily-resting-heart-rate` | cardiac | yes | — | — | — | yes | `daily` | 10000 | 90 |
| `daily-heart-rate-variability` | cardiac | yes | — | — | — | yes | `daily` | 10000 | 90 |
| `daily-heart-rate-zones` | cardiac | yes | — | — | — | yes | `daily` | 10000 | 90 |
| `daily-oxygen-saturation` | oxygen | yes | — | — | — | yes | `daily` | 10000 | 90 |
| `daily-respiratory-rate` | respiratory | yes | — | — | — | yes | `daily` | 10000 | 90 |
| `daily-sleep-temperature-derivations` | sleep | yes | — | — | — | yes | `daily` | 10000 | 90 |
| `daily-vo2-max` | activity | yes | — | — | — | yes | `daily` | 10000 | 90 |
| `sleep` | sleep | yes | — | — | yes | yes | `interval_end` | 25 | 90 |
| `exercise` | activity | yes | — | — | yes | yes | `interval_civil_start` | 25 | 90 |
| `hydration-log` | nutrition | yes | yes | yes | yes | yes | `interval_civil_start` | 10000 | 90 |
| `nutrition-log` | nutrition | yes | yes | yes | yes | yes | `interval_civil_start` | 10000 | 90 |
| `irregular-rhythm-notification` | clinical | yes | — | — | — | yes | `interval_civil_start` | 10000 | 90 |
| `electrocardiogram` | clinical | yes | — | — | — | yes | `interval_start` | 10000 | 90 |
| `food` | nutrition | yes | — | — | — | — | `none` | 10000 | 90 |
| `food-measurement-unit` | nutrition | yes | — | — | — | — | `none` | 10000 | 90 |
| `floors` | activity | — | yes | yes | — | — | `interval_start` | 10000 | 90 |
| `total-calories` | nutrition | — | yes | yes | — | — | `interval_start` | 10000 | 14 |
| `calories-in-heart-rate-zone` | cardiac | — | yes | yes | — | — | `interval_start` | 10000 | 14 |

## Activity

### `steps`

Step counts over time intervals.

- Filter name: `steps`
- Time field: `interval_start`
- Key fields: `countSum`
- Gotchas:
  - list returns intervals WITHOUT values; use dailyRollUp for totals

### `active-energy-burned`

Active (exercise) calories burned over intervals.

- Filter name: `active_energy_burned`
- Time field: `interval_start`
- Key fields: `kcalSum`
- Gotchas:
  - list returns intervals WITHOUT values; use rollUp/dailyRollUp for kcalSum

### `distance`

Distance travelled over intervals (millimeters).

- Filter name: `distance`
- Time field: `interval_start`
- Key fields: `millimetersSum`
- Gotchas:
  - values are in millimeters; divide by 1_000_000 for km

### `active-minutes`

Active minutes bucketed by activity level.

- Filter name: `active_minutes`
- Time field: `interval_start`
- Key fields: `activeMinutesRollupByActivityLevel`
- Gotchas:
  - 14-day rollup range limit

### `active-zone-minutes`

Minutes spent in fat-burn / cardio / peak heart-rate zones.

- Filter name: `active_zone_minutes`
- Time field: `interval_start`
- Key fields: `sumInFatBurnHeartZone`, `sumInCardioHeartZone`, `sumInPeakHeartZone`

### `activity-level`

Discrete activity-level segments (still, walking, running, ...).

- Filter name: `activity_level`
- Time field: `interval_start`
- Key fields: `activityLevel`

### `altitude`

Altitude readings over intervals (meters).

- Filter name: `altitude`
- Time field: `interval_start`
- Key fields: `metersAvg`, `metersMax`, `metersMin`

### `sedentary-period`

Continuous sedentary (inactive) periods.

- Filter name: `sedentary_period`
- Time field: `interval_start`
- Key fields: `interval`

### `swim-lengths-data`

Swim pool-length counts per interval.

- Filter name: `swim_lengths_data`
- Time field: `interval_start`
- Key fields: `swimLengthsSum`

### `time-in-heart-rate-zone`

Time spent in each heart-rate zone.

- Filter name: `time_in_heart_rate_zone`
- Time field: `interval_start`
- Key fields: `timeInHeartRateZone`

### `vo2-max`

VO2 max samples (ml/min/kg).

- Filter name: `vo2_max`
- Time field: `sample_physical`
- Key fields: `millilitersPerMinuteKilogramMax`
- Gotchas:
  - no rollUp support; use daily-vo2-max for daily aggregates

### `run-vo2-max`

Running-specific VO2 max samples (ml/min/kg).

- Filter name: `run_vo2_max`
- Time field: `sample_physical`
- Key fields: `millilitersPerMinuteKilogramMax`

### `daily-vo2-max`

Daily VO2 max aggregate (ml/min/kg).

- Filter name: `daily_vo2_max`
- Time field: `daily`
- Key fields: `millilitersPerMinuteKilogramMax`
- Gotchas:
  - already daily; filter on .date (YYYY-MM-DD)

### `exercise`

Exercise sessions with type, duration, and metrics.

- Filter name: `exercise`
- Time field: `interval_civil_start`
- Key fields: `exerciseType`, `metrics`, `duration`
- Gotchas:
  - page size capped at 25
  - filter uses exercise.interval.civil_start_time (date)
  - exportable to TCX via export_exercise_tcx

### `floors`

Floors climbed aggregates.

- Filter name: `floors`
- Time field: `interval_start`
- Key fields: `floorsSum`
- Gotchas:
  - rollup-only, no list support


## Body

### `weight`

Body weight samples (kilograms).

- Filter name: `weight`
- Time field: `sample_physical`
- Key fields: `kilograms`
- Gotchas:
  - writable via add_weight_sample

### `height`

Height samples (meters).

- Filter name: `height`
- Time field: `sample_physical`
- Key fields: `meters`
- Gotchas:
  - no rollUp support

### `body-fat`

Body fat percentage samples.

- Filter name: `body_fat`
- Time field: `sample_physical`
- Key fields: `percentage`


## Cardiac

### `heart-rate`

Instantaneous heart-rate samples (BPM).

- Filter name: `heart_rate`
- Time field: `sample_physical`
- Key fields: `beatsPerMinute`, `beatsPerMinuteAvg`, `beatsPerMinuteMax`, `beatsPerMinuteMin`
- Gotchas:
  - 14-day rollup range limit

### `heart-rate-variability`

HRV (RMSSD) samples in milliseconds.

- Filter name: `heart_rate_variability`
- Time field: `sample_physical`
- Key fields: `rootMeanSquareOfSuccessiveDifferencesMilliseconds`
- Gotchas:
  - no rollUp support; use daily-heart-rate-variability for daily aggregates

### `daily-resting-heart-rate`

Daily resting heart rate (BPM).

- Filter name: `daily_resting_heart_rate`
- Time field: `daily`
- Key fields: `beatsPerMinute`
- Gotchas:
  - already daily; filter on .date (YYYY-MM-DD)

### `daily-heart-rate-variability`

Daily HRV aggregate (RMSSD avg, ms).

- Filter name: `daily_heart_rate_variability`
- Time field: `daily`
- Key fields: `rootMeanSquareOfSuccessiveDifferencesMillisecondsAvg`
- Gotchas:
  - already daily; filter on .date (YYYY-MM-DD)

### `daily-heart-rate-zones`

Daily time-in-heart-rate-zone aggregate.

- Filter name: `daily_heart_rate_zones`
- Time field: `daily`
- Key fields: `timeInHeartRateZone`
- Gotchas:
  - already daily; filter on .date (YYYY-MM-DD)

### `calories-in-heart-rate-zone`

Calories burned per heart-rate zone aggregates.

- Filter name: `calories_in_heart_rate_zone`
- Time field: `interval_start`
- Key fields: `caloriesInHeartRateZone`
- Gotchas:
  - rollup-only, no list support
  - 14-day rollup range limit


## Clinical

### `irregular-rhythm-notification`

Irregular rhythm (AFib) notification events.

- Filter name: `irregular_rhythm_notification`
- Time field: `interval_civil_start`
- Key fields: `interval`
- Gotchas:
  - filter uses irregular_rhythm_notification.interval.civil_start_time (date)

### `electrocardiogram`

ECG recordings with classification and signal.

- Filter name: `electrocardiogram`
- Time field: `interval_start`
- Key fields: `classification`, `signal`
- Gotchas:
  - filter supports >= only, no upper bound


## Nutrition

### `blood-glucose`

Blood glucose samples.

- Filter name: `blood_glucose`
- Time field: `sample_physical`
- Key fields: `millimolesPerLiter`, `milligramsPerDeciliter`
- Gotchas:
  - unit depends on user settings

### `hydration-log`

Hydration events (time only).

- Filter name: `hydration_log`
- Time field: `interval_civil_start`
- Key fields: `interval`
- Gotchas:
  - API v4 does not support volume recording; time only
  - filter uses hydration_log.interval.civil_start_time (date)

### `nutrition-log`

Meal events (meal type and time only).

- Filter name: `nutrition_log`
- Time field: `interval_civil_start`
- Key fields: `mealType`, `interval`
- Gotchas:
  - API v4 does not support nutrient recording; meal type and time only
  - filter uses nutrition_log.interval.civil_start_time (date)

### `food`

Reference catalog of foods.

- Filter name: `food`
- Time field: `none`
- Key fields: `foodName`
- Gotchas:
  - reference catalog, no time filter

### `food-measurement-unit`

Reference catalog of food measurement units.

- Filter name: `food_measurement_unit`
- Time field: `none`
- Key fields: `measurementUnit`
- Gotchas:
  - reference catalog, no time filter

### `total-calories`

Total (resting + active) calories burned aggregates.

- Filter name: `total_calories`
- Time field: `interval_start`
- Key fields: `kcalSum`
- Gotchas:
  - rollup-only, no list support
  - 14-day rollup range limit


## Oxygen

### `oxygen-saturation`

Blood oxygen saturation (SpO2) samples, percentage.

- Filter name: `oxygen_saturation`
- Time field: `sample_physical`
- Key fields: `percentage`
- Gotchas:
  - no rollUp support; use daily-oxygen-saturation for daily aggregates

### `daily-oxygen-saturation`

Daily SpO2 aggregate (percentage avg).

- Filter name: `daily_oxygen_saturation`
- Time field: `daily`
- Key fields: `percentageAvg`
- Gotchas:
  - already daily; filter on .date (YYYY-MM-DD)


## Respiratory

### `respiratory-rate-sleep-summary`

Per-sleep-stage respiratory rate summary (breaths/min).

- Filter name: `respiratory_rate_sleep_summary`
- Time field: `sample_physical`
- Key fields: `breathsPerMinuteDeepSleep`, `breathsPerMinuteLightSleep`, `breathsPerMinuteRemSleep`
- Gotchas:
  - no rollUp support

### `daily-respiratory-rate`

Daily respiratory rate aggregate (breaths/min).

- Filter name: `daily_respiratory_rate`
- Time field: `daily`
- Key fields: `breathsPerMinuteAvg`
- Gotchas:
  - already daily; filter on .date (YYYY-MM-DD)


## Sleep

### `daily-sleep-temperature-derivations`

Nightly skin/sleep temperature deviation from baseline (Celsius).

- Filter name: `daily_sleep_temperature_derivations`
- Time field: `daily`
- Key fields: `deviationFromBaselineCelsius`
- Gotchas:
  - already daily; filter on .date (YYYY-MM-DD)

### `sleep`

Sleep sessions with stages and summary.

- Filter name: `sleep`
- Time field: `interval_end`
- Key fields: `stages`, `minutesAsleep`, `minutesInSleepPeriod`, `sleepType`
- Gotchas:
  - page size capped at 25
  - filter on sleep.interval.end_time (or civil_end_time), not start_time


## Temperature

### `core-body-temperature`

Core body temperature samples (Celsius).

- Filter name: `core_body_temperature`
- Time field: `sample_physical`
- Key fields: `celsius`
