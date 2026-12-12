"""Analyze existing CSVs or passively sample one explicitly bound Windows output."""

import argparse
import csv
import json
import sys
from contextlib import nullcontext

from .analysis import GOALS, TARGETS, summarize, unavailable
from .inputs import (
    InputError,
    UnboundStream,
    identifier,
    process_id,
    read_frames,
    read_presentmon,
)
from .sampling import HOSTS, SOURCES, SURFACES, VISIBILITY


class _Parser(argparse.ArgumentParser):
    def error(self, message):
        # argparse normally echoes invalid paths, identifiers and values.
        super().error("invalid arguments, see --help")


def _arguments(argv):
    parser = _Parser(description=__doc__, prog="python -m tools.performance")
    commands = parser.add_subparsers(dest="command", required=True)
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--host", choices=HOSTS, required=True)
    common.add_argument("--surface", choices=SURFACES, required=True)
    common.add_argument("--target-hz", type=int, choices=TARGETS, required=True)
    common.add_argument(
        "--visibility",
        choices=VISIBILITY,
        help="whole-window state, defaults to unknown",
    )
    offline = argparse.ArgumentParser(add_help=False, parents=[common])
    offline.add_argument("csv", help="UTF-8 input file, or - for stdin")
    offline.add_argument("--goal", choices=GOALS, default="display")
    frames = commands.add_parser("frames", parents=[offline], help="host frame_ms CSV")
    frames.add_argument("--source", choices=SOURCES, required=True)
    present = commands.add_parser(
        "presentmon", parents=[offline], help="PresentMon CSV"
    )
    present.add_argument("--pid", type=process_id, required=True)
    present.add_argument(
        "--swap-chain", type=identifier, required=True, help="decimal or 0x address"
    )
    present.add_argument(
        "--hwnd", type=identifier, help="required for window-tagged CSVs"
    )
    live = commands.add_parser(
        "sample",
        parents=[common],
        allow_abbrev=False,
        help="read process counters and optional appended frame rows on Windows",
    )
    live.add_argument("--pid", type=process_id, required=True, help="approved host PID")
    live.add_argument(
        "--hwnd", type=identifier, required=True, help="approved root HWND"
    )
    live.add_argument("--output-pid", type=process_id, help="owner of the output HWND")
    live.add_argument(
        "--output-hwnd", type=identifier, help="child HWND, required for panel"
    )
    live.add_argument("--seconds", type=int, default=10, help="1-60, default 10")
    live.add_argument(
        "--interval-ms", type=int, default=250, help="100-1000, default 250"
    )
    live.add_argument(
        "--presentmon-csv", help="existing, window-tagged append-only CSV"
    )
    live.add_argument(
        "--swap-chain", type=identifier, help="verified output chain for that CSV"
    )
    return parser.parse_args(argv)


def _run(args):
    scope = {"host": args.host, "surface": args.surface, "visibility": args.visibility}
    if args.command == "sample":
        from .passive import PassiveCapture
        from .windows_process import Target

        target = Target.bind(
            args.surface, args.pid, args.hwnd, args.output_pid, args.output_hwnd
        )
        return PassiveCapture(
            target,
            target_hz=args.target_hz,
            seconds=args.seconds,
            interval_ms=args.interval_ms,
            presentmon_csv=args.presentmon_csv,
            swap_chain=args.swap_chain,
            **scope,
        ).run()
    with (
        nullcontext(sys.stdin)
        if args.csv == "-"
        else open(args.csv, encoding="utf-8-sig", newline="")
    ) as stream:
        if args.command == "frames":
            capture = read_frames(stream, source=args.source, **scope)
        else:
            try:
                capture = read_presentmon(
                    stream,
                    pid=args.pid,
                    swap_chain=args.swap_chain,
                    hwnd=args.hwnd,
                    **scope,
                )
            except UnboundStream:
                if args.hwnd is None or args.goal != "display":
                    raise
                return unavailable(
                    args.host, args.surface, args.target_hz, "unbound_frame_stream"
                )
    return summarize(capture, args.target_hz, args.goal)


def main(argv=None):
    args = _arguments(argv)
    try:
        report = _run(args)
        print(json.dumps(report, allow_nan=False, indent=2))
        return {"pass": 0, "fail": 1, "insufficient_evidence": 2}[report["status"]]
    except KeyboardInterrupt:
        print("Sampling interrupted, results discarded", file=sys.stderr)
        return 130
    except InputError as exc:
        print(str(exc), file=sys.stderr)
    except (OSError, csv.Error, ValueError, OverflowError):
        print("Cannot read capture or invalid timing data", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main())
