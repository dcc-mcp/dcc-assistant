"""Strict CSV readers. Only an allowlist of fixed labels can enter a report."""

import csv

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


def _number(text, base=None):
    try:
        return float(text) if base is None else int(text, base)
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


def _chain(value):
    text = str(value).strip().lower()
    return _number(text, 16 if text.startswith("0x") else 10)


def _read_metric(sample, row, first):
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
    sample.record_ms(_number(value))
    return False


def read_presentmon(stream, *, host, surface, pid, swap_chain, visibility=None):
    """Select a caller-identified PID and swap chain. Never infer panel ownership."""
    chain = _chain(swap_chain)
    if type(pid) is not int or pid <= 0 or chain <= 0:
        raise InputError("A positive process ID and swap chain are required")
    names, rows = _table(stream, {"processid", "swapchainaddress"})
    for metric, source in _METRICS:
        if metric.lower() in names:
            break
    else:
        raise InputError("No supported PresentMon interval column")
    sample = None
    first = True
    for row in rows:
        if (
            _number(row["processid"], 10) != pid
            or _chain(row["swapchainaddress"]) != chain
        ):
            continue
        state = _visibility(row, visibility)
        if sample is None:
            sample = FrameSampler(host, surface, source, state)
            sample.metric = metric
        sample.set_visibility(state)
        first = _read_metric(sample, row, first)
    if sample is None:
        raise InputError("No frames for the requested process and swap chain")
    return sample
