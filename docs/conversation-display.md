# Conversation display & control inventory

## One conversation, two presentations

The same connected client, subscription, selected session, composer instance, action validation and pending-run identity serve both modes. Switching is local presentation state, not a model selection or command. A user arriving with no valid preference sees **Simple**. The selector is a labeled native select in the workspace toolbar, outside the panes; it is available before connection and stays in the same location when compact navigation changes. Reduced-motion users get a stationary pending mark with the same readable status. No elapsed-time heuristics, synthetic percentages, or “thinking” stream are shown.

## Before → after (shared route at `2f1219c`)

| Context / intent | Before | After / owner |
|---|---|---|
| Find a session | Sidebar magnifier expanded a textbox; both controls had the identical accessible name “搜索 Agent 或会话”. With a non-empty query, the toggle could no longer collapse the field. This searches session titles/IDs, not agents. | **搜索会话** is a single persistent labeled field with a decorative icon. No extra toggle, autofocus or duplicate target. |
| Open history on a narrow panel | Workspace buttons “Agent” / “对话” represented history / conversation; history was not named for what the panel does. Wide views still constructed controls hidden by CSS. | Only compact workspaces mount the **记录 / 对话** switch. A side-by-side view has no pane switching controls. A successful open/create from compact history returns to the conversation heading. |
| New and open session | Sidebar owns New and one action per supplied row; malformed repeated session IDs could introduce duplicate open controls. | Only the sidebar owns **新对话** and one open action per authorized agent/session ID. Same-title, different sessions remain distinct. No new duplicate shortcut in the header or composer. |
| Choose display | None; activity and ordinary responses shared one visual treatment. | One **对话模式** select for both sizes, panes and connection states. Two options, not two independent switches. |
| Send, cancel and scroll | A single composer selected Send *or* Stop; jump-to-latest was a conditional scroll action. | Same composer and draft in both modes. No extra send or stop in the pending indicator. Jump-to-latest remains owned by the viewport. |
| Pending run | Text-only waiting placeholder disappeared on the first answer fragment and its timeout speculated about the provider. | One polite **正在回复** mark for the whole pending lifetime alongside real answer text. It vanishes at terminal state. Coding can separately show actual published activities; when none exist it says so. |
| Inspect operations | Model-authored activity fences and host metadata could supply cards with raw inputs/outputs and repeated expand buttons even when no details were present. | Only Coding projects approved host records. Uninformative tool/command rows have no action; a command with public details or a diff can be expanded. Copy diff and Copy reply address different objects. |
| Alert / approval | Dispatch failures appeared within the conversation only; no public host-notice projection. | The host can publish one bounded error/approval notice outside both panes. Both modes retain the local operation error. Approval decisions stay in the host; there is no fake approval or grant button. |
| Repeated message vs duplicate control | A pending prompt was appended even when the host had already persisted the same message. | Optional `pending.userMessageId` / `assistantMessageId` reconcile authoritative IDs. Different messages with identical text are not coalesced. Each message exposes a named reply group and owns its own Copy action, not a duplicate global action. |

This inventory is about the mounted **shared** CueMesh surface, not unrelated Desktop rail, dock settings or native windows. Host-specific actions remain their owner's responsibility.

## Data boundary

`Message.content` and `pending.text` are **public answer text**, including streaming deltas already assembled by the trusted host; user prose is never filtered. Do not pass a provider's thinking stream, event log or opaque JSON into these fields. Legacy reserved `auroraview-*`, `cuemesh-*`, `dcc-plan`, `analysis`/`reasoning` fences are dropped rather than treated as evidence of real operations. Ordinary Markdown code and literal thought-tag examples inside code are preserved; this compatibility guard does not classify arbitrary prose as private or public.

To display details, the host may add `publicDetails` to a *particular message or pending turn*, using the [exported field contract](../src/presentation.ts). The host must authorize and redact **before** supplying this list. The UI bounds the list to 32 entries, ignores unknown kinds, and copies only these scalar fields:

- `summary`: published `text`. No fallback to `reasoning`, `analysis`, `thoughts`, generic `message`, or full model output.
- `tool` supplies the public `name` and `status`. The [current activity policy](shared-conversation.md#current-activity-and-retries) scopes and merges events before presenting cards or choosing a portrait. Protocol, call IDs and routing fields are dropped before the thread store. A name alone selects ordinary execution.
- `command`: published command line, `status`, optional integer `exitCode`. Never expose input/output objects, working directories, credentials or command logs.
- `diff`: a user-visible `path`, `patch`, and `status`. Do not send unreviewed private paths or secret-bearing patches.

Operation statuses are `pending`, `running`, `completed`, `failed` or `cancelled`. Host `notice: {kind: 'approval'|'error', text}` is display-only and requires a valid session; do not send notices for other sessions. No mode unlocks an operation, contacts a service, or writes a message. Local storage contains only an enum, per origin, with in-memory fallback; it is neither an authorization mechanism nor cross-origin synchronization.

## Verification boundary

`npm test` covers projections, privacy sentinels, typed ID reconciliation, safe HTML rendering and scoped commands. `npm run validate` builds the production ZIP and drives its unfolded UI in an isolated Chromium browser; the test client and controls are served separately and are not in that ZIP. CDP accessibility/DOM inventories, viewport geometry, interactions, explicit gaps and mode comparison screenshots are test evidence under `artifacts/cdp-smoke/`, not production assets. These are synthetic display tests, not proof of real provider filtering, authentication, Maya mounting, approvals or tool execution; audit those independently in each owning host.
