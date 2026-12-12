"""CLI tests with a fake monotonic clock, process and in-memory CSV writer."""

import io
import json
import stat
import unittest
from contextlib import ExitStack, redirect_stderr, redirect_stdout
from unittest.mock import patch

from tools.performance import passive
from tools.performance.__main__ import main
from tools.performance.windows_process import BindingLost, Target

HOST = [
    "sample",
    "--host",
    "maya",
    "--surface",
    "host",
    "--target-hz",
    "60",
    "--pid",
    "17523",
    "--hwnd",
    "0xBEEF",
    "--seconds",
    "6",
]
PANEL = [
    *HOST[:4],
    "panel",
    *HOST[5:],
    "--output-pid",
    "29123",
    "--output-hwnd",
    "0xCAFE",
]
FEED = ["--presentmon-csv", "private.csv", "--swap-chain", "0xA"]
HEADER = b"ProcessID,HWND,SwapChainAddress,DisplayedTime,visibility\r\n"
ROW = b"29123,0xCAFE,10,10,visible\r\n"


def invoke(args, stdin=""):
    stdout, stderr = io.StringIO(), io.StringIO()
    with patch("sys.stdin", io.StringIO(stdin)), redirect_stdout(
        stdout
    ), redirect_stderr(stderr):
        try:
            code = main(args)
        except SystemExit as error:
            code = error.code
    return code, stdout.getvalue(), stderr.getvalue()


class PassiveTests(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        self.backend = stack.enter_context(patch.object(passive, "WindowsProcess"))
        self.bind = self.backend.return_value.bind
        self.read = self.bind.return_value.__enter__.return_value
        self.read.side_effect = lambda: (self.now // 2, 1000, 700)
        clock = self.clock = stack.enter_context(patch.object(passive, "time"))
        self.now = 0
        clock.monotonic_ns.side_effect = lambda: self.now
        clock.sleep.side_effect = self.advance
        filesystem = stack.enter_context(patch.object(passive, "os"))
        filesystem.SEEK_END = io.SEEK_END
        filesystem.stat.return_value.st_mode = stat.S_IFREG
        self.open = stack.enter_context(patch.object(passive, "open", create=True))
        self.prepare()

    def prepare(self, rows=b"", initial=HEADER, delay=5.5):
        self.stream = io.BytesIO(initial)
        self.open.return_value = self.stream
        self.rows = rows
        self.write_at = self.now + delay * 1_000_000_000

    def advance(self, seconds):
        self.now += round(seconds * 1_000_000_000)
        if self.rows and self.now >= self.write_at:
            self.stream.seek(0, io.SEEK_END)
            self.stream.write(self.rows)
            self.rows = b""

    def report(self, args, expected=2, stdin=""):
        code, output, errors = invoke(args, stdin)
        self.assertEqual(errors, "")
        self.assertEqual(code, expected)
        for secret in (
            "private.csv",
            "secret-marker",
            "17523",
            "29123",
            "0xbeef",
            "0xcafe",
            "traceback",
        ):
            self.assertNotIn(secret, output.lower())
        return json.loads(output)

    def no_display(self, report):
        self.assertFalse(report["has_display_data"])
        self.assertIn("no_display_data", report["evidence_gaps"])
        for target in report["targets"].values():
            self.assertEqual(target["status"], "insufficient_evidence")

    def test_process_counters_are_never_display_intervals(self):
        report = self.report(HOST)
        self.bind.assert_called_once_with(Target(17523, 0xBEEF, 17523, 0xBEEF))
        self.open.assert_not_called()
        self.no_display(report)
        self.assertIsNone(report["dropped"])
        for key in ("p95_ms", "p99_ms", "fps"):
            self.assertIsNone(report["by_visibility"]["unknown"][key])
        self.assertEqual(report["process"]["scope"], "host_process")
        self.assertEqual(report["process"]["snapshots"], 25)
        self.assertEqual(report["process"]["elapsed_ms"], 6000)
        self.assertEqual(report["process"]["cpu_percent_one_core"]["mean"], 50)
        self.assertEqual(report["process"]["working_set_bytes"]["p95"], 1000)
        self.assertEqual(report["process"]["private_bytes"]["p99"], 700)

    def test_panel_can_share_a_process_but_not_the_host_window(self):
        report = self.report(
            [
                *HOST[:4],
                "panel",
                *HOST[5:],
                "--output-pid",
                "17523",
                "--output-hwnd",
                "0xCAFE",
            ]
        )
        self.assertEqual(report["process"]["scope"], "shared_host_process")
        self.no_display(report)

    def test_match_owner_window_chain_and_ignore_history_and_other_processes(self):
        rows = (
            b"17523,0xBEEF,10,NA,visible\n"
            b"9999,0xCAFE,10,NA,visible\n"
            b"29123,0xCAFE,11,NA,visible\n"
            b"29123,0xCAFE,10,500,visible\n" + ROW * 500
        )
        self.prepare(rows, initial=HEADER + b"29123,0xCAFE,10,NA,visible\n")
        report = self.report(PANEL + FEED, 0)
        self.bind.assert_called_once_with(Target(17523, 0xBEEF, 29123, 0xCAFE))
        self.assertEqual(report["process"]["scope"], "output_process")
        self.open.assert_called_once_with("private.csv", "rb")
        self.assertTrue(self.stream.closed)
        self.assertTrue(report["has_display_data"])
        self.assertEqual(report["status"], "pass")
        self.assertEqual(report["dropped"], 0)
        self.assertEqual(report["by_visibility"]["visible"]["intervals"], 500)

    def test_percentiles_and_known_drops_have_distinct_meanings(self):
        values = [10] * 471 + [12] * 24 + [30] * 6
        self.prepare(
            b"".join(
                f"29123,51966,0x0a,{value},visible\n".encode("ascii")
                for value in values + ["NA", "NA"]
            )
        )
        report = self.report(PANEL + FEED, 1)
        group = report["by_visibility"]["visible"]
        self.assertEqual((group["p95_ms"], group["p99_ms"]), (12, 30))
        self.assertEqual(group["intervals"], 500)
        self.assertEqual(report["dropped"], 2)
        self.assertIn("dropped", report["targets"]["60"]["misses"])

    def test_backlogged_rows_cannot_outlive_the_observed_elapsed_time(self):
        self.prepare(ROW * 501, delay=0.25)
        report = self.report(PANEL + FEED)
        self.no_display(report)
        self.assertIn("invalid_frame_stream", report["evidence_gaps"])
        self.assertIn("process", report)

    def test_late_unrelated_rows_cannot_hide_an_early_backlog(self):
        self.prepare(ROW * 501, delay=0.25)

        def append_other(seconds):
            self.advance(seconds)
            if self.now == 5_500_000_000:
                self.stream.seek(0, io.SEEK_END)
                self.stream.write(b"9999,0xCAFE,10,10,visible\n")

        self.clock.sleep.side_effect = append_other
        report = self.report(PANEL + FEED)
        self.no_display(report)
        self.assertIn("invalid_frame_stream", report["evidence_gaps"])

    def test_valid_interval_can_span_write_boundaries(self):
        self.prepare(ROW * 250 + ROW[:6], delay=2.5)

        def append_rest(seconds):
            self.advance(seconds)
            if self.now == 5_250_000_000:
                self.stream.seek(0, io.SEEK_END)
                self.stream.write(ROW[6:] + ROW * 250)

        self.clock.sleep.side_effect = append_rest
        report = self.report(PANEL + FEED, 0)
        self.assertEqual(report["by_visibility"]["visible"]["intervals"], 500)

    def test_frame_limits_and_truncation_fail_closed(self):
        window = passive._AppendWindow(self.stream)
        self.stream.truncate(0)
        window.poll()
        with self.assertRaises(ValueError):
            window.finish()
        self.prepare(ROW * 501)
        with patch.object(passive, "_MAX_BYTES", 128):
            self.no_display(self.report(PANEL + FEED))

    def test_unbound_ambiguous_and_incomplete_streams_cannot_pass(self):
        for initial, rows in (
            (HEADER + ROW * 500, b""),
            (HEADER, b"17523,0xBEEF,10,10,visible\n" * 500),
            (HEADER, b"29123,0xCAFE,11,10,visible\n" * 500),
            (HEADER, ROW * 500 + b"29123,0xCAFF,10,10,visible\n"),
            (b"ProcessID,SwapChainAddress,DisplayedTime\n", b"29123,10,10\n" * 500),
            (HEADER + b"partial", ROW * 500),
            (HEADER, ROW * 500 + b"secret-marker"),
            (HEADER, ROW * 500 + b"secret-marker\n"),
            (HEADER, ROW * 500 + b"\xff\n"),
        ):
            with self.subTest(header=initial[:50], tail=rows[-40:]):
                self.prepare(rows, initial)
                report = self.report(PANEL + FEED)
                self.no_display(report)
                self.assertIsNone(report["dropped"])
                self.assertIn("process", report)
                self.assertTrue(self.stream.closed)

    def test_no_cpu_or_present_substitution_and_all_dropped_rows(self):
        for metric, value, expected in (
            (b"MsBetweenPresents", b"10", None),
            (b"FrameTime", b"10", None),
            (b"DisplayedTime", b"NA", 500),
        ):
            self.prepare(
                ROW.replace(b",10,visible", b"," + value + b",visible") * 500,
                initial=HEADER.replace(b"DisplayedTime", metric),
            )
            report = self.report(PANEL + FEED)
            self.no_display(report)
            self.assertEqual(report["dropped"], expected)

    def test_lost_target_or_denied_counter_discards_everything(self):
        for error in (BindingLost(), PermissionError("secret-marker")):
            self.prepare(ROW * 500)
            self.read.side_effect = [(1, 2, 3), (10, 3, 4), error]
            report = self.report(PANEL + FEED)
            self.no_display(report)
            self.assertNotIn("process", report)
            self.assertTrue(self.stream.closed)

    def test_denied_csv_keeps_verified_process_diagnostics(self):
        self.open.side_effect = PermissionError("secret-marker")
        report = self.report(PANEL + FEED)
        self.no_display(report)
        self.assertIn("frame_stream_unavailable", report["evidence_gaps"])
        self.assertEqual(report["process"]["scope"], "output_process")
        self.open.assert_called_once()

    def test_visibility_and_drops_for_legacy_display_deltas(self):
        header = b"ProcessID,HWND,SwapChainAddress,MsBetweenDisplayChange,Dropped\n"
        rows = (
            b"17523,48879,0xa,0,0\n17523,48879,10,0,1\n"
            + b"17523,48879,10,10,0\n" * 500
        )
        self.prepare(rows, initial=header)
        report = self.report(HOST + FEED)
        self.assertTrue(report["has_display_data"])
        self.assertIn("unknown_visibility", report["evidence_gaps"])
        self.assertEqual(report["by_visibility"]["unknown"]["intervals"], 500)
        self.assertEqual(report["dropped"], 1)
        self.prepare(rows, initial=header)
        report = self.report(HOST + FEED + ["--visibility", "visible"], 1)
        self.assertEqual(report["targets"]["60"]["misses"], ["dropped"])

    def test_cpu_time_uses_actual_elapsed_time_and_allows_multiple_cores(self):
        self.read.side_effect = lambda: (self.now * 2, 500, 250)
        self.clock.sleep.side_effect = lambda seconds: self.advance(seconds + 0.25)
        report = self.report(HOST)
        self.no_display(report)
        self.assertEqual(report["process"]["snapshots"], 13)
        self.assertEqual(report["process"]["cpu_percent_one_core"]["p99"], 200)
        self.assertEqual(report["process"]["cpu_percent_one_core"]["mean"], 200)

    def test_regressing_counters_discard_the_run(self):
        self.read.side_effect = [(100, 1, 1), (90, 2, 2)]
        report = self.report(HOST)
        self.no_display(report)
        self.assertNotIn("process", report)
        self.assertIn("target_binding_lost", report["evidence_gaps"])

    def test_invalid_args_are_rejected_before_any_native_call(self):
        for args in (
            HOST + ["--output-hwnd", "33"],
            HOST + ["--output-pid", "29123", "--output-hwnd", "33"],
            PANEL[:-4],
            PANEL[:-1] + ["0xBEEF"],
            HOST + ["--swap-chain", "1"],
            HOST + FEED[:2],
            HOST + ["--pid", "4294967296"],
            HOST + ["--hwnd", "0"],
            HOST + ["--hwnd", "0x10000000000000000"],
            HOST + ["--interval-ms", "0"],
            HOST + ["--seconds", "61"],
            HOST + ["--hwnd", "private"],
        ):
            code, out, errors = invoke(args)
            self.assertEqual((code, out), (2, ""))
            self.assertNotIn("private", errors)
        self.backend.assert_not_called()
        self.open.assert_not_called()

    def test_cancellation_releases_resources_and_returns_no_verdict(self):
        self.read.side_effect = KeyboardInterrupt
        code, out, errors = invoke(PANEL + FEED)
        self.assertEqual((code, out), (130, ""))
        self.assertNotIn("Traceback", errors)
        self.assertTrue(self.stream.closed)
        self.bind.return_value.__exit__.assert_called_once()

    def test_window_tagged_replay_never_probes_windows(self):
        args = [
            "presentmon",
            "-",
            "--host",
            "maya",
            "--surface",
            "panel",
            "--pid",
            "29123",
            "--hwnd",
            "0xCAFE",
            "--swap-chain",
            "10",
            "--target-hz",
            "60",
        ]
        for header, expected in (
            (HEADER, 0),
            (HEADER.replace(b"HWND", b"WindowHandle"), 0),
            (HEADER.replace(b"HWND", b"other"), 2),
            (HEADER.replace(b"visibility", b"OutputWindow"), 2),
        ):
            report = self.report(args, expected, (header + ROW * 500).decode("ascii"))
            self.assertEqual(report["has_display_data"], expected == 0)
        self.backend.assert_not_called()
        self.open.assert_not_called()
