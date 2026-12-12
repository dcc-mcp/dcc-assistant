# Host and panel performance

Run from the `dcc-assistant` root with Python 3.7+ and the standard library.
The Python tools and tests declare no third-party dependency. The optional
`windows_dxgi.hpp` owner adapter and its synthetic C++ test require a separate
Windows SDK and MSVC developer shell; that test skips without MSVC.
All commands write aggregate JSON to stdout. Importing the package performs no
probes. Only `sample` reads live Windows process counters. No command launches a
host, browser, PresentMon, hook, ETW session or service.

## Passive Windows sampling

For an explicitly authorized run, first confirm the running host through the
project's DCC-MCP `ui-control` and `dcc-cua` route. Use `dccmcp cua -- manifest`
and `dccmcp cua -- ping` for runtime metadata. Before any window observation or
input, report `provider=dcc-cua runtime=<version> pid=<pid> hwnd=<hwnd>` for
the exact target. The sampler checks ownership metadata only. It provides no
authorization, discovery, UI control or workload generation.

The PowerShell variables below stand for verified values from that binding.
Use separate runs for the host and a known WebView child. Supply the actual
host and target rate. If the panel has no verified child HWND, omit that run.

```powershell
$rootArgs = @('--host', 'maya', '--target-hz', '60', '--pid', $hostPid, '--hwnd', $hostHwnd, '--seconds', '15')
python -B -m tools.performance sample @rootArgs --surface host
$panelArgs = @('--surface', 'panel', '--output-pid', $panelPid, '--output-hwnd', $panelHwnd)
python -B -m tools.performance sample @rootArgs @panelArgs
```

`--pid` and `--hwnd` always identify the approved host root. The optional
output pair selects a host viewport in the same PID or a verified child HWND
under that root for `panel`. Both process lifetimes, window owners, window
threads and root ancestry are checked around counter reads. A mismatch or
process exit invalidates the whole run. No process tree, titles, pixels,
command lines or profiles are read. The tool never guesses a renderer or adds
up WebView processes. A shared window owner yields `shared_host_process`.

The `process` object reports elapsed time, snapshot count and nearest-rank P95,
P99 and maximum of CPU use, working set and private committed bytes for the
output **process**. CPU uses kernel plus user time divided by elapsed time.
100% means one busy logical processor and the mean is time-weighted. The
default is 10 seconds at 250 ms. Limits are 1–60 seconds and 100–1000 ms.
The CLI requests limited process queries and synchronization for zero-time
liveness checks. A denial ends the run without retrying with more rights.

With process counters alone expect exit 2, `has_display_data: false`,
`no_display_data` and null FPS, P95/P99 frame times and drop count. The
[Windows composition clock](https://learn.microsoft.com/en-us/windows/win32/api/dwmapi/nf-dwmapi-dwmgetcompositiontiminginfo)
has no per-window binding on current Windows. Poll intervals and CPU use
cannot measure display FPS.

### Optional display evidence

Only add the following arguments if an **already authorized owner** is appending
complete, unfiltered rows to a private local CSV and has independently confirmed
the output PID, HWND and swap chain throughout the run. Use the output window
that owns the chain. A separate GPU process or composition-only chain without
that binding cannot supply this measurement.

```powershell
python -B -m tools.performance sample @rootArgs --surface host --presentmon-csv $hostCsv --swap-chain $hostChain
python -B -m tools.performance sample @rootArgs @panelArgs --presentmon-csv $panelCsv --swap-chain $panelChain
```

The live input is a **window-tagged** PresentMon-style file. A minimal header is
`ProcessID,HWND,SwapChainAddress,DisplayedTime,visibility`. A stock CSV lacking
the window column cannot establish this mapping. Do not add a guessed HWND.
The tool never starts a producer. For the existing [DXGI owner adapter](WINDOWS_DXGI.md),
use its anonymous, completed CSV with the offline `frames` command below.

The sampler reads the UTF-8 header and skips existing rows. It checks file
growth during the run and parses up to 4 MiB of appended data at the end.
Each complete row is checked against the first poll that saw its newline.
Later writes by another process cannot extend this time limit.
Use newline-terminated records, a single header up to 16 KiB and an append-only
file. The first matching non-dropped frame anchors the stream. Its duration
could cross the start boundary. Conflicting HWNDs on one PID and chain,
incomplete records, observed truncation or impossible elapsed durations
invalidate the frame evidence. Preserve the full capture for offline review
if a writer buffers rows. Polling cannot prove uninterrupted visibility, detect
every between-poll replacement or authenticate externally supplied labels.
Only assert `--visibility visible` with independent evidence for the whole run.

## Offline input

`frames` and `presentmon` read one existing UTF-8 CSV (or `-` for stdin).
Neither checks a running process.

```sh
python -B -m tools.performance presentmon capture.csv --host unreal --surface host --pid 1234 --swap-chain 0xA --visibility visible --target-hz 120
python -B -m tools.performance frames panel.csv --host maya --surface panel --source display --target-hz 60
python -B -m tools.performance frames completions.csv --host blender --surface host --source render --goal render --visibility visible --target-hz 90
python -B -m tools.performance frames ticks.csv --host 3dsmax --surface host --source host_tick --target-hz 144
python -B -m tools.performance frames callbacks.csv --host houdini --surface panel --source raf --target-hz 60
```

Use one continuous capture of one surface and one source per invocation. Supply
the actual host, surface, and visibility of that surface throughout the window.
The PID and swap chain above are examples. The caller must establish ownership
from the capture context. A host swap chain can contain a composited panel
without proving its independent update rate. If ownership, continuity or
visibility is uncertain, leave visibility unknown and treat the run as diagnostic.
Keep raw captures local. The report omits application names, paths, process IDs,
addresses, absolute times and input rows.

## Evidence and exit codes

| Source | Interval between consecutive events | Eligible goal |
| --- | --- | --- |
| `raf` | requestAnimationFrame callbacks | Diagnostic only |
| `host_tick` | Host update or idle callbacks | Diagnostic only |
| `cpu_frame` | CPU frame starts | Diagnostic only |
| `present` | Present calls | Diagnostic only |
| `render` | Confirmed render completions for this surface | `--goal render` |
| `display` | Actual display changes for this surface | `--goal display` (default) |

Select `--target-hz` from 60, 90, 120 or 144. The top-level status and exit
code apply to that target and goal only. The `targets` object evaluates all four.
A render result says nothing about display cadence. A single surface result
cannot certify the other surface, a whole DCC, or the monitor refresh setting.

- **2** means `insufficient_evidence` when the source differs from the goal,
  the window contains hidden or unknown periods, or fewer than 100 visible
  intervals or less than 5000 ms are available. Invalid arguments, broken rows,
  conflicting labels and missing untagged stream matches also exit 2 with a
  sanitized stderr error and no verdict. Missing window-bound evidence yields
  JSON with a reason. Interrupting a run discards its results and exits 130.
- **1** means `fail`. With enough evidence, any observed drop or timing miss fails.
- **0** means `pass` for the requested scope. Mean, nearest-rank P95 and P99
  intervals must fit `1000 / Hz` ms, as must the mean of the slowest 1%.
  The comparison allows 0.0005 ms for CSV rounding. These are conservative
  analysis defaults, independent of any product acceptance criteria.

`has_display_data` requires at least one actual display interval. The
`by_visibility` distributions measure the reported `source` only. A diagnostic
source can have timing values while `has_display_data` is false. `dropped`
counts observed non-displayed frames, including an all-dropped stream. It is
null when there are neither display intervals nor drop observations. Long
intervals remain stalls and do not generate hypothetical drops.
FPS equals 1000 divided by the mean interval in ms. `low_1pct_fps` uses the
same formula on the longest
`ceil(N / 100)` intervals. The tool retains long stalls. It cannot detect
pre-filtered drops, missing callbacks, generated content or a falsely labelled
source. Use intact data from a known workload. For generated frames a display
measurement only describes what reached the screen.

## PresentMon input

Select exactly one `ProcessID` and `SwapChainAddress` (decimal or 0x hex).
For window-tagged captures, also pass `--hwnd` with the output HWND. Exactly
one of `HWND`, `WindowHandle` or `OutputWindow` must match. For example,

```powershell
python -B -m tools.performance presentmon $panelCsv --host maya --surface panel --pid $panelPid --hwnd $panelHwnd --swap-chain $panelChain --target-hz 60
```

The reader selects one column for the entire stream, in this order.

1. `DisplayedTime` measures time on screen. `NA` counts as a non-displayed frame.
2. `MsBetweenDisplayChange` measures the previous displayed interval.
   A `Dropped=1` row contributes no display interval.
3. `MsBetweenPresents` yields `present`. `FrameTime` or `MsBetweenAppStart`
   yields `cpu_frame`. These remain diagnostic even at high rates.

A first zero or NA delta for a previous display change or Present call can be
a missing baseline. Later invalid deltas abort the analysis. No missing display
interval is filled from a CPU, GPU or submission field. See the
[PresentMon column definitions](https://github.com/GameTechDev/PresentMon/blob/main/README-ConsoleApplication.md#csv-columns)
and [legacy metrics](https://github.com/GameTechDev/PresentMon/blob/v1.9.2/README.md#csv-columns).

## Host intervals and passive sampler

The minimal `frames` header is `frame_ms`. Each row contains a complete
inter-event duration in milliseconds. Exclude individual GPU work times, latency
and absolute timestamps. Supply `--visibility` for a known constant state or
label each complete interval. This short example produces diagnostics only.

```csv
frame_ms,visibility
16.667,visible
16.650,visible
```

Optional columns `host`, `surface`, `source` must match the CLI. The optional
`event` defaults to `interval`. Empty `frame_ms` is valid only for a `dropped`
event or a `visibility` marker with an explicit state. Accepted states are
`visible`, `hidden` (including minimized or obscured), and `unknown`.
Never assign a duration crossing a visibility boundary to a visible frame.

```python
from tools.performance import FrameSampler, summarize

sample = FrameSampler("maya", "host", "host_tick", "visible")
# The caller owns these callbacks and the measurement window.
def on_tick():
    sample.mark()

def on_visibility_changed(state):
    sample.set_visibility(state)

# After callbacks stop, summarize in memory or export to a caller-owned text stream.
def finish(stream):
    sample.write_csv(stream)
    return summarize(sample, target_hz=60)
```

With `tools` directly on the host's Python path, import from `performance`.
Use one sampler per clock on a single thread for a bounded period. `mark()`
uses a monotonic clock. `mark(now_ns)` also accepts integer timestamps on one
monotonic nanosecond timebase. For measured deltas use `record_ms(value)`.
Call `record_drop()` for known non-displayed frames and `set_visibility(state)`
on every transition, even if callbacks stop. A transition resets the timing
anchor and retains empty hidden periods. The sampler holds intervals in memory
until released. Persist only the allowlisted CSV if needed.

Run the synthetic tests without a host or browser.

```sh
python -B -m unittest discover -s tools/performance -v
python -B -m unittest discover -s tests/performance -v
```
