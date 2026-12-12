# Foreground display sampling on Windows

Use [windows_dxgi.hpp](windows_dxgi.hpp) only in a separately authorized native
owner of a **known, live** DXGI swap chain. It is a passive C++17 header.
No executable attaches by PID. A PID, HWND or address from a CSV cannot give
another process a valid COM object. If the owner cannot supply the exact chain
and its presentation callbacks, record **insufficient evidence**.

For read-only process diagnostics from outside the host, see
[passive Windows sampling](README.md#passive-windows-sampling). Its optional
window-tagged CSV input requires independent ownership evidence. This header
keeps its original anonymous CSV format for completed offline analysis.

## Why this scope

The upstream PresentMon [ETW session](https://github.com/GameTechDev/PresentMon/blob/02aa0982242107ff8241bf05e814ffea397663be/PresentData/PresentMonTraceSession.cpp#L140-L159)
filters event IDs. Its [output thread](https://github.com/GameTechDev/PresentMon/blob/02aa0982242107ff8241bf05e814ffea397663be/PresentMon/OutputThread.cpp#L110-L143)
selects the target PID. An output filter cannot guarantee collection limited to
one process. Windows describes [PID scope filters](https://learn.microsoft.com/en-us/windows/win32/api/evntprov/ns-evntprov-event_filter_descriptor)
separately. Do not start PresentMon, WPR, xperf, a service or an ETW session for
this workflow. No package, privilege change, desktop duplication or screenshot
is needed. Keep any separately authorized, existing PresentMon CSV on the
[offline reader](README.md#presentmon-input) path.

Measure one surface during a known continuous workload. A host swap chain
cannot establish the update rate of an embedded WebView, a texture or a panel
composited into it. A different process, a composition-only chain without an
HWND, OpenGL and Vulkan are outside this adapter's scope. Never select a busy
chain by heuristic or substitute an animation callback.

## Owner integration for a later authorized run

Use a Windows SDK with DXGI flip support. Link User32.lib and Dwmapi.lib.
Keep the COM reference alive on the owner's presentation thread for the whole
run. Resolve the approved process, foreground root HWND, output HWND and chain
from that owner's existing binding. The output can be the root itself or its
child. Do not scan windows, inject a module or convert an integer to a pointer.

~~~cpp
#include "windows_dxgi.hpp"
using namespace dcc_assistant::performance;

// Once, before the approved workload. Keep this object across calls.
ForegroundDxgiCapture capture({approved_pid, approved_root, approved_hwnd, owned_chain}, 1200);

// Immediately after each existing Present or Present1 on that chain.
// Pass the actual return code, arguments and visibility since the previous call.
const auto state = capture.after_present(
    presented_chain, hr, sync_interval, flags, continuously_visible);

// Stop observing at the first state other than collecting. After the run,
// export only a complete, nonempty CSV to a private local stream.
if (state == CaptureState::complete) {
    const auto csv = capture.csv();
    if (!csv.empty()) private_stream << csv;
}
~~~

The owner must track continuous visibility, including occlusion and activation
changes between calls. Pass false on uncertainty. Invalidate the capture on
the same thread with capture.invalidate() on any focus loss, hidden interval,
resize, device change, replacement or interruption, even while presents stop.
Discard unfinished data if callbacks cease. The sampler creates no timer,
thread, file or session and has nothing to stop outside the owner.

On each observation the adapter compares the foreground HWND, checks the
approved HWNDs belong to the current PID, verifies ancestry, client area,
visibility, minimization and cloaking, and checks the chain descriptor.
[IsWindowVisible](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-iswindowvisible)
alone cannot detect occlusion. Use one local display, a windowed flip chain,
no tearing, no competing fullscreen application and unmodified Present
arguments. Unsupported configurations or any error yield no CSV. Keep the
failed state in the run notes. Do not discard failed attempts and report only
a successful subset.

## Interpretation

- The first callback establishes the submission baseline. Earlier queued frames
  are ignored. The next submitted ID must be observed on screen to anchor time.
  Each callback must advance the submitted ID exactly once. Repeated observations
  of the same displayed ID add no interval.
- For each new displayed ID, [DXGI frame statistics](https://learn.microsoft.com/en-us/windows/win32/api/dxgi/ns-dxgi-dxgi_frame_statistics)
  must place SyncRefreshCount and PresentRefreshCount on the same refresh.
  Subtract those aligned SyncQPCTime values before converting ticks to ms.
  This is OS-reported display timing with [approximate vblank timestamps](https://learn.microsoft.com/en-us/windows/win32/direct3ddxgi/dxgi-flip-model#frame-synchronization-of-dxgi-flip-model-apps).
  CPU callback times, nominal Hz and GPU work durations never determine FPS.
- A consecutive ID after several refreshes produces one full long interval.
  With [tearing disabled](https://learn.microsoft.com/en-us/windows/win32/direct3ddxgi/dxgi-present),
  skipped, individually observed submission IDs between adjacent displayed
  refreshes have no intermediate refresh available. Emit one inferred dropped
  event per skipped ID, in order, before that interval. There is no timestamp
  or duration for an image that never reached the screen. If both IDs and
  refreshes skip, missed observations are possible. Reject the whole window.
- Only the initial warmup read may be disjoint. Later disjoint statistics,
  mismatched refreshes, counter wrap, time regression or ambiguous gaps
  invalidate the run. [GetFrameStatistics limitations](https://learn.microsoft.com/en-us/windows/win32/api/dxgi/nf-dxgi-idxgiswapchain-getframestatistics)
  include some hardware flip queues. The sampler never forces a compositor flush.
- The window ends at the requested number of complete display intervals.
  Pending submissions after that display are outside the window. Choose
  1–8192 intervals before starting. The default 1200 takes about 20 s at
  60 FPS. The next callback at 60 s or beyond 32768 additional submissions
  rejects an unfinished capture. Only event type, interval, source and
  visibility are exported. No absolute time, PID, HWND, address or image leaves
  the sampler.

## Commands from the dcc-assistant root

Run synthetic tests in an x64 MSVC developer shell with Python 3.7+.
The Windows test compiles a temporary console fixture and exercises fake
observations through the existing reader. It skips without MSVC. No real
window, graphics device or process trace participates.

~~~powershell
python -B -m unittest discover -s tools/performance -v
~~~

After an authorized owner has exported a complete CSV, use the existing
[analysis and exit codes](README.md#evidence-and-exit-codes). Replace the
example host and surface with the verified binding. Keep the file local.
The reader takes visibility from the CSV.

~~~powershell
python -B -m tools.performance frames .\foreground.csv --host maya --surface host --source display --goal display --target-hz 60
~~~
