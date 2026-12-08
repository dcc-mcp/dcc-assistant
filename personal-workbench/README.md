# Personal workbench transcript

The **primary** personal conversation from DCC-MCP Desktop, extracted as controlled React components. Desktop's `MainWorkbench` renders `CenterChatPane` on both its home rail and its mobile chat tab. This directory contains real presentation code from that route, not the separate CueMesh AgentThread or a replacement chat app. It has no entry page, runtime, store, credentials, desktop imports, backend URL, or automatic discovery. Nothing in this change selects a default route.

## Use it

Build this directory before resolving the package exports. The consuming React 19 application can use a workspace/local-file dependency named `@dcc-mcp/personal-workbench`, or install a locally produced `npm pack` tarball from reviewed inputs. The package ships ESM, TypeScript declarations, and compiled **scoped CSS**: no Tailwind plugin, remote font, copied image, or additional browser capability is required by the consumer. No package has been published.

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
    header={<PersonalWorkbenchHeader agentDisplayName={view.agent.name ?? view.agent.id} />}
    emptyState={<p>No messages in this session.</p>}
  />
);
```

The example is a **history-only** consumer. For the live route, pass immutable, host-reconciled `PersonalTurn[]` including the pending turn; preserve a stable turn ID while streaming. The host is the authority on which messages belong to a run: don't deduplicate by prompt text, append a pending prompt a second time, or render a previous session's cache. `toPersonalTurns` only projects ordered history; it pairs by persisted run ID when present or adjacent user → assistant when unkeyed. It does not synthesize timestamps or progress, retain arbitrary metadata, or create a host client. Supply already-filtered display summaries only, never private model traces or secrets. Preamble stripping is typography, **not** data redaction or authorization.

Omit `onCopy`, `onQuote`, `onReport` or `onLoadOlder` when unsupported. `onCopy(text)` can return a promise; success is indicated only after it resolves. Quote passes at most the original 140-character excerpt; report passes a title and the local Markdown. No file path, URL, command or transport is dispatched by the component. `header`, `composer` and `emptyState` are trusted React presentation slots, not HTML from messages. Header navigation intentions are disabled unless a callback is provided. Keeping the host's existing composer and action guards avoids introducing a second send/cancel implementation. Put the view within a height-constrained host container if internal scrolling is desired.

## Provenance, scope and deliberate differences

All upstream references below are to **dcc-mcp/dcc-mcp-desktop** [`a3c805ac4a601290f7b4b139649f580af0e069ef`](https://github.com/dcc-mcp/dcc-mcp-desktop/tree/a3c805ac4a601290f7b4b139649f580af0e069ef). Repository-owned code is MIT © 2026 Long Hao. Unmodified upstream [LICENSE](LICENSE), [NOTICE](NOTICE), and [TRADEMARKS.md](TRADEMARKS.md) are included. The compiled utility CSS also carries the [Tailwind MIT notice](licenses/Tailwind-MIT.txt). The archive has no vendor logos, fonts, third-party media or bundled native binaries. React, Lucide, react-markdown and remark-gfm are normal package dependencies/peers, not relicensed source; downstream static-bundle distributors must retain the dependencies' own license notices.

| Desktop source | Preserved | Boundary or difference |
| --- | --- | --- |
| [`MainWorkbench.tsx` home/mobile routing](https://github.com/dcc-mcp/dcc-mcp-desktop/blob/a3c805ac4a601290f7b4b139649f580af0e069ef/src/windows/main/MainWorkbench.tsx#L268-L284) and [desktop home](https://github.com/dcc-mcp/dcc-mcp-desktop/blob/a3c805ac4a601290f7b4b139649f580af0e069ef/src/windows/main/MainWorkbench.tsx#L403-L405) | The component these two primary routes render is the source of this extraction. | The `MainWorkbench` route controller, shell, activity rail, feed, mobile navigation, update UI and side panes are **not** migrated. |
| [`CenterChatPane.tsx` header](https://github.com/dcc-mcp/dcc-mcp-desktop/blob/a3c805ac4a601290f7b4b139649f580af0e069ef/src/windows/main/CenterChatPane.tsx#L501-L597) | Sidebar/live instance count, central profile stage, memory gauge, channel and right-pane controls; responsive breakpoints. | Optional header. A trusted host supplies name/avatar/status/navigation; no mascot assets, live queries, memory API or drawer implementation. |
| [`CenterChatPane.tsx` source badge, skins and `TurnItem`](https://github.com/dcc-mcp/dcc-mcp-desktop/blob/a3c805ac4a601290f7b4b139649f580af0e069ef/src/windows/main/CenterChatPane.tsx#L40-L417), [transcript](https://github.com/dcc-mcp/dcc-mcp-desktop/blob/a3c805ac4a601290f7b4b139649f580af0e069ef/src/windows/main/CenterChatPane.tsx#L599-L671) | Timestamp grouping, five assistant/user geometries, quote and reference chips, source badges, error display, history button/archive summary, copy/quote/report bar and responsive widths. | Display labels for feed/images; no automatic fetching/preview. No timeline polling, session fallback, built-in starters or `HybridComposer`. Bottom-follow pauses while the reader scrolls back. |
| [`ActivityTraceDisclosure.tsx`](https://github.com/dcc-mcp/dcc-mcp-desktop/blob/a3c805ac4a601290f7b4b139649f580af0e069ef/src/components/chat/ActivityTraceDisclosure.tsx) | Original collapsible running/completed/failed activity, current-step search/command headings, live duration, quiet internal-step filtering, `minimal`, `steps_only` and `expanded` displays. | Host supplies public summaries; the file badge is plain text, no filesystem capability. |
| [`RichMarkdown.tsx`](https://github.com/dcc-mcp/dcc-mcp-desktop/blob/a3c805ac4a601290f7b4b139649f580af0e069ef/src/components/RichMarkdown.tsx), [`AgUiWidgets.tsx` document card](https://github.com/dcc-mcp/dcc-mcp-desktop/blob/a3c805ac4a601290f7b4b139649f580af0e069ef/src/components/AgUiWidgets.tsx#L18-L190) | Original table rows, callout/blockquote, task list, inline code, code token renderer with wrap/line numbers, GFM, document thumbnails driven by display metadata or supplied preview text. | Markdown links/images are inert text and raw HTML is skipped. No deep links, JS execution, AG-UI forms, raw file open, fetch, external browser, media echoes or code-clipboard integration. |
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
