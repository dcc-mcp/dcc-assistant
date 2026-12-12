"""Offline CSV to JSON CLI. Never start a capture or probe a process."""

import argparse
import csv
import json
import sys
from contextlib import nullcontext

from .analysis import GOALS, TARGETS, summarize
from .inputs import InputError, read_frames, read_presentmon
from .sampling import HOSTS, SOURCES, SURFACES, VISIBILITY


class _Parser(argparse.ArgumentParser):
    def error(self, message):
        # argparse normally echoes invalid paths, identifiers and values.
        super().error("invalid arguments, see --help")


def _arguments(argv):
    parser = _Parser(description=__doc__, prog="python -m tools.performance")
    commands = parser.add_subparsers(dest="command", required=True)
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("csv", help="UTF-8 input file, or - for stdin")
    common.add_argument("--host", choices=HOSTS, required=True)
    common.add_argument("--surface", choices=SURFACES, required=True)
    common.add_argument("--target-hz", type=int, choices=TARGETS, required=True)
    common.add_argument("--goal", choices=GOALS, default="display")
    common.add_argument(
        "--visibility",
        choices=VISIBILITY,
        help="whole-window state, defaults to unknown",
    )
    frames = commands.add_parser("frames", parents=[common], help="host frame_ms CSV")
    frames.add_argument("--source", choices=SOURCES, required=True)
    present = commands.add_parser("presentmon", parents=[common], help="PresentMon CSV")
    present.add_argument("--pid", type=int, required=True)
    present.add_argument("--swap-chain", required=True, help="decimal or 0x address")
    return parser.parse_args(argv)


def main(argv=None):
    args = _arguments(argv)
    scope = {"host": args.host, "surface": args.surface, "visibility": args.visibility}
    try:
        with (
            nullcontext(sys.stdin)
            if args.csv == "-"
            else open(args.csv, encoding="utf-8-sig", newline="")
        ) as stream:
            if args.command == "frames":
                sample = read_frames(stream, source=args.source, **scope)
            else:
                sample = read_presentmon(
                    stream, pid=args.pid, swap_chain=args.swap_chain, **scope
                )
        report = summarize(sample, args.target_hz, args.goal)
        print(json.dumps(report, allow_nan=False, indent=2))
        return {"pass": 0, "fail": 1, "insufficient_evidence": 2}[report["status"]]
    except InputError as exc:
        print(str(exc), file=sys.stderr)
    except (OSError, csv.Error, ValueError, OverflowError):
        print("Cannot read capture or invalid timing data", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main())
