"""Record one clock on one surface. All callbacks belong to the caller."""

import csv
import math
import time
from array import array
from dataclasses import dataclass, field

HOSTS = ("unreal", "maya", "3dsmax", "houdini", "blender")
SURFACES = ("host", "panel")
SOURCES = ("raf", "host_tick", "cpu_frame", "render", "present", "display")
VISIBILITY = ("visible", "hidden", "unknown")


@dataclass
class _Segment:
    state: str
    intervals: array = field(default_factory=lambda: array("d"))
    dropped: int = 0


class FrameSampler:
    """Single-threaded, in-memory recorder for a finite measurement window."""

    def __init__(self, host, surface, source, visibility="unknown"):
        if host not in HOSTS or surface not in SURFACES or source not in SOURCES:
            raise ValueError("Invalid host, surface or source")
        self.host = host
        self.surface = surface
        self.source = source
        self.metric = "frame_ms"
        self._segments = []
        self._last_ns = None
        self.set_visibility(visibility)

    def set_visibility(self, state):
        """Call even when the host stops sending callbacks while hidden."""
        if state not in VISIBILITY:
            raise ValueError("Invalid visibility")
        if not self._segments or self._segments[-1].state != state:
            self._segments.append(_Segment(state))
            self._last_ns = None

    def mark(self, now_ns=None):
        """Time adjacent events on a monotonic clock. A first event is an anchor."""
        now = time.perf_counter_ns() if now_ns is None else now_ns
        if type(now) is not int or now < 0:
            raise ValueError("Expected a monotonic timestamp in nanoseconds")
        if self._last_ns is not None:
            self.record_ms((now - self._last_ns) / 1_000_000)
        self._last_ns = now

    def record_ms(self, interval):
        """Accept one complete inter-frame interval, never a work duration."""
        if (
            isinstance(interval, bool)
            or not math.isfinite(interval)
            or interval < 0.000001
        ):
            raise ValueError("Expected a finite interval of at least one nanosecond")
        self._segments[-1].intervals.append(interval)
        self._last_ns = None

    def record_drop(self):
        """Count a non-displayed frame without inventing a display interval."""
        self._segments[-1].dropped += 1

    @property
    def dropped(self):
        return sum(segment.dropped for segment in self._segments)

    def by_visibility(self):
        """Keep zero-event states, including hidden windows without callbacks."""
        groups = {}
        for segment in self._segments:
            groups.setdefault(segment.state, array("d")).extend(segment.intervals)
        return groups

    def write_csv(self, stream):
        """Export only fixed labels, transition markers, drops and durations."""
        writer = csv.writer(stream)
        writer.writerow(
            ("host", "surface", "source", "visibility", "event", "frame_ms")
        )
        for segment in self._segments:
            labels = (self.host, self.surface, self.source, segment.state)
            if not segment.intervals and not segment.dropped:
                writer.writerow((*labels, "visibility", ""))
            for value in segment.intervals:
                writer.writerow((*labels, "interval", value))
            for _ in range(segment.dropped):
                writer.writerow((*labels, "dropped", ""))
