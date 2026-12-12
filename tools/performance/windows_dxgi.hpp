// Passive, in-process sampling of one owner-supplied windowed DXGI flip chain.
// Call only on its presentation thread. No ETW session, hook, polling thread or I/O.
#pragma once

#include <windows.h>
#include <dwmapi.h>
#include <dxgi.h>

#include <iomanip>
#include <locale>
#include <sstream>
#include <string>
#include <vector>

namespace dcc_assistant::performance {

struct DxgiTarget {
    DWORD pid;
    HWND foreground;       // Confirmed top-level window.
    HWND output;           // Swap-chain HWND, possibly a child.
    IDXGISwapChain* chain; // Borrowed from the owner for the entire capture.
};

enum class CaptureState {
    collecting,
    complete,
    invalid_target,
    visibility_lost,
    unsupported_present,
    statistics_unavailable,
    discontinuity,
    ambiguous_gap,
    limit_reached
};

namespace detail {

struct Observation {
    UINT submitted{};
    DXGI_FRAME_STATISTICS frame{};
    LONGLONG now{};
};

struct WindowsDxgi {
    static DWORD pid() { return GetCurrentProcessId(); }

    static bool owned_by(HWND window, DWORD pid) {
        DWORD owner{};
        return GetWindowThreadProcessId(window, &owner) && owner == pid;
    }

    static bool foreground(const DxgiTarget& target) {
        // Compare handles only. Never query a different foreground window.
        if (GetForegroundWindow() != target.foreground || !owned_by(target.foreground, target.pid) ||
            !owned_by(target.output, target.pid) ||
            GetAncestor(target.output, GA_ROOT) != target.foreground) {
            return false;
        }
        RECT area{};
        if (!IsWindowVisible(target.output) || IsIconic(target.foreground) || IsIconic(target.output) ||
            !GetClientRect(target.output, &area) || area.right <= 0 || area.bottom <= 0) {
            return false;
        }
        DWORD cloaked{};
        const auto hr =
            DwmGetWindowAttribute(target.foreground, DWMWA_CLOAKED, &cloaked, sizeof(cloaked));
        return hr == S_OK && !cloaked;
    }

    static bool matches(const DxgiTarget& target, const DXGI_SWAP_CHAIN_DESC& desc) {
        return desc.OutputWindow == target.output && desc.Windowed &&
               !(desc.Flags & DXGI_SWAP_CHAIN_FLAG_ALLOW_TEARING) &&
               (desc.SwapEffect == DXGI_SWAP_EFFECT_FLIP_SEQUENTIAL ||
                desc.SwapEffect == DXGI_SWAP_EFFECT_FLIP_DISCARD);
    }

    static bool supported(const DxgiTarget& target) {
        DXGI_SWAP_CHAIN_DESC desc{};
        return GetSystemMetrics(SM_CMONITORS) == 1 && !GetSystemMetrics(SM_REMOTESESSION) &&
               target.chain->GetDesc(&desc) == S_OK && matches(target, desc);
    }

    static LONGLONG frequency() {
        LARGE_INTEGER value{};
        return QueryPerformanceFrequency(&value) ? value.QuadPart : 0;
    }

    static bool read(IDXGISwapChain* chain, bool warmup, Observation& sample) {
        if (chain->GetLastPresentCount(&sample.submitted) != S_OK) {
            return false;
        }
        const HRESULT hr = chain->GetFrameStatistics(&sample.frame);
        // DXGI can mark the very first read disjoint. Never use it as a frame.
        if (hr != S_OK && !(warmup && hr == DXGI_ERROR_FRAME_STATISTICS_DISJOINT)) {
            return false;
        }
        LARGE_INTEGER now{};
        if (!QueryPerformanceCounter(&now)) {
            return false;
        }
        sample.now = now.QuadPart;
        return true;
    }
};

template <class Probe>
class Capture {
public:
    explicit Capture(DxgiTarget target, unsigned intervals = 1200)
        : target_(target), requested_(intervals) {
        if (!intervals || intervals > 8192 || !target.pid || !target.foreground || !target.output ||
            !target.chain || target.pid != Probe::pid()) {
            state_ = CaptureState::invalid_target;
            return;
        }
        intervals_.reserve(intervals);
    }

    CaptureState state() const { return state_; }

    // Also call on focus loss, occlusion, resize or any gap between callbacks.
    void invalidate() { state_ = CaptureState::visibility_lost; }

    // After every real Present/Present1 of this chain, with its original arguments.
    // The owner must attest uninterrupted visibility, including between callbacks.
    CaptureState after_present(IDXGISwapChain* chain, HRESULT result, UINT sync_interval, UINT flags,
                               bool continuously_visible) {
        if (state_ != CaptureState::collecting) {
            return state_;
        }
        if (chain != target_.chain) {
            return state_ = CaptureState::invalid_target;
        }
        if (result != S_OK || sync_interval > 4 || flags != 0) {
            return state_ = CaptureState::unsupported_present;
        }
        if (!continuously_visible || !Probe::foreground(target_)) {
            return state_ = CaptureState::visibility_lost;
        }
        if (!Probe::supported(target_)) {
            return state_ = CaptureState::unsupported_present;
        }

        Observation sample{};
        if (!Probe::read(chain, !start_, sample) || sample.now <= 0) {
            return state_ = CaptureState::statistics_unavailable;
        }
        if (!Probe::foreground(target_)) {
            return state_ = CaptureState::visibility_lost;
        }
        return state_ = observe(sample);
    }

    // Serialize only a closed window, off the measurement path. Never emit IDs or QPCs.
    std::string csv() const {
        if (state_ != CaptureState::complete) {
            return {};
        }
        std::ostringstream out;
        out.imbue(std::locale::classic());
        out << "source,visibility,event,frame_ms\n" << std::setprecision(17);
        for (const auto& item : intervals_) {
            for (UINT i = 0; i < item.drops; ++i) {
                out << "display,visible,dropped,\n";
            }
            out << "display,visible,interval," << 1000.0 * item.ticks / frequency_ << '\n';
        }
        return out ? out.str() : std::string{};
    }

private:
    CaptureState observe(const Observation& sample) {
        if (!start_) {
            frequency_ = Probe::frequency();
            if (frequency_ <= 0) {
                return CaptureState::statistics_unavailable;
            }
            start_ = last_read_ = sample.now;
            baseline_ = submitted_ = sample.submitted;
            return CaptureState::collecting;
        }
        if (sample.now < last_read_ || !sample.submitted || sample.submitted != submitted_ + 1) {
            return CaptureState::discontinuity;
        }
        last_read_ = sample.now;
        submitted_ = sample.submitted;
        if ((sample.now - start_) / frequency_ >= 60 || submitted_ - baseline_ > 32768) {
            return CaptureState::limit_reached;
        }

        const auto& frame = sample.frame;
        const UINT id = frame.PresentCount;
        const UINT refresh = frame.PresentRefreshCount;
        const LONGLONG ticks = frame.SyncQPCTime.QuadPart;
        if (!last_id_ && id <= baseline_) {
            return CaptureState::collecting;
        }
        if (id < last_id_ || id > submitted_) {
            return CaptureState::discontinuity;
        }
        if (id == last_id_) {
            return refresh == last_refresh_ ? CaptureState::collecting : CaptureState::discontinuity;
        }

        // SyncQPCTime belongs to SyncRefreshCount, not necessarily this display.
        if (!refresh || refresh != frame.SyncRefreshCount || ticks < start_ || ticks > sample.now ||
            ticks <= last_ticks_ || refresh <= last_refresh_) {
            return CaptureState::discontinuity;
        }
        if (!last_id_) {
            if (id != baseline_ + 1) {
                return CaptureState::ambiguous_gap;
            }
        } else {
            const UINT skipped = id - last_id_ - 1;
            // Without tearing, adjacent refreshes leave no slot for an intermediate
            // present. A wider gap could also mean a missed observation.
            if (skipped && refresh != last_refresh_ + 1) {
                return CaptureState::ambiguous_gap;
            }
            intervals_.push_back({ticks - last_ticks_, skipped});
        }
        last_id_ = id;
        last_refresh_ = refresh;
        last_ticks_ = ticks;
        return intervals_.size() == requested_ ? CaptureState::complete : CaptureState::collecting;
    }

    struct Interval {
        LONGLONG ticks;
        UINT drops;
    };
    DxgiTarget target_;
    unsigned requested_;
    CaptureState state_ = CaptureState::collecting;
    std::vector<Interval> intervals_;
    LONGLONG start_{}, last_read_{}, frequency_{}, last_ticks_{};
    UINT baseline_{}, submitted_{}, last_id_{}, last_refresh_{};
};

} // namespace detail

using ForegroundDxgiCapture = detail::Capture<detail::WindowsDxgi>;

} // namespace dcc_assistant::performance
