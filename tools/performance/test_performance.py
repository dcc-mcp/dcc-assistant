"""Synthetic, in-memory timing tests. No host, display, or recording required."""

import io
import json
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import patch

from tools.performance import FrameSampler, read_frames, read_presentmon, summarize
from tools.performance.__main__ import main


def trace(intervals, source="display", visibility="visible"):
    sample = FrameSampler("maya", "host", source, visibility)
    for interval in intervals:
        sample.record_ms(interval)
    return sample


def presentmon(columns, data, visibility="visible"):
    stream = io.StringIO("\ufeffProcessID,SwapChainAddress," + columns + "\n" + data)
    return read_presentmon(
        stream,
        host="unreal",
        surface="panel",
        pid=7,
        swap_chain="0xA",
        visibility=visibility,
    )


class SamplingTests(unittest.TestCase):
    def test_callback_clock_and_drop_round_trip(self):
        sample = FrameSampler("blender", "panel", "display", "visible")
        with patch("time.perf_counter_ns", side_effect=[100, 10_000_100]):
            sample.mark()
            sample.record_drop()
            sample.mark()
        output = io.StringIO()
        sample.write_csv(output)
        output.seek(0)
        replay = read_frames(output, host="blender", surface="panel", source="display")
        self.assertEqual(replay.dropped, 1)
        self.assertEqual(list(replay.by_visibility()["visible"]), [10])

    def test_visibility_resets_clock_even_without_hidden_callbacks(self):
        sample = FrameSampler("3dsmax", "panel", "display", "visible")
        sample.mark(0)
        sample.mark(10_000_000)
        sample.set_visibility("hidden")
        sample.set_visibility("visible")
        sample.mark(20_000_000_000)
        sample.set_visibility("visible")
        sample.mark(20_012_000_000)
        report = summarize(sample, 60)
        groups = report["by_visibility"]
        self.assertEqual(groups["visible"]["duration_ms"], 22)
        self.assertEqual(groups["hidden"]["intervals"], 0)
        self.assertIn("hidden_window", report["evidence_gaps"])
        self.assertEqual(report["status"], "insufficient_evidence")

        output = io.StringIO()
        sample.write_csv(output)
        self.assertNotIn("20000000000", output.getvalue())
        output.seek(0)
        restored = read_frames(output, host="3dsmax", surface="panel", source="display")
        self.assertEqual(summarize(restored, 60), report)

    def test_mixed_state_cannot_pass_even_with_enough_visible_frames(self):
        sample = trace([10] * 500)
        sample.set_visibility("hidden")
        sample.mark(100)
        sample.mark(100_000_100)
        report = summarize(sample, 60)
        self.assertEqual(report["by_visibility"]["visible"]["fps"], 100)
        self.assertEqual(report["by_visibility"]["hidden"]["fps"], 10)
        self.assertEqual(report["status"], "insufficient_evidence")

    def test_bad_intervals_and_clock_regression_are_rejected(self):
        sample = FrameSampler("houdini", "host", "host_tick")
        sample.mark(100)
        for value in (100, 99, -1, 3.2):
            with self.assertRaises(ValueError):
                sample.mark(value)
        for interval in (0, -1, float("inf"), float("nan")):
            with self.assertRaises(ValueError):
                sample.record_ms(interval)


class AnalysisTests(unittest.TestCase):
    def test_elapsed_fps_nearest_rank_and_slowest_ceil_one_percent(self):
        # 101 intervals. Nearest ranks 96 and 100. Worst two take 100 ms.
        values = [70, 30, 25, 20, 15, 12] + [10] * 95
        result = summarize(trace(values), 60)["by_visibility"]["visible"]
        self.assertEqual(result["p95_ms"], 12)
        self.assertEqual(result["p99_ms"], 30)
        self.assertEqual(result["low_1pct_fps"], 20)
        self.assertAlmostEqual(result["fps"], 101000 / sum(values))
        self.assertEqual(result["max_ms"], 70)

    def test_each_target_and_three_decimal_precision(self):
        for hz in (60, 90, 120, 144):
            with self.subTest(hz=hz):
                sample = trace([round(1000 / hz, 3)] * 1000)
                report = summarize(sample, hz)
                self.assertEqual(report["status"], "pass")
                for other in (60, 90, 120, 144):
                    target = report["targets"][str(other)]
                    self.assertEqual(target["budget_ms"], 1000 / other)
                    self.assertEqual(
                        target["status"], "pass" if hz >= other else "fail"
                    )

    def test_rare_hitch_fails_even_when_mean_and_p99_fit(self):
        report = summarize(trace([10] * 999 + [100]), 60)
        self.assertEqual(report["status"], "fail")
        self.assertEqual(report["targets"]["60"]["misses"], ["low_1pct_fps"])

    def test_render_verdict_requires_explicit_render_goal(self):
        sample = trace([10] * 500, "render")
        self.assertEqual(summarize(sample, 60)["status"], "insufficient_evidence")
        self.assertEqual(summarize(sample, 60, "render")["status"], "pass")

    def test_no_pass_for_proxies_or_missing_evidence(self):
        for sample in (
            trace([]),
            trace([5] * 999),
            trace([100] * 99),
            trace([10] * 500, visibility="unknown"),
            trace([10] * 500, visibility="hidden"),
            *(
                trace([10] * 500, kind)
                for kind in ("raf", "present", "cpu_frame", "host_tick")
            ),
        ):
            for goal in ("display", "render"):
                result = summarize(sample, 90, goal)
                self.assertTrue(result["evidence_gaps"])
                for target in result["targets"].values():
                    self.assertEqual(target["status"], "insufficient_evidence")


class CsvTests(unittest.TestCase):
    def test_frame_intervals_without_visibility_remain_unverified(self):
        sample = read_frames(
            io.StringIO("frame_ms\n" + "10\n" * 500),
            host="maya",
            surface="panel",
            source="display",
        )
        report = summarize(sample, 60)
        self.assertEqual(report["status"], "insufficient_evidence")
        self.assertIn("unknown_visibility", report["evidence_gaps"])

    def test_conversion_errors_do_not_echo_private_values(self):
        with self.assertRaises(ValueError) as error:
            presentmon("DisplayedTime", "7,10,private-value")
        self.assertNotIn("private-value", str(error.exception))

    def test_v2_filters_pid_and_chain_and_prefers_display(self):
        data = (
            '8,10,"other.exe",1,2,3\n'
            '7,0xB,"other.exe",1,2,3\n' + '7,0x000a,"private,app.exe",1,2,10\n' * 500
        )
        sample = presentmon(
            "Application,FrameTime,MsBetweenPresents,DisplayedTime", data
        )
        report = summarize(sample, 90)
        self.assertEqual(report["status"], "pass")
        self.assertEqual(report["source"], "display")
        self.assertEqual(report["metric"], "DisplayedTime")
        self.assertEqual(report["by_visibility"]["visible"]["fps"], 100)
        self.assertEqual(report["by_visibility"]["visible"]["intervals"], 500)
        output = json.dumps(report).lower()
        for excluded in ("private", "exe", "0x000a", "pid", "swapchain", "processid"):
            self.assertNotIn(excluded, output)

    def test_v1_baseline_and_dropped_presents_do_not_become_frames(self):
        sample = presentmon(
            "Dropped,msBetweenDisplayChange,msBetweenPresents",
            "7,10,0,0,1\n7,10,1,0,1\n" + "7,10,0,10,1\n" * 500,
        )
        report = summarize(sample, 60)
        self.assertEqual(report["by_visibility"]["visible"]["intervals"], 500)
        self.assertEqual(report["dropped"], 1)
        self.assertEqual(report["status"], "fail")
        self.assertEqual(report["targets"]["60"]["misses"], ["dropped"])

    def test_displayed_na_is_never_replaced_with_cpu_time(self):
        sample = presentmon("DisplayedTime,FrameTime", "7,10,NA,8\n" * 1000)
        report = summarize(sample, 60)
        self.assertEqual(report["dropped"], 1000)
        self.assertEqual(report["status"], "insufficient_evidence")
        self.assertEqual(report["by_visibility"]["visible"]["intervals"], 0)

    def test_present_or_cpu_only_and_unknown_visibility_are_diagnostic(self):
        for metric, source, visibility in (
            ("msBetweenPresents", "present", "visible"),
            ("FrameTime", "cpu_frame", "visible"),
            ("MsBetweenAppStart", "cpu_frame", "visible"),
            ("DisplayedTime", "display", None),
        ):
            sample = presentmon(metric, "7,0xa,10\n" * 500, visibility)
            report = summarize(sample, 60)
            self.assertEqual(report["source"], source)
            self.assertEqual(report["status"], "insufficient_evidence")

    def test_reject_bad_or_ambiguous_presentmon_data(self):
        for columns, data in (
            ("DisplayedTime", "8,10,10"),
            ("DisplayLatency", "7,10,10"),
            ("DisplayedTime", "7,10"),
            ("DisplayedTime,displayedtime", "7,10,10,11"),
            ("Dropped,DisplayedTime", "7,10,0,NA"),
            ("Dropped,DisplayedTime", "7,10,1,12"),
            ("msBetweenDisplayChange", "7,10,12\n7,10,0"),
            ("DisplayedTime,FrameTime", "7,10,,9"),
        ):
            with self.assertRaises(ValueError):
                presentmon(columns, data)

    def test_cannot_relabel_stream_or_override_bad_rows(self):
        for text in (
            "frame_ms,source\n8,display\n8,raf",
            "frame_ms,surface\n8,panel",
            "frame_ms,host\n8,maya",
            "frame_ms,visibility\n8,hidden",
            "frame_ms,event\n8,visibility",
            "frame_ms,event\n,visibility",
            "frame_ms\n10\n\n9",
            "frame_ms\nNaN",
            "frame_ms\n-1",
            "frame_ms\n8\n0",
        ):
            with self.assertRaises(ValueError):
                read_frames(
                    io.StringIO(text),
                    host="blender",
                    surface="host",
                    source="display",
                    visibility="visible",
                )


class CliTests(unittest.TestCase):
    def test_missing_binding_or_unsupported_target_rejected_without_echo(self):
        for args in (
            ["presentmon", "private-path", "--pid", "7", "--target-hz", "60"],
            ["frames", "private-path", "--source", "display", "--target-hz", "75"],
        ):
            errors = io.StringIO()
            with redirect_stderr(errors), self.assertRaises(SystemExit) as exc:
                main([*args, "--host", "maya", "--surface", "host"])
            self.assertEqual(exc.exception.code, 2)
            self.assertNotIn("private-path", errors.getvalue())

    def run_cli(self, data, command, *args):
        output, errors = io.StringIO(), io.StringIO()
        argv = [
            command,
            "-",
            "--host",
            "blender",
            "--surface",
            "host",
            "--target-hz",
            "90",
            *args,
        ]
        with patch("sys.stdin", io.StringIO(data)), redirect_stdout(
            output
        ), redirect_stderr(errors):
            code = main(argv)
        return code, output.getvalue(), errors.getvalue()

    def test_pass_fail_and_incomplete_exit_codes(self):
        for value, state, status, expected in (
            (10, "visible", "pass", 0),
            (20, "visible", "fail", 1),
            (10, "hidden", "insufficient_evidence", 2),
        ):
            code, output, errors = self.run_cli(
                "frame_ms\n" + f"{value}\n" * 500,
                "frames",
                "--source",
                "display",
                "--visibility",
                state,
            )
            self.assertEqual(errors, "")
            self.assertEqual(code, expected)
            self.assertEqual(json.loads(output)["status"], status)

    def test_presentmon_cli(self):
        code, output, errors = self.run_cli(
            "ProcessID,SwapChainAddress,DisplayedTime\n" + "4,0xff,10\n" * 500,
            "presentmon",
            "--pid",
            "4",
            "--swap-chain",
            "255",
            "--visibility",
            "visible",
        )
        self.assertEqual(errors, "")
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(output)["metric"], "DisplayedTime")

    def test_invalid_last_row_invalidates_whole_capture_without_echo(self):
        code, output, errors = self.run_cli(
            "frame_ms\n" + "10\n" * 500 + "private-text",
            "frames",
            "--source",
            "display",
            "--visibility",
            "visible",
        )
        self.assertEqual(code, 2)
        self.assertEqual(output, "")
        self.assertNotIn("private-text", errors)
        self.assertNotIn("Traceback", errors)
