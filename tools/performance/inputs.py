"""Strict CSV readers. Only an allowlist of fixed labels can enter a report."""

import csv
import re

from .sampling import FrameSampler

# Prefer actual display data over CPU or Present() cadence, once per file.
_METRICS = (
    ("DisplayedTime", "display"),
    ("MsBetweenDisplayChange", "display"),
    ("MsBetweenPresents", "present"),
    ("FrameTime", "cpu_frame"),
    ("MsBetweenAppStart", "cpu_frame"),
)


class InputError(ValueError):
    """Safe, constant error message with no input values or paths."""


class UnboundStream(InputError):
    """The requested stream is absent or cannot be attributed to one window."""


def identifier(value, bits=64):
    """Parse an unsigned, non-null native identifier without coercion or wrapping."""
    text = str(value).strip()
    if not re.fullmatch(r"(?:0[xX][0-9a-fA-F]{1,16}|[0-9]{1,20})", text):
        raise InputError("Invalid native identifier")
    number = int(text, 16 if text.lower().startswith("0x") else 10)
    if not 0 < number < 1 << bits:
        raise InputError("Native identifier out of range")
    return number


def process_id(value):
    return identifier(value, 32)


def _table(stream, required):
    reader = csv.reader(stream, strict=True)
    names = [name.lstrip("\ufeff").strip().lower() for name in next(reader, [])]
    if not required.issubset(names) or "" in names or len(names) != len(set(names)):
        raise InputError("Missing or ambiguous CSV columns")

    def rows():
        for values in reader:
            if len(values) != len(names):
                raise InputError("Incomplete or malformed CSV row")
            yield dict(zip(names, values))

    return names, rows()


def _number(text):
    try:
        return float(text)
    except ValueError:
        raise InputError("Invalid numeric field") from None


def _visibility(row, declared):
    state = row.get("visibility", declared or "unknown")
    if declared is not None and state != declared:
        raise InputError("Visibility conflicts with the capture")
    return state


def read_frames(stream, *, host, surface, source, visibility=None):
    """Read complete intervals in ms, optionally labelled by the sampler."""
    names, rows = _table(stream, {"frame_ms"})
    labels = {"host": host, "surface": surface, "source": source}
    if set(names).difference(labels, ("frame_ms", "visibility", "event")):
        raise InputError("Unexpected columns in frame_ms CSV")
    sample = None
    for row in rows:
        if any(row.get(key, value) != value for key, value in labels.items()):
            raise InputError("Mixed or conflicting host, surface or source")
        state = _visibility(row, visibility)
        if sample is None:
            sample = FrameSampler(host, surface, source, state)
        sample.set_visibility(state)
        event = row.get("event", "interval")
        value = row["frame_ms"].strip()
        if event == "interval":
            sample.record_ms(_number(value))
        elif event == "dropped" and not value:
            sample.record_drop()
        elif event != "visibility" or value or "visibility" not in row:
            raise InputError("Invalid frame event")
    return sample or FrameSampler(host, surface, source, visibility or "unknown")


def _record_interval(sample, interval, first, live_interval):
    if live_interval is not None:
        if first:
            # The first duration can straddle the start of a live capture.
            if not 0.000001 <= interval < float("inf"):
                raise InputError("Invalid initial interval")
            return
        live_interval(interval)
    sample.record_ms(interval)


def _read_metric(sample, row, first, live_interval):
    value = row[sample.metric.lower()].strip().upper()
    flag = row.get("dropped")
    if flag not in (None, "0", "1"):
        raise InputError("Invalid PresentMon Dropped flag")
    if sample.metric == "DisplayedTime" and value == "NA":
        if flag == "0":
            raise InputError("DisplayedTime conflicts with Dropped")
        sample.record_drop()
        return first
    if flag == "1":
        sample.record_drop()
        if sample.source == "display":
            if value != "NA" and _number(value) != 0:
                raise InputError("Dropped frame has a display interval")
            return first

    # A delta relative to a previous frame may lack an initial baseline.
    if (
        first
        and sample.metric in ("MsBetweenDisplayChange", "MsBetweenPresents")
        and (value == "NA" or _number(value) == 0)
    ):
        return False
    _record_interval(sample, _number(value), first, live_interval)
    return False


def _presentmon_columns(names, hwnd):
    windows = set(names).intersection(("hwnd", "windowhandle", "outputwindow"))
    if len(windows) != int(hwnd is not None):
        raise UnboundStream("Expected one window column and an explicit window")
    for metric, source in _METRICS:
        if metric.lower() in names:
            return metric, source, next(iter(windows), None)
    raise UnboundStream("No supported PresentMon interval column")


def read_presentmon(
    stream,
    *,
    host,
    surface,
    pid,
    swap_chain,
    visibility=None,
    hwnd=None,
    live_interval=None,
):
    """Select one stream. A live validator sees only complete, matched intervals."""
    chain = identifier(swap_chain)
    if type(pid) is not int or not 0 < pid < 1 << 32:
        raise InputError("Invalid process ID")
    names, rows = _table(stream, {"processid", "swapchainaddress"})
    metric, source, window = _presentmon_columns(names, hwnd)
    if hwnd is not None:
        hwnd = identifier(hwnd)
    sample = None
    first = True
    for row in rows:
        if (
            process_id(row["processid"]) != pid
            or identifier(row["swapchainaddress"]) != chain
        ):
            continue
        if hwnd is not None and identifier(row[window]) != hwnd:
            # An address can be reused within one PID. Never splice its lifetimes.
            raise UnboundStream("Window conflicts with the selected stream")
        if (
            row.get("host", host) != host
            or row.get("surface", surface) != surface
            or row.get("source", source) != source
        ):
            raise UnboundStream("Labels conflict with the selected stream")
        state = _visibility(row, visibility)
        if sample is None:
            sample = FrameSampler(host, surface, source, state)
            sample.metric = metric
        sample.set_visibility(state)
        first = _read_metric(sample, row, first, live_interval)
    if sample is None:
        raise UnboundStream("No frames for the requested process and swap chain")
    return sample
