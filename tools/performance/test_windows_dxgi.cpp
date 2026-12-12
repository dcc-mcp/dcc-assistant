// Synthetic observations only. No native probe, window, COM object or graphics device.
#include "windows_dxgi.hpp"

#include <cstdlib>
#include <iostream>

namespace perf = dcc_assistant::performance;
using State = perf::CaptureState;

static void check(bool passed, int line) {
    if (!passed) {
        std::cerr << "Synthetic DXGI check failed at line " << line << '\n';
        std::exit(1);
    }
}
#define CHECK(condition) check((condition), __LINE__)

struct Fake {
    static inline bool focused, supported_chain, readable, lose_focus;
    static inline unsigned reads;
    static inline perf::detail::Observation sample;
    static DWORD pid() { return 7; }
    static bool foreground(const perf::DxgiTarget&) { return focused; }
    static bool supported(const perf::DxgiTarget&) { return supported_chain; }
    static LONGLONG frequency() { return 3000000; }
    static bool read(IDXGISwapChain*, bool warmup, perf::detail::Observation& output) {
        CHECK(warmup == (reads == 0));
        ++reads;
        output = sample;
        if (lose_focus) {
            focused = false;
        }
        return readable;
    }
    static void reset() {
        focused = supported_chain = readable = true;
        lose_focus = false;
        reads = 0;
    }
};

using Capture = perf::detail::Capture<Fake>;

// Opaque identity tokens only. No pointers are dereferenced.
static int tokens[4];
static const perf::DxgiTarget fixture_target{7, reinterpret_cast<HWND>(&tokens[0]),
                                             reinterpret_cast<HWND>(&tokens[1]),
                                             reinterpret_cast<IDXGISwapChain*>(&tokens[2])};
static constexpr LONGLONG epoch = 9007199254740993LL;

static State step(Capture& capture, UINT submitted, UINT displayed, UINT refresh, LONGLONG ticks,
                  bool aligned = true) {
    auto& observation = Fake::sample;
    observation.submitted = submitted;
    observation.frame.PresentCount = displayed;
    observation.frame.PresentRefreshCount = refresh;
    observation.frame.SyncRefreshCount = refresh + (aligned ? 0 : 1);
    observation.frame.SyncQPCTime.QuadPart = epoch + ticks;
    // Vary callback latency independently of the displayed interval.
    observation.now = epoch + ticks + 100 + (submitted % 3) * 400;
    return capture.after_present(fixture_target.chain, S_OK, 1, 0, true);
}

static Capture started(unsigned intervals = 2) {
    Fake::reset();
    Capture run(fixture_target, intervals);
    CHECK(step(run, 10, 8, 50, 0) == State::collecting);
    CHECK(step(run, 11, 10, 51, 50000) == State::collecting);  // pre-window queue
    CHECK(step(run, 12, 11, 52, 100000) == State::collecting); // first display
    CHECK(run.csv().empty());
    return run;
}

static void test_chain_description() {
    using Native = perf::detail::WindowsDxgi;
    DXGI_SWAP_CHAIN_DESC desc{};
    desc.OutputWindow = fixture_target.output;
    desc.Windowed = TRUE;
    desc.SwapEffect = DXGI_SWAP_EFFECT_FLIP_SEQUENTIAL;
    CHECK(Native::matches(fixture_target, desc));
    desc.SwapEffect = DXGI_SWAP_EFFECT_FLIP_DISCARD;
    CHECK(Native::matches(fixture_target, desc));
    desc.OutputWindow = fixture_target.foreground;
    CHECK(!Native::matches(fixture_target, desc));
    desc.OutputWindow = fixture_target.output;
    desc.Windowed = FALSE;
    CHECK(!Native::matches(fixture_target, desc));
    desc.Windowed = TRUE;
    desc.Flags = DXGI_SWAP_CHAIN_FLAG_ALLOW_TEARING;
    CHECK(!Native::matches(fixture_target, desc));
    desc.Flags = 0;
    desc.SwapEffect = DXGI_SWAP_EFFECT_DISCARD;
    CHECK(!Native::matches(fixture_target, desc));
}

static void test_scope() {
    Fake::reset();
    auto unbound = fixture_target;
    unbound.pid = 8;
    CHECK(Capture(unbound).state() == State::invalid_target);
    unbound = fixture_target;
    unbound.chain = nullptr;
    CHECK(Capture(unbound).state() == State::invalid_target);
    CHECK(Capture(fixture_target, 0).state() == State::invalid_target);
    CHECK(Capture(fixture_target, 8193).state() == State::invalid_target);
    auto* other = reinterpret_cast<IDXGISwapChain*>(&tokens[3]);
    CHECK(Capture(fixture_target).after_present(other, S_OK, 1, 0, true) == State::invalid_target);
    CHECK(Capture(fixture_target).after_present(fixture_target.chain, S_OK, 1, 0, false) ==
          State::visibility_lost);
    CHECK(
        Capture(fixture_target).after_present(fixture_target.chain, DXGI_STATUS_OCCLUDED, 1, 0, true) ==
        State::unsupported_present);
    CHECK(
        Capture(fixture_target).after_present(fixture_target.chain, S_OK, 0, DXGI_PRESENT_TEST, true) ==
        State::unsupported_present);
    Fake::supported_chain = false;
    CHECK(Capture(fixture_target).after_present(fixture_target.chain, S_OK, 1, 0, true) ==
          State::unsupported_present);
    Fake::focused = false;
    CHECK(Capture(fixture_target).after_present(fixture_target.chain, S_OK, 1, 0, true) ==
          State::visibility_lost);
    CHECK(Fake::reads == 0);

    auto lost = started();
    Fake::lose_focus = true;
    CHECK(step(lost, 13, 12, 53, 150000) == State::visibility_lost);
    Fake::focused = true;
    CHECK(step(lost, 14, 13, 54, 200000) == State::visibility_lost);
    CHECK(lost.csv().empty());
    auto interrupted = started();
    interrupted.invalidate();
    CHECK(step(interrupted, 13, 12, 53, 150000) == State::visibility_lost);
    CHECK(interrupted.csv().empty());
}

static void test_discontinuities() {
    Fake::reset();
    Capture missing_anchor(fixture_target, 1);
    CHECK(step(missing_anchor, 10, 9, 50, 0) == State::collecting);
    CHECK(step(missing_anchor, 11, 10, 51, 50000) == State::collecting);
    CHECK(step(missing_anchor, 12, 12, 52, 100000) == State::ambiguous_gap);
    auto unavailable = started();
    Fake::readable = false;
    CHECK(step(unavailable, 13, 12, 53, 150000) == State::statistics_unavailable);
    auto missed_call = started();
    CHECK(step(missed_call, 14, 12, 53, 150000) == State::discontinuity);
    auto wrong_refresh = started();
    CHECK(step(wrong_refresh, 13, 12, 53, 150000, false) == State::discontinuity);
    auto regression = started();
    CHECK(step(regression, 13, 12, 53, 99000) == State::discontinuity);
    auto repeated_time = started();
    CHECK(step(repeated_time, 13, 12, 53, 100000) == State::discontinuity);
    auto repeated_refresh = started();
    CHECK(step(repeated_refresh, 13, 12, 52, 150000) == State::discontinuity);
    auto future_id = started();
    CHECK(step(future_id, 13, 14, 53, 150000) == State::discontinuity);
    auto timeout = started();
    CHECK(step(timeout, 13, 12, 53, 61 * Fake::frequency()) == State::limit_reached);
    auto ambiguous = started();
    CHECK(step(ambiguous, 13, 12, 53, 150000) == State::collecting);
    CHECK(step(ambiguous, 14, 14, 55, 250000) == State::ambiguous_gap);
    CHECK(step(ambiguous, 15, 15, 56, 300000) == State::ambiguous_gap);
    CHECK(ambiguous.csv().empty());
}

int main(int argc, char** argv) {
    test_chain_description();
    test_scope();
    test_discontinuities();
    const std::string mode = argc == 2 ? argv[1] : "";
    CHECK(mode == "regular" || mode == "drop" || mode == "stall");
    auto run = started(310);
    UINT id = 11, submitted = 12, refresh = 52;
    LONGLONG ticks = 100000;
    for (unsigned i = 0; i < 310; ++i) {
        if (i == 5 && mode == "drop") {
            CHECK(step(run, ++submitted, id, refresh, ticks + 1000, false) == State::collecting);
            ++id; // one confirmed non-displayed submission between adjacent refreshes
        }
        const UINT count = i == 5 && mode == "stall" ? 3 : 1;
        refresh += count;
        ticks += count * 50000;
        CHECK(step(run, ++submitted, ++id, refresh, ticks) ==
              (i == 309 ? State::complete : State::collecting));
    }
    CHECK(!run.csv().empty());
    std::cout << run.csv();
}
