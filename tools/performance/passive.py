"""Bounded, read-only process sampling with optional owner-supplied frame evidence."""

from __future__ import annotations

import csv
import io
import os
import stat
import time
from contextlib import ExitStack
from dataclasses import dataclass
from typing import Optional

from .analysis import ROUNDING_MS, nearest_rank, summarize, unavailable
from .inputs import InputError, UnboundStream, read_presentmon
from .windows_process import BindingLost, Target, WindowsProcess

_MAX_BYTES = 4 * 1024 * 1024


class _AppendWindow:
    """Ignore historical rows. Require complete lines at both boundaries."""

    def __init__(self, stream):
        self.stream = stream
        self.header = stream.readline(16384)
        self.start = self.end = stream.seek(0, os.SEEK_END)
        self.start_ns = time.monotonic_ns()
        self.arrivals = []
        self.duration_ms = self.available_ms = 0
        if not self.header.endswith(b"\n"):
            raise InputError("Missing complete header")
        stream.seek(self.start - 1)
        if stream.read(1) != b"\n":
            raise InputError("Incomplete initial row")

    def poll(self):
        """Only check file length during a poll. Parse after releasing the target."""
        if self.end is None:
            return
        try:
            end = self.stream.seek(0, os.SEEK_END)
        except OSError:
            self.end = None
            return
        if end < self.end or end - self.start > _MAX_BYTES:
            self.end = None
        elif end > self.end:
            self.end = end
            elapsed_ms = (time.monotonic_ns() - self.start_ns) / 1_000_000
            self.arrivals.append((end - self.start, elapsed_ms))

    def finish(self):
        if self.end is None:
            raise InputError("Capture truncated or too large")
        size = self.end - self.start
        self.stream.seek(self.start)
        data = self.stream.read(size)
        if len(data) != size or (data and not data.endswith(b"\n")):
            raise InputError("Incomplete final row")
        return self._lines(data)

    def _lines(self, data):
        yield self.header.decode("utf-8-sig")
        arrivals = iter(self.arrivals)
        end = 0
        lines = io.BytesIO(data)
        for line in lines:
            # A row belongs to the first poll that saw its terminating newline.
            while lines.tell() > end:
                end, self.available_ms = next(arrivals)
            yield line.decode("utf-8")

    def validate_interval(self, interval):
        # Later writes by other processes must not extend this row's time limit.
        self.duration_ms += max(0, interval - ROUNDING_MS)
        if self.duration_ms > self.available_ms:
            raise InputError("Frame durations exceed the observed window")


def _distribution(values):
    ordered = sorted(values)
    return {
        "p95": nearest_rank(ordered, 95),
        "p99": nearest_rank(ordered, 99),
        "max": ordered[-1],
    }


def _measure(read, seconds, interval_ms, window):
    """Use real elapsed time, skipping missed polls rather than inventing samples."""
    interval = interval_ms * 1_000_000
    ticks, working, private = read()
    start = previous = time.monotonic_ns()
    deadline = start + seconds * 1_000_000_000
    baseline = ticks
    cpu, working_sets, private_sizes = [], [working], [private]
    while previous < deadline:
        due = min(previous + interval, deadline)
        time.sleep((due - previous) / 1_000_000_000)
        current, working, private = read()
        now = time.monotonic_ns()
        if window is not None:
            window.poll()
        if now <= previous or current < ticks:
            raise BindingLost
        cpu.append(100 * (current - ticks) / (now - previous))
        working_sets.append(working)
        private_sizes.append(private)
        previous, ticks = now, current
    return {
        "snapshots": len(working_sets),
        "elapsed_ms": (previous - start) / 1_000_000,
        "cpu_percent_one_core": dict(
            _distribution(cpu), mean=100 * (ticks - baseline) / (previous - start)
        ),
        "working_set_bytes": _distribution(working_sets),
        "private_bytes": _distribution(private_sizes),
    }


def _open_window(stack, path):
    if path is None:
        return None
    try:
        if stat.S_ISREG(os.stat(path).st_mode):
            return _AppendWindow(stack.enter_context(open(path, "rb")))
    except (OSError, ValueError):
        pass
    return None


@dataclass(frozen=True)
class PassiveCapture:
    """Poll only the bound output. Keep process counters separate from frames."""

    target: Target
    host: str
    surface: str
    target_hz: int
    seconds: int = 10
    interval_ms: int = 250
    presentmon_csv: Optional[str] = None
    swap_chain: Optional[int] = None
    visibility: Optional[str] = None

    def __post_init__(self):
        if not 1 <= self.seconds <= 60 or not 100 <= self.interval_ms <= 1000:
            raise InputError("Use 1-60 seconds and a poll interval of 100-1000 ms")
        if (self.presentmon_csv is None) != (self.swap_chain is None):
            raise InputError("Supply both the window-tagged CSV and swap chain")

    def _missing(self, reason):
        return unavailable(self.host, self.surface, self.target_hz, reason)

    def _display(self, window, frames):
        if self.presentmon_csv is None:
            return self._missing("no_frame_stream")
        if window is None:
            return self._missing("frame_stream_unavailable")
        if frames is None:
            return self._missing("invalid_frame_stream")
        try:
            capture = read_presentmon(
                frames,
                host=self.host,
                surface=self.surface,
                pid=self.target.output_pid,
                hwnd=self.target.output_hwnd,
                swap_chain=self.swap_chain,
                visibility=self.visibility,
                live_interval=window.validate_interval,
            )
            return summarize(capture, self.target_hz)
        except UnboundStream:
            return self._missing("unbound_frame_stream")
        except (ValueError, OverflowError, csv.Error):
            return self._missing("invalid_frame_stream")

    def _scope(self):
        if self.target.pid != self.target.output_pid:
            return "output_process"
        if self.surface == "panel":
            return "shared_host_process"
        return "host_process"

    def run(self):
        frames = None
        try:
            with WindowsProcess().bind(self.target) as read, ExitStack() as stack:
                window = _open_window(stack, self.presentmon_csv)
                process = _measure(read, self.seconds, self.interval_ms, window)
                if window is not None:
                    try:
                        frames = window.finish()
                    except (OSError, ValueError):
                        frames = None
        except BindingLost:
            return self._missing("target_binding_lost")
        except OSError:
            return self._missing("process_counters_unavailable")

        # Releasing the binding performs one last ownership check before analysis.
        report = self._display(window, frames)
        process["scope"] = self._scope()
        report["process"] = process
        return report
