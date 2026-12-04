"""Tests for claude_usage.py (docs/usage-limits.md). Pure parts only: no network, no hub.
    python3 -m unittest discover -s tools/claude-usage
The about line it writes is read back by src/lib/usage.ts (tools/usage.test.ts uses the same shape)."""
import os, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import claude_usage as cu

# the shape the usage endpoint answered on 2026-12-04 (trimmed)
ENDPOINT = {
    "five_hour": None,
    "seven_day": {"utilization": 80.0, "utilization_precise": 79.2, "resets_at": "2026-12-05T09:00:00.162292+00:00"},
    "limits": [
        {"kind": "weekly_all", "group": "weekly", "percent": 80, "resets_at": "2026-12-05T09:00:00.162292+00:00", "scope": None, "percent_precise": 79.2},
        {"kind": "weekly_scoped", "group": "weekly", "percent": 73, "resets_at": "2026-12-05T09:00:00.162484+00:00",
         "scope": {"model": {"id": None, "display_name": "Fable"}, "surface": None}, "percent_precise": 72.2},
    ],
}
RESET = 1796461200  # 2026-12-05T09:00:00Z


class Endpoint(unittest.TestCase):
    def test_limits_list(self):
        self.assertEqual(cu.from_endpoint(ENDPOINT), [("w", 79.2, RESET), ("m.Fable", 72.2, RESET)])

    def test_five_hour_from_the_older_fields(self):
        d = dict(ENDPOINT, five_hour={"utilization": 23, "resets_at": "2026-12-04T15:10:00Z"})
        self.assertEqual(cu.from_endpoint(d)[0], ("s", 23.0, 1796397000))

    def test_session_in_the_list(self):
        d = {"limits": [{"kind": "session", "group": "session", "percent": 40, "resets_at": "2026-12-04T15:10:00Z"}]}
        self.assertEqual(cu.from_endpoint(d), [("s", 40.0, 1796397000)])

    def test_unknown_and_empty(self):
        self.assertEqual(cu.from_endpoint({}), [])
        self.assertEqual(cu.from_endpoint({"limits": [{"kind": "mystery", "percent": 3}, {"kind": "weekly_all"}]}), [])

    def test_model_name_is_cleaned(self):
        d = {"limits": [{"kind": "weekly_scoped", "percent": 1, "scope": {"model": {"display_name": "Opus 5 <x>"}}}]}
        self.assertEqual(cu.from_endpoint(d)[0][0], "m.Opus_5_x")


class StatusLine(unittest.TestCase):
    def test_both_windows(self):
        rl = {"five_hour": {"used_percentage": 23.5, "resets_at": 2000}, "seven_day": {"used_percentage": 41.2, "resets_at": 3000}}
        self.assertEqual(cu.from_statusline(rl, 1000), [("s", 23.5, 2000), ("w", 41.2, 3000)])

    def test_a_reset_window_is_dropped(self):
        rl = {"five_hour": {"used_percentage": 99, "resets_at": 500}, "seven_day": {"used_percentage": 41.2, "resets_at": 3000}}
        self.assertEqual(cu.from_statusline(rl, 1000), [("w", 41.2, 3000)])

    def test_none(self):
        self.assertEqual(cu.from_statusline(None, 0), [])


class About(unittest.TestCase):
    def test_line(self):
        line = cu.about_line([("s", 23.0, 1796397000), ("w", 79.2, RESET), ("m.Fable", 72.2, RESET)], 1796380019.5)
        self.assertEqual(line, "Claude usage · 5h 23% · week 79% · Fable 72% "
                               "[hcu1 t:1796380019 s:23:1796397000 w:79.2:1796461200 m.Fable:72.2:1796461200]")

    def test_nothing(self):
        self.assertEqual(cu.about_line([], 1), "")

    def test_same_ignores_the_read_time(self):
        a = cu.about_line([("w", 1, 2)], 100)
        self.assertTrue(cu.same(a, cu.about_line([("w", 1, 2)], 999)))
        self.assertFalse(cu.same(a, cu.about_line([("w", 2, 2)], 100)))

    def test_short_line(self):
        self.assertEqual(cu.short_line([("s", 23.4, 0), ("w", 79.2, 0), ("m.Fable", 72.2, 0)]), "5h 23% · wk 79% · Fable 72%")


if __name__ == "__main__":
    unittest.main()
