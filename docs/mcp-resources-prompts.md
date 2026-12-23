# MCP Resources and Prompts

<!-- GENERATED FROM spec/ BY scripts/generate-docs.py; edit the Rust reference/spec and regenerate instead of editing this file. -->

## Resources

| URI | Name | MIME type | Description |
|-----|------|-----------|-------------|
| `health://profile` | Health Profile | `application/json` | Google Health user profile (name, birth date, gender) |
| `health://settings` | Health Settings | `application/json` | Google Health settings (units, preferences) |
| `health://devices` | Paired Devices | `application/json` | Devices paired with the Google Health account |

## Resource templates

| URI template | Name | MIME type | Description |
|--------------|------|-----------|-------------|
| `health://summary/{date}` | Daily Summary | `application/json` | Full daily health summary for a date (YYYY-MM-DD) |

## Prompts

### `health_weekly_review` — Weekly Health Review

Comprehensive 7-day health, sleep, and workout review

| Argument | Required | Description |
|----------|:--------:|-------------|
| `end_date` | no | End date in YYYY-MM-DD format (defaults to today) |

### `sleep_quality_analysis` — Sleep Quality Analysis

Detailed sleep stages, HRV, and recovery analysis

| Argument | Required | Description |
|----------|:--------:|-------------|
| `days` | no | Number of past days to analyze (default 7) |

### `workout_summary` — Workout Summary

Exercise sessions and heart rate zone breakdown

| Argument | Required | Description |
|----------|:--------:|-------------|
| `days` | no | Number of past days to analyze (default 7) |
