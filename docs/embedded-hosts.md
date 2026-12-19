# DCC Buddy in an embedded editor

The host provides the application identity through the same immutable, instance-scoped `AssistantClient` snapshot as the conversation. Only the embedding host selects the appearance. A message source, model text, tool target or routing directive cannot change a panel. Leave `host` out for the standalone web or Desktop surface. An unknown ID leaves the default theme and controls intact.

## Native entry

The native SDK and the legacy Unreal entry import `mountHostAssistant` from the packaged `host.js`. Use it only in the verified document after the native registration handshake.

```ts
const unmount = mountHostAssistant(container, instanceId, {
  read: readApprovedSnapshot,
  dispatch: dispatchScopedIntent,
  postRunInput: optionalScopedRunInput,
  returnHostFocus: optionalNativeFocusCallback,
  chooseWorkspace: optionalChooseWorkspace,
  clearWorkspace: optionalClearWorkspace,
}, {surface: 'maya', appearance: initialAppearance});
```

This adapter keeps credentials and service discovery entirely outside web code. It serializes reads and mutations, refreshes after dispatch and retires stale subscriptions on replacement. The native transport handles only `openSession`, `createSession`, `send` and `cancel` intents. A separate optional capability handles focus. Do not tunnel it through the command channel. The native `surface` never changes during a mount. A subsequent snapshot with another host or instance disconnects the client. Call `unmount()` on page disposal.

Two further narrow native capabilities are available on version 0.1.4. `chooseWorkspace(sessionId)` requests an OS directory picker on the trusted native side and `clearWorkspace(sessionId, workspaceId)` removes an existing selection. Neither takes a path, permission, token or raw command. The web adapter prefixes both with `instanceId`, reuses the same serialized write boundary and re-reads the full snapshot after completion. A cancelled picker leaves the prior selection untouched. The client exposes the same methods as `AssistantClient.chooseWorkspace(instanceId, sessionId)` and `clearWorkspace(instanceId, sessionId, workspaceId)`.

See the [offline integration audit](host-integration-audit.md) for the observed SDK and Desktop boundaries. The browser package targets a WebView. Use the Vite SSR tests for offline rendering.

## Supplement a running turn

The embedded composer offers 补充 alongside Stop only when the host explicitly grants
`canSubmitInput: true` on the current snapshot and implements `postRunInput(request)`.
The legacy four-intent bridge alone keeps drafts editable and shows an unavailable hint.
Ordinary send, cancellation and approval remain separate. Text is the only supported input.

The host must bind the instance, agent, session, run and attempt again before forwarding.
Use the authoritative CueMesh run ID for `pending.key`. Verify the fixed method and path
against that ID in native code. Never accept an arbitrary URL or forward the entire envelope.
For example, after authorizing the operation, the host sends just `request.body` to
`POST /api/v1/runs/{id}/inputs` as JSON with `content` and `idempotency_key`.
Return the parsed CueMesh receipt with `run_id`, `outcome` and `reason`. Reject HTTP
failures with numeric `status`. A 404, 405 or 501 disables supplements for this attempt.
Direct clients implement `submitRunInput(instanceId, sessionId, {key, attempt}, body)`.

`queued` means pending delivery, including next-turn fallback. `steered` means runtime
acceptance. `refused` and unconfirmed writes retain the draft. Only an explicit retry
reuses the key for unchanged text on the same attempt. Nothing is replayed on a poll.
Native SDK adoption requires a verified web bundle and the dedicated host operation.

## Snapshot

```ts
const host: HostAppearance = {
  id: 'maya',
  theme: 'dark',
  colors: {panel: '#373737', text: '#E6E6E6'},
  font: 'Segoe UI',
  fontSize: 13,
  fields: [
    {label: 'RX', value: '18°'},
    {label: 'RY', value: '0°'},
    {label: 'RZ', value: '−6°'},
  ],
};
```

The values above are illustrative. Publish a replacement snapshot on native theme, selection or text-scale change. Supply only approved labels and display values. Omit paths, handles, raw document data and unreviewed scene metadata. The UI projects up to four nonempty labels of at most 24 characters and values of at most 80. The fields are read-only and disappear if no session is active in the client route.

`hostTheme(id)` returns `{id, style, density, surface, input}`. It matches complete IDs, product names and declared aliases, ignoring case and separators. A version suffix or executable extension is accepted. Examples include `Maya 2026`, `3ds Max`, `UE5`, `PS`, `DaVinci Resolve` and `substance-painter`. The Roblox IDs share one Studio profile. Epic Games Launcher and Unreal Engine use separate profiles. Do not send a process path or infer the embedding product from a conversation.

## Scoped composer

Publish [`composer`](../src/composer.ts) on the current instance, agent and session snapshot to enable the shared controls. Leave it out for a text-only binding. A pending run keeps its Stop action. The host checks all permissions again at dispatch.

- `skills` supplies the choices for **$**. A turn accepts one Skill. A matching scene Skill can offer an explicit starter on an empty conversation. Selecting a Skill grants no permissions.
- A Skill may declare `inspection: 'structure' | 'modelViews'`. Only when that exact Skill is selected does the composer offer bounded `nodeName` (512 characters, empty means the host's current selection) and, for `structure`, `attribute` (512 characters, empty means hierarchy, outline and attribute definitions only). `modelViews` tells the user that sending will collect multi-angle previews of the selected mesh and the current view when available. Both fields become structured `context.inspection`; blank fields omit the whole object. Wildcards, scripts, control characters, fuzzy paths and cross-instance handoffs are rejected. The host may further restrict names. An image attachment cannot accompany `modelViews`.
- **@** and the **+** menu use the same choices. Up to eight other visible sessions of this agent can be referenced. Names and session IDs are for disambiguation. Each picker group uses a separate ID namespace.
- `attachmentBytes` and `imageBytes` are per-file limits. Zero disables that type. File selection, drop and clipboard file paste share a queue of eight attachments, including at most one PNG, JPEG or WebP. Ordinary text paste stays in the editor. The page sends the first 3,000 Unicode code points of each valid UTF-8 text file or raw base64 image bytes. Preview URLs are local and revoked on removal. Keep `img-src 'self' data: blob:` in host documents for published previews and local thumbnails.
- **Aa** changes reading size from 90% to 150% without changing the native DPI conversion. The preference uses `dcc-buddy:reading-scale:v1:<surface>` and can restore the older `dcc-assistant:reading-scale:v1:<surface>` value.

Plain sends keep the original `{type:'send', sessionId, text}` shape. Contextual sends add an optional fourth argument to `AssistantClient.send`, mapped to `send.context` by the native transport. The context contains only `referenceSessionIds`, `skillIds`, `attachments`, optional `inspection`, the coding-mode `workspaceId` and at most one of the [handoff handles](../src/handoff.ts) below. The composer limits a regular message to 16 KiB of UTF-8.

Version 0.1.4 adds an optional Code-mode workspace. Only a top-level snapshot field shaped as `workspace: {supported:true, selected?:{id,label}}` enables the controls. `id` is a lowercase UUID and `label` is a 1–96 character directory short name with no absolute path, slash, backslash or control character. The default is no workspace. When a workspace is selected, a normal coding-mode turn may add `workspaceId` to `send.context` alongside the existing empty-array defaults. Simple mode and explicit @ instance handoffs never add it. The host resolves the opaque id from its own trusted selection; the page never reads, guesses or persists a path.

| Host advertisement | User action | Wire field and constraints |
| --- | --- | --- |
| `targets` (up to seven peers) | Choose a specific instance and submit the note | `handoffTargetId` is the broker's target handle. The note is limited to 2,048 UTF-8 bytes. No history, Skill, file or image can accompany it. |
| `handoffs` (up to sixteen received records) | Select a read-only summary and ask the local agent | `handoffId` is the received record handle. A local Skill and text files are allowed. Session references and images are excluded. |
| `lastHandoff` | Review the broker's latest receipt | Display only. The previous receipt cannot acknowledge a new submission. |

Both directions require the full registered instance UUID. The UI checks the peer UUID, DCC type and PID, and verifies the incoming target and record digest. It discards legacy note text. The broker resolves the opaque handle and enforces expiry and ownership. An incoming record never starts a run by itself. A changed or withdrawn selection blocks submission until the user clears or replaces it. No selection changes the mounted host.

## Incremental replies

Starting with web 0.1.3, a host can provide a read-only
`readProgress(sessionId, runKey)` beside `read()` and `dispatch(intent)`.
The native side owns its cursor, grant and worker. It reads the selected
session's approved `prompt.delta` events in sequence and only returns the
current run's cumulative public reply. It can omit `text` when nothing
changed. Never put a bearer, tool arguments, raw events or a model's private
reasoning into the web document.

```ts
type HostProgress = {
  instanceId: string
  sessionId: string
  runKey: string
  attempt?: number
  text?: string
  refresh?: boolean
}
```

The client renders the first available text and preserves the previous
messages while later fragments arrive. It never replays a completed answer
one character at a time. A terminal frame sets `refresh` to reconcile the
reply with persisted history. A missing, foreign or invalid frame falls back
to the full snapshot. Runs carrying an explicit retry generation use full
snapshots until the transport can match that generation as well.

In 0.1.4 a host may set `progressAttempts: true` on `HostTransport`. Only then does the adapter pass the third optional `attempt` argument to `readProgress(sessionId, runKey, attempt)`, and only frames whose `attempt` matches the current pending generation are accepted. Older transports keep the exact two-argument call and the full-snapshot fallback.

Ordered `pending.blocks` also use full snapshots, including an explicit empty
array that withdraws earlier content. Text-only progress has no block positions
or deletion markers. Publish the complete ordered sequence on each update and
carry it into the settled message. Omit `blocks` for the cumulative text path.
An explicit assistant message ID keeps a persisted copy from appearing twice.

Only one read can be outstanding. During active output, the client requests
the next frame after 32 ms and backs off to 128 ms across empty reads. It
also refreshes the full view about every 1.2 seconds. Idle, hidden and
disconnected panels use slower checks. These are scheduling targets. Model
startup, tool latency and the host event loop affect wall-clock delivery.
Unsubscribe when the surface is hidden permanently and call the returned
unmount function when the native document closes.

## Desktop integration

The [shared frames](shared-conversation.md#one-dialog-across-surfaces) define
the same dialog for every host. The Web entry imports the scoped
[palette](../src/host-palette.css) and the shared dialog stylesheet.
The original Studio `conversation/host.css` remains a pinned design reference.
Its application-specific layout rules must stay out of production entries.
The portable workbench ships the same frame styles within its own scope.

Resolve only a trusted surface with `hostPolicy`. Use `hostTheme` for color
tokens and `nativeHostStyle` for approved overrides. Preserve the user's
selected identity. Never use a profile's dock, input type, width, density or
specialty to choose a different layout or assistant. Optional session fields
are read-only and use the same collapsed context disclosure everywhere.

Keep the IME and popover guards on the existing input. Resolve the sending
chord through `hostSubmitMode` and `hostComposerKey`. Expose the focus action
only when `returnHostFocus` is available and the binding is still current.
Actions, including Stop, stay under the existing authorization checks.

## Interaction

- `hostPolicy(id)` supplies a preferred dock and width in logical pixels, a compact-layout threshold, a focus destination, protected key examples and a default send mode. Use the host's own DPI scaling once. The product never moves a native panel. The dialog keeps one column and 44 px action targets, independent of dock and host ID.
- The composer uses `enter` or `ctrlEnter` according to the host policy, and accepts a `host.submitMode` override only when the selected chord is free. Resolve the final value with `hostSubmitMode(policy, host.submitMode)` for both the keyboard and hint. In multiline mode use Ctrl or Command plus Enter to send. Shift plus Enter always inserts a newline. ComfyUI keeps its queue shortcut. No document-level shortcut listener is registered by the adapter.
- `hostComposerKey(event, mode, hostId)` handles only an already focused composer. First let the IME, open menus and existing controls process the event. Ignore handled events, composition and key code 229. A `send` result goes through the original form and authorization guards. Repeats never send. Escape never becomes a run cancellation in an embedded composer.
- The host can expose `returnHostFocus(instanceId, destination)` to enable the return button and Escape handoff. Revalidate the owner and supported destination in native code. The UI checks the latest instance, agent, session and host before dispatch. Without that callback there is no handoff button or fake success. Keep the Stop button available while a run is pending.
- The controlled Personal Workbench uses its explicit `currentSurface` prop first, otherwise `host.id`. An appearance for a different host is ignored. It never parses transcript sources for theming. Its composer remains host-owned. Apply the same pure key helper there when the native editor allows it.

## Provenance and verification

The integration reference is commit `73429b9cdfff7d90fe6f62c9f792bf4c0c8d7d01`, archive `dcc-assistant-web-0.1.1.zip`, SHA-256 `1bf9693a9fd971499b52313561ef4fd1358c7122b7d63d7e6197fe7e024b7a2f`. Keep that artifact and pin separate. Version `0.1.2` builds the new candidate with the current Studio assets and targets Chromium 90. Before adoption, check the new archive and per-file digests and the [native package limits](host-integration-audit.md). Offline verification uses the locked install, TypeScript, Node tests, the production build and archive checks. Native input, clipboard and rendering still need host acceptance.

See [the source and design register](host-sources.md) for the 62 profiles, native API references, precise scope of sampled colors and fallback decisions. The adapter catalog has 50 IDs for 49 products. The additional 13 come from the Desktop application inventory. Catalog coverage does not establish installation, a live connection, or verified behavior on a particular version.

Regenerate only in Artwork. From this checkout, run `node scripts/vendor-hosts.mjs <local-artwork>`, then repeat with `--check`. This copies the two generated files and source register. Normal builds never read a sibling checkout. Desktop uses its regular local conversation sync. The Artwork command `node tools/hosts/verify.mjs <local-conversation-directory>` checks the exact shared bytes and runs the common contract tests against either consumer. Use Node 24.

`npm test` exercises the real scoped Assistant via SSR, the keyboard decision model, aliases, rejected inputs and stale capabilities. The production archive includes the register in `legal/DCC-Buddy-host-sources.md`. The standalone package includes `dist/host-sources.md`. The proof sheets are design examples. Native focus, real keyboard layouts, tablet gestures, DPI scaling and live appearance require separate host testing.
