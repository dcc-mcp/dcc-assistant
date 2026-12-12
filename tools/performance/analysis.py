"""Compute cadence from elapsed frame intervals, never by averaging FPS."""

from math import fsum

TARGETS = (60, 90, 120, 144)
GOALS = ("display", "render")
MIN_INTERVALS = 100
MIN_DURATION_MS = 5000
# Half of the last digit for traces rounded to three decimal places in ms.
ROUNDING_MS = 0.0005


def _statistics(intervals):
    ordered = sorted(intervals)
    count = len(ordered)
    if not count:
        return {"intervals": 0, "duration_ms": 0}
    elapsed = fsum(ordered)
    slow_count = (count + 99) // 100
    return {
        "intervals": count,
        "duration_ms": elapsed,
        "mean_ms": elapsed / count,
        "fps": 1000 * count / elapsed,
        "p95_ms": ordered[(95 * count - 1) // 100],
        "p99_ms": ordered[(99 * count - 1) // 100],
        "low_1pct_fps": 1000 * slow_count / fsum(ordered[-slow_count:]),
        "max_ms": ordered[-1],
    }


def _evidence_gaps(sample, groups, goal):
    if sample.source != goal:
        yield "source_does_not_measure_goal"
    if "hidden" in groups:
        yield "hidden_window"
    if "unknown" in groups:
        yield "unknown_visibility"
    visible = groups.get("visible", {})
    if visible.get("intervals", 0) < MIN_INTERVALS:
        yield "too_few_visible_intervals"
    if visible.get("duration_ms", 0) < MIN_DURATION_MS:
        yield "visible_window_too_short"


def _target(hz, visible, gaps, dropped):
    budget = 1000 / hz
    limit = budget + ROUNDING_MS
    if gaps:
        return {"budget_ms": budget, "status": "insufficient_evidence"}

    misses = [key for key in ("mean_ms", "p95_ms", "p99_ms") if visible[key] > limit]
    if visible["low_1pct_fps"] < 1000 / limit:
        misses.append("low_1pct_fps")
    if dropped:
        misses.append("dropped")
    return {
        "budget_ms": budget,
        "status": "fail" if misses else "pass",
        "misses": misses,
    }


def summarize(sample, target_hz, goal="display"):
    """A verdict applies only to this source, goal, surface and capture window."""
    if type(target_hz) is not int or target_hz not in TARGETS or goal not in GOALS:
        raise ValueError("Unsupported target or goal")
    groups = {
        state: _statistics(values) for state, values in sample.by_visibility().items()
    }
    gaps = list(_evidence_gaps(sample, groups, goal))
    targets = {
        str(hz): _target(hz, groups.get("visible"), gaps, sample.dropped)
        for hz in TARGETS
    }
    return {
        "host": sample.host,
        "surface": sample.surface,
        "source": sample.source,
        "metric": sample.metric,
        "goal": goal,
        "target_hz": target_hz,
        "status": targets[str(target_hz)]["status"],
        "evidence_gaps": gaps,
        "dropped": sample.dropped,
        "by_visibility": groups,
        "targets": targets,
    }
