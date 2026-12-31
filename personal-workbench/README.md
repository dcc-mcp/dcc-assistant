# DCC Buddy personal workbench

This package provides the primary DCC Buddy conversation as controlled React components. Desktop's `MainWorkbench` renders `CenterChatPane` on both its home rail and its mobile chat tab. This directory contains real presentation code from that route, not the separate CueMesh AgentThread or a replacement chat app. It has no entry page, runtime, store, credentials, desktop imports, backend URL, or automatic discovery. Nothing in this change selects a default route.

## Use it

The workbench uses the same npm versions of `@auroraview/agent-ui` and
`@auroraview/icons` as the embedded assistant. It uses the SDK's DCC name
catalog, activity indicator and file cards. The packaged stylesheet scopes those controls
to the workbench so the host does not need to import the full Agent UI theme.

Build this directory before resolving the package exports. The consuming React 19 application can use a workspace/local-file dependency named `@dcc-mcp/personal-workbench`, or install a locally produced `npm pack` tarball from reviewed inputs. The package ships ESM, TypeScript declarations and compiled **scoped CSS**. Its first-party portraits and pet artwork are embedded in the module and require `img-src data:` in the host content security policy. Build from the repository checkout so the shared renderer and artwork are available. No package has been published.

```tsx
import {
  PersonalWorkbenchHeader, PersonalWorkbenchThread, toPersonalTurns,
} from '@dcc-mcp/personal-workbench';
import '@dcc-mcp/personal-workbench/styles.css';

// Inside the host's existing scoped presentation component (not a client/store):
// view = scoped(client, snapshot); session = currentSession(view).
// On disconnect or agent/session mismatch, unmount; don't show the old transcript.
if (!view.connected || !view.agent || !session) return null;
return (
  <PersonalWorkbenchThread
    key={JSON.stringify([view.instanceId, view.agent.id, session.id])}
    currentSurface={activeSurface} // e.g. the host-selected 'desktop' or 'maya'
    turns={toPersonalTurns(view.messages)}
    header={<PersonalWorkbenchHeader agentId={view.agent.id} agentDisplayName={view.agent.name ?? view.agent.id}
      profile={view.agent.profile} />}
    emptyState={<p>No messages in this session.</p>}
  />
);
```

The thread renders the DCC Buddy header by default. Pass `header={null}` for a transcript-only surface or supply a custom header. The `assistant` prop configures the default header. The header keeps the host's trusted `avatar` slot first. It otherwise uses 小L
(`classic`), 小X (`fold`) or 小C (`chick`). For live conversation, supply the
scoped `pending` object with its run key, public text and active `publicDetails`.
Use `notice="approval"` or `notice="error"` for waiting or failure. Supply
`outcome="success"` only after the host confirms completion. Clear it for a new run.
Only a running MCP or CUA tool in the current pending snapshot selects a work pet.
A streaming turn without this snapshot can show thinking or speaking only.
Never infer a protocol from a tool name, title, step description or message text.
Use a structured running tool with explicit protocol metadata. When retrying,
bind the current turn and pending snapshot to the same run key and attempt.
Only the last streaming turn can show activity dots. Approval, failure, a final
outcome or an idle host suppresses stale running indicators. Clear the old
outcome before the next run. See the [shared contract](../docs/shared-conversation.md#current-activity-and-retries).

For the active session header, pass `sessionId` on `PersonalWorkbenchHeader` or the
thread's `assistant` props. The package ships 30 pinned Studio WebPs and matching
static PNGs in `dist/motion`. Success and failure use the final frame. Other states
use the first frame. The PNG stays visible until the first canvas paint
and remains still when the user requests reduced motion.
The header's `motionPreference` defaults to `'system'`. Set `'off'` to skip
atlas loading. Use `'on'` only when the user explicitly opts into animation
despite the OS preference. Visibility and low-battery limits still apply.
Preserve this directory beside the ESM entry or use a bundler that rewrites literal
`new URL(..., import.meta.url)` references. Permit the local asset origin and
`data:` for static fallbacks in the host's `img-src` policy. Only the visible header's
current atlas is requested. A custom `avatar` bypasses the resolver.
Use `motion={(profile, state) => localAtlases[profile]?.[state]}` to override packaged
assets. For history or inactive tabs, omit the session ID or pass `motion={() => undefined}`.
See the [atlas and playback contract](../docs/shared-conversation.md#active-portrait-motion).

The example is a **history-only** consumer. For the live route, pass immutable, host-reconciled `PersonalTurn[]` including the pending turn; preserve a stable turn ID while streaming. The host is the authority on which messages belong to a run: don't deduplicate by prompt text, append a pending prompt a second time, or render a previous session's cache. `toPersonalTurns` only projects ordered history; it pairs by persisted run ID when present or adjacent user → assistant when unkeyed. It does not synthesize timestamps or progress, retain arbitrary metadata, or create a host client. Supply already-filtered display summaries only, never private model traces or secrets. Preamble stripping is typography, **not** data redaction or authorization.

Omit `onCopy`, `onQuote`, `onReport` or `onLoadOlder` when unsupported. `onCopy(text)` can return a promise; success is indicated only after it resolves. Quote passes at most the original 140-character excerpt; report passes a title and the local Markdown. No file path, URL, command or transport is dispatched by the component. `header`, `composer` and `emptyState` are trusted React presentation slots, not HTML from messages. Header navigation intentions are disabled unless a callback is provided. Keeping the host's existing composer and action guards avoids introducing a second send/cancel implementation. Put the view within a height-constrained host container if internal scrolling is desired.

## Image and text interactions

Use a message's `images` list for history or pass `userImages` and `replyImages` on controlled turns. Each approved preview supplies `name`, `mimeType` (PNG, JPEG or WebP) and raw base64 `data`. Both routes share bounded image projection, retry, gallery layout, keyboard preview and zoom. Wrap the component with the exported `PreviewGuard.Provider` when a native overlay needs to be hidden while previewing. Markdown never fetches media. Reply, quote and report actions use only the public display text. Code copy is available only when the host supplies `onCopy`.

## Shared dialog frames

Import `DialogIdentity`, `UserBubble`, `AssistantReplyFrame` and `ComposerFrame` from the package and load its scoped stylesheet once. Their source is `src/conversation/DialogFrame.tsx` and `src/conversation/dialog.css` in dcc-assistant. Use the thread's `composer` for the existing editor, `composerToolbar` for capability controls and `composerActions` for send or stop. A ready-made ComposerFrame passes through unchanged. The caller retains input ownership, paste, drop, permissions and IME handling. The active panel uses the explicitly chosen assistant and colors. It never assigns a different avatar or layout based on the software.

## Embedded panel appearance

The optional `host` prop accepts an application ID, native theme, colors, font, size and approved read-only fields. An explicit `currentSurface` owns the panel identity and rejects unrelated overrides. A physical font size needs both `fontSizeUnit: 'device-px'` and `dpi`. Normal CSS sizes stay unchanged. An unknown host or the default Desktop view retains the existing skin. Use `hostTheme`, `hostPolicy`, `nativeHostStyle`, `hostFields` and `hostComposerKey` in a controlled wrapper as needed. Native docking and keyboard routing remain host-owned. The package includes the Studio references in `dist/host-sources.md`.

## Provenance, scope and deliberate differences

All upstream references below are to **dcc-mcp/dcc-mcp-desktop** [`a3c805ac4a601290f7b4b139649f580af0e069ef`](https://github.com/dcc-mcp/dcc-mcp-desktop/tree/a3c805ac4a601290f7b4b139649f580af0e069ef). Repository-owned code is MIT © 2026 Long Hao. Upstream [LICENSE](LICENSE), [NOTICE](NOTICE), and [TRADEMARKS.md](TRADEMARKS.md) are included. The additional portrait and work-pet art comes from DCC-MCP Studio 0.2.0-rc.1. The compiled utility CSS also carries the [Tailwind MIT notice](licenses/Tailwind-MIT.txt). The archive has no vendor logos, fonts, third-party media or bundled native binaries. React, Lucide, react-markdown and remark-gfm are normal package dependencies/peers, not relicensed source; downstream static-bundle distributors must retain the dependencies' own license notices.

| Desktop source | Preserved | Boundary or difference |
| --- | --- | --- |
| [`MainWorkbench.tsx` home/mobile routing](https://github.com/dcc-mcp/dcc-mcp-desktop/blob/a3c805ac4a601290f7b4b139649f580af0e069ef/src/windows/main/MainWorkbench.tsx#L268-L284) and [desktop home](https://github.com/dcc-mcp/dcc-mcp-desktop/blob/a3c805ac4a601290f7b4b139649f580af0e069ef/src/windows/main/MainWorkbench.tsx#L403-L405) | The component these two primary routes render is the source of this extraction. | The `MainWorkbench` route controller, shell, activity rail, feed, mobile navigation, update UI and side panes are **not** migrated. |
| [`CenterChatPane.tsx` header](https://github.com/dcc-mcp/dcc-mcp-desktop/blob/a3c805ac4a601290f7b4b139649f580af0e069ef/src/windows/main/CenterChatPane.tsx#L501-L597) | Sidebar/live instance count, central profile stage, memory gauge, channel and right-pane controls; responsive breakpoints. | Optional header. A trusted host supplies name/avatar/status/navigation; local Studio portraits and pet poses. The consumer owns live queries, memory and drawers. |
| [`CenterChatPane.tsx` source badge, skins and `TurnItem`](https://github.com/dcc-mcp/dcc-mcp-desktop/blob/a3c805ac4a601290f7b4b139649f580af0e069ef/src/windows/main/CenterChatPane.tsx#L40-L417), [transcript](https://github.com/dcc-mcp/dcc-mcp-desktop/blob/a3c805ac4a601290f7b4b139649f580af0e069ef/src/windows/main/CenterChatPane.tsx#L599-L671) | Timestamp grouping, five assistant/user geometries, quote and reference chips, source badges, error display, history button/archive summary, copy/quote/report bar and responsive widths. | Host-approved raster previews and display labels for feed references. No automatic fetching. No timeline polling, session fallback, built-in starters or `HybridComposer`. Bottom-follow pauses while the reader scrolls back. |
| [`ActivityTraceDisclosure.tsx`](https://github.com/dcc-mcp/dcc-mcp-desktop/blob/a3c805ac4a601290f7b4b139649f580af0e069ef/src/components/chat/ActivityTraceDisclosure.tsx) | Original collapsible running/completed/failed activity, current-step search/command headings, live duration, quiet internal-step filtering, `minimal`, `steps_only` and `expanded` displays. | Host supplies public summaries; the file badge is plain text, no filesystem capability. |
| [`RichMarkdown.tsx`](https://github.com/dcc-mcp/dcc-mcp-desktop/blob/a3c805ac4a601290f7b4b139649f580af0e069ef/src/components/RichMarkdown.tsx), [`AgUiWidgets.tsx` document card](https://github.com/dcc-mcp/dcc-mcp-desktop/blob/a3c805ac4a601290f7b4b139649f580af0e069ef/src/components/AgUiWidgets.tsx#L18-L190) | Original table rows, callout/blockquote, task list, inline code, code token renderer with wrap/line numbers, GFM, document thumbnails driven by display metadata or supplied preview text. | Markdown links/images are inert text and raw HTML is skipped. No deep links, JS execution, AG-UI forms, raw file open, fetch, external browser, or media echoes. Code copying uses the host callback. |
| [`tokens.css`](https://github.com/dcc-mcp/dcc-mcp-desktop/blob/a3c805ac4a601290f7b4b139649f580af0e069ef/src/styles/tokens.css), [`dccCatalog.ts`](https://github.com/dcc-mcp/dcc-mcp-desktop/blob/a3c805ac4a601290f7b4b139649f580af0e069ef/src/config/dccCatalog.ts), [`dcc-catalog.json`](https://github.com/dcc-mcp/dcc-mcp-desktop/blob/a3c805ac4a601290f7b4b139649f580af0e069ef/config/dcc-catalog.json), [`useWorkbenchStore.ts` preamble parsing](https://github.com/dcc-mcp/dcc-mcp-desktop/blob/a3c805ac4a601290f7b4b139649f580af0e069ef/src/stores/useWorkbenchStore.ts#L208-L288) | Original dark/light skin values, prose rhythm, text catalog/alias/version matching, bounded stripping of known envelope headers. | Local scope instead of `html`; local/system font fallbacks only. Only text identity fields copied from catalog. Header parser has no store or storage dependency. |

## Verify and integrate

From `personal-workbench/` with Node 22.14+ and npm:

```sh
npm ci --ignore-scripts
npm test                      # TypeScript ESM/declarations, scoped CSS, server-render and model tests
npm run test:browser          # Playwright Chromium must already be available
npm pack --dry-run            # inspect what would ship, no publishing
```

For installed Edge in PowerShell, run `$env:ASSISTANT_TEST_BROWSER = 'msedge'` before the browser test. Once npm's cache is primed, use `npm ci --offline --ignore-scripts`; an uncached checkout still requires the declared packages. The test-only React consumer imports the compiled package by name and runs in a browser with controlled in-memory responses, no real backend or DCC. It exercises stream → completion, disclosure, history, text intents, narrow/desktop layouts, skin change, CSS isolation and absence of external requests. Neither the test fixture nor its tooling is part of the production entry.

**Remaining acceptance gates:** wire this package as an **opt-in primary presentation** in the shared app from [PR #2](https://github.com/dcc-mcp/dcc-assistant/pull/2) using its existing scope and composer guards, and run side-by-side screenshot, localization, keyboard, streaming-reconciliation and desktop/Maya dock checks with authorized representative sessions. Validate retained capabilities and loss of connection in real hosts, handle remaining primary-route features intentionally, and verify bundle/dependency notices and ZIP pins. Until then keep the original Desktop route and existing shared app unchanged. See [extraction tracker #1](https://github.com/dcc-mcp/dcc-assistant/issues/1) and [Desktop adoption #32](https://github.com/dcc-mcp/dcc-mcp-desktop/issues/32). No release or cutover is implied.
