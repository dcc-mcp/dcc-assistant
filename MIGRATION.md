# Extraction inventory

Source baseline: [`dcc-mcp/dcc-mcp-desktop@a3c805ac4a601290f7b4b139649f580af0e069ef`](https://github.com/dcc-mcp/dcc-mcp-desktop/tree/a3c805ac4a601290f7b4b139649f580af0e069ef). Inventory is tied to this commit, not a moving `main`. Upstream Desktop is MIT, Copyright © 2026 Long Hao. Its embedded AuroraView Agent UI source has a **separate MIT license**, Copyright © 2025 Hal Long. Both notices accompany the ZIP. No Desktop `.git` history, configuration, user state, art packs, upstream release pipelines, or signing setup was imported.

| Upstream production surface | Shared implementation | Parity / restriction |
|---|---|---|
| `src/windows/main/CueMeshView.tsx` mounts `AgentWorkspace`, `WorkspaceSidebar`, `CueMeshThread` | `src/Assistant.tsx`, `src/cuemesh/{Thread,WorkspaceSidebar}.tsx`, `src/agent-ui/workspace.tsx` | Preserves responsive panels, conversation header, searchable current-agent session history, new/open session actions and matte styling. Replaces the native composition root with a typed client. No arbitrary RPC or discovered endpoint. No agent-settings switcher or desktop route links. |
| `try-auroraview/auroraview-agent-ui/src/{thread,activity,activity-model,composer-targets,workspace,styles}` | Corresponding files under `src/agent-ui/`; `tests/upstream-activity.test.mjs` is derived from this package's `tests/activity.test.mjs` | Preserves composer, streaming/pending states, cancel/copy, tool/command/diff presentation and keyboard interactions. The optional [scoped composer](docs/embedded-hosts.md#scoped-composer) accepts advertised Skills, session references, explicit local attachments and exact-instance handoffs. Rich replies use upstream Desktop dependencies `react-markdown` / `remark-gfm` in place of the broader Streamdown UI stack; HTML, external navigation and Markdown media loads are disabled. [Shared conversation presentation](docs/shared-conversation.md) supports host-published raster previews. The host can supply a pre-authorized raster avatar or select a DCC Buddy profile. Native voice remains host-owned. |
| `src/windows/main/cuemesh/workbench.css` | `src/cuemesh/workbench.css` | Original product stylesheet and tokens. Styles for not-yet-migrated panels do not imply feature support. |
| [Desktop personal workbench at ec679669](https://github.com/dcc-mcp/dcc-mcp-desktop/tree/ec6796699ce98a121c0c20948356b16e0194ece6/src/windows/main), including `CenterChatPane`, `HybridComposer`, `AssistantMenu`, `HomeActions` and `occasion` | `src/conversation/FocusChat.tsx`, `FocusComposer.tsx`, `FocusWelcome.tsx` and related art and styles | Desktop consumes the same controlled React components through its checked conversation vendor step. The editor grants determine available controls. Runtime stores, project enumeration, approvals, model credentials, tray and updater remain in Desktop. |
| `src/windows/main/cuemesh/client.ts`, production run monitors / approvals / settings / subagents, `src/api/*` | Host-owned session bridge | No runtime discovery, durable run replay, session broker, authorization, voice, skill activation, independent upload service, DCC execution, agent provisioning, or write-side gateway APIs are introduced by this extraction. The trusted client supplies data and enforces permissions. Do not route remote content to the Tauri command layer. |
| Native tray/pet, updater, installer, browser/file panels, inventory, DCC previews, inspector, native window & signing code | Remain in Desktop | Excluded from shared application and dependency graph. No Tauri packages, native build, remote fonts, user credentials or bundled service. |

## Adoption gates

In 0.1.8 a native grant with no open session can advertise the Desktop personal
workbench. The verified launcher owns the grant and validates the local listener,
the archive digest and the exact application, PID and instance UUID. The frame
URL contains only routing information. The workbench uses its own same-origin
client for chat, projects, cross-client references, stage shortcuts and history.
It never receives a bearer token. A missing hint keeps the existing portable
client. A pending linked connection cannot create a second portable session.

The optional native channel has two user-facing operations. A real activation
can open the local folder chooser or start dictation in an available language.
Only the exact frame can receive the explicitly chosen directory or control
that recording. No caller-supplied path, audio stream, command, grant or prior
session ID is accepted. A lost binding tears down the frame. No writes are
replayed. Unsent data in a frame lost during a restart is not transferred.

Drop, file selection and paste share the same ordered attachment queue. Hosts
advertise their limits and revalidate the batch before upload. An older host
without the multiple-image contract retains its single-reference limit.

The 0.1.7 entry renders the shared focus view from the first authenticated empty grant. It creates one empty session when creation is supported, without sending a message, selecting a project or performing a scene operation. An interrupted session keeps the explicit recovery path. A project choice activates Code mode. Only the owning native client can choose a directory, change the bound model, submit a turn or dispatch a tool. The same surface can be served by Desktop or its standalone service and cached after the SDK verifies the release. Neither case requires a WebView route into Desktop management.

- Compare the packaged build with the existing Desktop chat surface and bind an explicitly scoped broker; exercise real sessions, reconnects, approvals and permissions before switching any production route.
- Test the same pinned ZIP (and its relative ES module resolution) in a real embedded DCC panel before claiming host parity. Do not copy a second frontend tree into a consumer.
- Coordinate subsequent feature extraction under [shared migration tracking](https://github.com/dcc-mcp/dcc-assistant/issues/1). A built review archive is not a published release, and a simulated host smoke is not evidence of live Desktop/Maya operation.
