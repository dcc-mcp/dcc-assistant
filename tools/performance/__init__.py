"""Headless frame sampling and analysis. No SDK imports or active probes."""

from .analysis import summarize
from .inputs import read_frames, read_presentmon
from .sampling import FrameSampler

__all__ = ["FrameSampler", "read_frames", "read_presentmon", "summarize"]
