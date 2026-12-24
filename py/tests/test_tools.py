"""Unit tests for pure helpers and validation — parity with go/tools_test.go + go/types_test.go."""

import asyncio
import os
import sys
import unittest

os.environ.setdefault("GOOGLE_CLIENT_ID", "test")
os.environ.setdefault("GOOGLE_CLIENT_SECRET", "test")
os.environ.setdefault("GOOGLE_REFRESH_TOKEN", "test")

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from google_health_mcp.tools import (
    TOOL_HANDLERS,
    _build_filter,
    _check_point_id,
    _check_segment,
    _num,
    _pagination_hint,
    _simplify,
    _valid_utc_offset,
)
from google_health_mcp.types import (
    DATA_TYPES,
    api_version_for_type,
    categories,
    find_type,
)


class TestRegistry(unittest.TestCase):
    def test_has_50_types(self):
        self.assertEqual(len(DATA_TYPES), 50)

    def test_ids_unique_and_kebab(self):
        ids = [t.id for t in DATA_TYPES]
        self.assertEqual(len(ids), len(set(ids)))
        for i in ids:
            self.assertRegex(i, r"^[a-z0-9-]+$")

    def test_filter_name_matches_id(self):
        for t in DATA_TYPES:
            self.assertEqual(t.filter_name, t.id.replace("-", "_"))

    def test_find_type(self):
        self.assertEqual(find_type("steps").id, "steps")
        self.assertIsNone(find_type("nope"))

    def test_page_caps(self):
        self.assertEqual(find_type("sleep").page_cap, 25)
        self.assertEqual(find_type("exercise").page_cap, 25)
        self.assertEqual(find_type("steps").page_cap, 10000)

    def test_rollup_only_not_listable(self):
        for tid in ("floors", "total-calories", "calories-in-heart-rate-zone"):
            t = find_type(tid)
            self.assertFalse(t.listable)
            self.assertTrue(t.rollup)

    def test_categories_no_dupes(self):
        cats = categories()
        self.assertTrue(cats)
        self.assertEqual(len(cats), len(set(cats)))

    def test_35_handlers(self):
        self.assertEqual(len(TOOL_HANDLERS), 35)


class TestPathSafety(unittest.TestCase):
    def test_segment_ok(self):
        for s in ("steps", "heart-rate", "abc_123", "ABC"):
            self.assertIsNone(_check_segment(s, "data_type"))

    def test_segment_rejects_escapes(self):
        for s in ("", "../profile", "a%2Fb", "a/b", "a b", "a?b", ".", ".."):
            self.assertIsNotNone(_check_segment(s, "data_type"))
            self.assertIn("error", _check_segment(s, "data_type"))

    def test_point_id(self):
        self.assertIsNone(_check_point_id("abc-123"))
        self.assertIsNone(_check_point_id("users/me/dataTypes/steps/dataPoints/abc"))
        self.assertIsNone(_check_point_id("users/123/dataTypes/sleep/dataPoints/x"))
        self.assertIsNotNone(_check_point_id("a/b"))
        self.assertIsNotNone(_check_point_id("users/me/dataTypes/steps"))

    def test_handlers_reject_injection(self):
        async def run():
            r = await TOOL_HANDLERS["list_data_points"](None, {"data_type": "../profile"})
            self.assertIn("error", r)
            r = await TOOL_HANDLERS["get_paired_device"](None, {"device_id": "a%2Fb"})
            self.assertIn("error", r)
            r = await TOOL_HANDLERS["batch_delete_data_points"](
                None, {"data_type": "steps", "names": ["users/me/x"]}
            )
            self.assertIn("error", r)

        asyncio.run(run())


class TestHelpers(unittest.TestCase):
    def test_build_filter(self):
        since = "2026-01-01T00:00:00Z"
        self.assertEqual(_build_filter("sleep", since), f'sleep.interval.end_time >= "{since}"')
        self.assertEqual(
            _build_filter("exercise", since),
            'exercise.interval.civil_start_time >= "2026-01-01"',
        )
        self.assertEqual(
            _build_filter("daily-vo2-max", since),
            'daily_vo2_max.date >= "2026-01-01"',
        )
        self.assertEqual(
            _build_filter("heart-rate", since),
            f'heart_rate.sample_time.physical_time >= "{since}"',
        )
        self.assertEqual(
            _build_filter("electrocardiogram", since),
            f'electrocardiogram.interval.start_time >= "{since}"',
        )
        self.assertEqual(
            _build_filter("steps", since), f'steps.interval.start_time >= "{since}"'
        )

    def test_build_filter_until(self):
        since = "2026-01-01T00:00:00Z"
        until = "2026-01-08T00:00:00Z"
        self.assertEqual(
            _build_filter("sleep", since, until),
            f'sleep.interval.end_time >= "{since}" AND sleep.interval.end_time < "{until}"',
        )
        self.assertEqual(
            _build_filter("heart-rate", since, until),
            f'heart_rate.sample_time.physical_time >= "{since}" AND heart_rate.sample_time.physical_time < "{until}"',
        )
        # ECG supports >= only: no upper bound is added.
        self.assertEqual(
            _build_filter("electrocardiogram", since, until),
            f'electrocardiogram.interval.start_time >= "{since}"',
        )

    def test_valid_utc_offset(self):
        for value in ("0s", "3600s", "-10800s", "+3600s", "1.5s"):
            self.assertTrue(_valid_utc_offset(value))
        for value in ("", "3600", "abc", "1..2s", "1.1234567890s", None):
            self.assertFalse(_valid_utc_offset(value))

    def test_num(self):
        self.assertEqual(_num(42), 42.0)
        self.assertEqual(_num("3.5"), 3.5)
        self.assertEqual(_num("abc"), 0.0)
        self.assertEqual(_num(None), 0.0)

    def test_simplify(self):
        v = {
            "dataPoints": [
                {"name": "x", "dataSource": {}, "createTime": "t", "updateTime": "u", "empty": {}, "keep": 1}
            ]
        }
        _simplify(v)
        self.assertEqual(v["dataPoints"][0], {"name": "x", "keep": 1})

    def test_pagination_hint(self):
        v = {"nextPageToken": "tok"}
        _pagination_hint(v)
        self.assertIn("nextPageToken", v["_hint"])
        w = {}
        _pagination_hint(w)
        self.assertNotIn("_hint", w)


if __name__ == "__main__":
    unittest.main()


class TestApiCoverageValidation(unittest.TestCase):
    def test_beta_and_stable_channels(self):
        self.assertEqual(api_version_for_type("steps"), "v4")
        self.assertEqual(api_version_for_type("speed"), "v4beta")

    def test_operation_metadata(self):
        self.assertIn("list", find_type("steps").operations)
        self.assertNotIn("list", find_type("menstrual-period").operations)
        self.assertIn("create", find_type("menstrual-period").operations)

    def test_sync_filter_uses_registry_time_semantics(self):
        self.assertEqual(
            _build_filter("speed", "2026-01-01T00:00:00Z", "2026-01-02T00:00:00Z"),
            'speed.sample_time.physical_time >= "2026-01-01T00:00:00Z" AND speed.sample_time.physical_time < "2026-01-02T00:00:00Z"',
        )
        self.assertEqual(
            _build_filter("mindfulness-session", "2026-01-01T00:00:00Z"),
            'mindfulness_session.interval.civil_start_time >= "2026-01-01"',
        )
        self.assertEqual(
            _build_filter("exercise", "2026-01-01T12:00:00Z", "2026-01-02T12:00:00Z"),
            'exercise.interval.civil_start_time >= "2026-01-01" AND exercise.interval.civil_start_time < "2026-01-02"',
        )

    def test_filter_duration_and_write_helpers(self):
        from google_health_mcp.tools import (
            _data_source_family_error,
    _duration_seconds,
            _filter_error,
            _page_size_error,
            _write_gate,
        )
        self.assertEqual(_duration_seconds("1s"), 1.0)
        self.assertIsNone(_duration_seconds("NaNs"))
        self.assertIsNotNone(_page_size_error("sleep", 26))
        self.assertIsNotNone(_filter_error("heart-rate", 'heart-rate.sample_time.physical_time >= "2026-01-01T00:00:00Z"'))
        self.assertIn("only >=", _filter_error("electrocardiogram", 'electrocardiogram.interval.start_time >= "2026-01-01T00:00:00Z" AND electrocardiogram.interval.start_time < "2026-01-02T00:00:00Z"'))
        self.assertIsNone(_filter_error("sleep", 'sleep.interval.end_time >= "2026-01-01T00:00:00Z" OR sleep.interval.end_time < "2026-01-02T00:00:00Z"'))
        self.assertIn("unsupported time field", _filter_error("mindfulness-session", 'mindfulness_session.interval.start_time >= "2026-01-01T00:00:00Z"'))
        self.assertIsNone(_filter_error("mindfulness-session", 'mindfulness_session.interval.civil_start_time >= "2026-01-01"'))
        self.assertIn("full resource URI", _data_source_family_error("google-sources"))
        self.assertIn("not supported", _data_source_family_error("users/me/dataSourceFamilies/google-sources", "sleep", "list"))
        self.assertIsNone(_data_source_family_error("users/me/dataSourceFamilies/self-sources", "steps", "list"))
        self.assertIsNone(_data_source_family_error("users/1234567890/dataSourceFamilies/self-sources", "steps", "list"))
        self.assertIn("users/{me-or-numeric-user-id}", _data_source_family_error("users/me/dataSourceFamilies/not-real"))
        self.assertIsNotNone(_write_gate({}))
        self.assertIsNone(_write_gate({"dry_run": True}))


class TestWritePayloads(unittest.IsolatedAsyncioTestCase):
    async def test_hydration_and_nutrition_dry_run_bodies(self):
        from google_health_mcp.tools import add_hydration_log, add_nutrition_log
        hydration = await add_hydration_log(None, {
            "amount_milliliters": 250,
            "start_time": "2026-01-01T08:00:00Z",
            "end_time": "2026-01-01T08:01:00Z",
            "dry_run": True,
        })
        self.assertEqual(hydration["body"]["hydrationLog"]["amountConsumed"]["milliliters"], 250)
        nutrition = await add_nutrition_log(None, {
            "meal_type": "lunch",
            "food_display_name": "Synthetic salad",
            "energy_kcal": 450,
            "serving": {
                "amount": 1,
                "foodMeasurementUnit": "users/me/dataTypes/food-measurement-unit/dataPoints/synthetic-unit",
            },
            "start_time": "2026-01-01T12:00:00Z",
            "end_time": "2026-01-01T12:30:00Z",
            "dry_run": True,
        })
        log = nutrition["body"]["nutritionLog"]
        self.assertEqual(log["foodDisplayName"], "Synthetic salad")
        self.assertEqual(log["energy"]["kcal"], 450)
        self.assertEqual(log["serving"]["foodMeasurementUnit"], "users/me/dataTypes/food-measurement-unit/dataPoints/synthetic-unit")
