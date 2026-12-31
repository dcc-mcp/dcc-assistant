# Shared conversation presentation

Edit `src/conversation` here. Desktop consumes a checked-in snapshot at
`src/vendor/conversation`. Both use React 19. The host thread retains its own
assistant-ui runtime, send and cancel gates, session scope, activity normalization,
approvals, scroll handling and composer controls. Pass already projected text and
activity to `ConversationReply`. Load `conversation.css` after the workspace CSS.
The Personal Agent surface keeps its native Markdown actions and uses the same
gallery, typography and preview interactions. Desktop mounts its native occlusion
guard through `PreviewGuard`.

## File transfers in editor panels

Use `attachmentBatch` during a drop or a paste event. Ordinary files are
available synchronously. For protected items the helper acquires file entries
in the event turn and returns one ordered batch after the files resolve. It
never enumerates directories. Set the drop zone's `owner` to the active draft
or session identity and discard delayed paste results if that identity changes.
Apply the current runtime limits before attaching the files.

Keep text edits, keyboard selection and undo in the focused control. The linked
frame delegates clipboard writes to its source origin for copy buttons. The
frame cannot read the system clipboard in the background. If the host supplies
only a file marker, show a retry action and keep machine paths out of the draft.

## Offline sync

From a Desktop checkout with a local Assistant source snapshot selected for review, run

```sh
node scripts/vendor-conversation.mjs ../dcc-assistant
node scripts/vendor-conversation.mjs ../dcc-assistant --check
node --test tests/conversation-renderer.test.mjs
```

The argument is a local directory. No branch, remote or package registry is read.
The snapshot includes the MIT license and a digest of sorted, LF-normalized filenames
and contents. Review unexpected files manually. Desktop builds and snapshot tests
do not require a sibling checkout. Both clients install `@auroraview/agent-ui`
and `@auroraview/icons` from the public npm registry. Keep exact versions and
lockfile integrity values aligned when updating these shared packages.

## One dialog across surfaces

Maintain the four React 19 frames in [DialogFrame.tsx](../src/conversation/DialogFrame.tsx)
and their tokens, alignment and container rules in [dialog.css](../src/conversation/dialog.css).
Sync both files together with the existing conversation snapshot. Each application
imports the stylesheet once after its base styles. The workbench packaging script
scopes the same rules to its own root. No component imports the frame CSS at runtime.

| Frame | Content provided by the consumer |
| --- | --- |
| DialogIdentity | Existing avatar, title, live status and optional navigation controls |
| UserBubble | User content and approved pictures |
| AssistantReplyFrame | Optional identity, unboxed reply, activity, gallery and optional actions |
| ComposerFrame | Existing input, optional toolbar and trailing actions |

Keep a single form owner. The frame's disabled flag only styles the shell. Keep
capability tests, submit and cancel handlers, menu ownership, paste, drop and IME
guards in the existing editor. AgentThread and CueMeshThread accept optional
`composerContent`, `controls`, `sendContent`, `onPaste` and `onFiles` slots.
File drops deliver one ordered batch. Clipboard items are read only during
paste, and plain text stays in the editor. Simulated transfer tests cover
the component contract only. Native drag and clipboard delivery require host testing.
The workbench accepts `composer`, `composerToolbar`, `composerActions` and
`composerDisabled`. A supplied ComposerFrame passes through unchanged.

See the [appearance and keyboard contract](embedded-hosts.md). Never load a
per-application layout or a prompt catalog to select a dialog.

## One reading column

Keep the single header and system font. The [Artwork reading guide](https://github.com/dcc-mcp/artwork/blob/29a830a3b32e3745afbcadd706adbb9e85d6ba18/studio/ui/reading/README.md)
records real Maya dock sizes, the four reference interactions and the simulated
display matrix. The parent can provide an explicit `qtDisplay` hint at mount and
send `dcc-buddy:qt-display` to the same root on display changes. A high logical
DPI with both device ratios equal to one indicates a physical-pixel Qt surface.
The shared root handles that conversion once. A scaled WebView keeps its layout.
The user's reading-size preference remains independent of both.

A message or pending reply can supply an ordered `blocks` array. The public block
kinds are `text`, `activity`, `viewed` and `images`. Use the first for a complete
Markdown segment and the second only for a public operation summary. Run and
attempt fields must agree with the owning message. A retry starts a new attempt.
Omitting `blocks` retains the legacy text and image projection. An empty array
explicitly clears the projection. Never populate it from unfiltered tool data.

An explicit `viewed` block creates one collapsible horizontal strip. Thumbnail
height stays constant as aspect ratios vary. Hover, touch, Home, End and the
arrow keys expose overflow. `images` returns work at its original aspect ratio.
An inline link such as `[Front view](#image-3)` opens the third public image in
the same projected reply. An unknown fragment stays inert, including when no
images survive validation. These references do not read from the filesystem.
The portable Markdown view preserves explicit object labels and uses the
decoded object name for unlabeled `dcc://` references. Object names are
display-only. The linked Desktop workbench owns selection.
A user attachment alone cannot create an inspection receipt or start a tool.

## Images

A trusted client may publish `images` on a user or assistant message, or alongside
the assistant's pending text. Each entry has a display `name`, `mimeType`
(`image/png`, `image/jpeg` or `image/webp`) and raw base64 `data`. Supply only
public, session-scoped previews. Limit previews to 12 entries, 4 MiB of encoded
text per entry and 8 MiB of encoded text per message. The host should resize and
validate images before publishing. The renderer checks format prefixes and limits.
Markdown cannot initiate navigation or image downloads. This contract adds no upload
or file-reading capability. The pending user's `inputImages` and the assistant's `images` are independent. An omitted pending list inherits images from the matching
message ID of the same role. An empty list clears them. Personal Workbench maps the same approved records to `userImages` and `replyImages` and reuses Gallery, PreviewGuard and the shared image limits.

Enter or Space opens a focused preview. Left and Right change pictures, 1 selects
actual size, 0 fits the image, and Escape returns to the thumbnail. Use the native
scrollbars to inspect a large original. Reduced motion disables the stream pulse.

## Personal assistant

DCC Buddy uses the host's approved `agent.avatar` raster when present. The standalone
workbench preserves its trusted React `avatar` slot. Otherwise, select `agent.profile`
(`classic`, `fold` or `chick`), then match an exact agent ID or name. The Studio IDs
`voxy.l`, `voxy.x` and `voxy.c` map to 小L, 小X and 小C. If no identity matches, every surface defaults to 小L. An explicit role stays independent from both the selected skin and the suggested specialty.
These are presentation choices. They never change an agent ID, protocol role or session.
Restored stock captions use DCC Buddy. Custom names and message text stay intact.

The host publishes one immutable snapshot for the current instance, agent and session.
Clear pending activity at termination and clear `outcome` on a new run or session.
The [host model](../src/brand/portrait.ts) uses the following signals.

| Current signal | Expression |
| --- | --- |
| Host error or failed interaction / approval required | Failed / waiting, with the existing notice retained |
| `pending.phase` is `waiting` | Waiting, even if an earlier call is still listed |
| Running `tool` in `pending.publicDetails` with `protocol: 'mcp'` or `'cua'` | The selected character's work pet |
| Other running search / tool or command | Searching / executing in the portrait |
| Pending without an active tool | The explicit human phase, otherwise thinking until a public answer appears, then speaking |
| No pending run | Idle, or the host-confirmed `outcome` of `success` or `failed` |

### Current activity and retries

Only the trusted host's current `pending.publicDetails` can select a working pet.
Publish a `kind: 'tool'` record with a nonempty public `name`, `status: 'running'`
and an explicit `protocol: 'mcp'` or `'cua'`. A structured `category: 'cua'` also
selects CUA. The compatible `tool_transport: 'mcp'` form requires a valid `callId`
or `tool_id`. Explicit native transport, commands, files and searches retain the
human portrait. Use `category: 'search'` for a search. Names such as
`mcp__studio__inspect`, `dcc-cua.ui-control` and `web_search` alone now show
ordinary execution. Coding mode keeps their public labels. Titles, prompts,
command strings, history, Markdown and progress descriptions cannot select a pet.

Publish up to 32 records in order. Supply the current session ID, run key and a
nonnegative safe integer `attempt` when available. The renderer checks
`sessionId` / `session_id`, `runKey` / `run_id` and `attempt` before merging
events. A mismatched completion cannot retire a current call. Send a distinct
`callId` for each parallel call and keep it across updates. The last matching
event wins per kind and ID. Older records without IDs use the exact public name
or command within that kind. Summary and diff records remain separate. The
thread receives only allowlisted public fields. Persisted summaries and settled
details can fill an omitted list. They never authorize live activity.

Omit `pending.images` to inherit the exact assistant message's approved images.
An explicit empty array clears the gallery and its effect on the portrait.
An approval or error notice owns its alert. Waiting, failure and final outcomes
stop the activity dots. A single tool ending does not settle a whole run.
Clear `outcome` before starting a new run and retire `pending` when history is ready.

Cancellation rechecks the session, run key and attempt both at click time and
after any pending native read. Two omitted attempts remain compatible. A missing
attempt never matches zero. The legacy transport still sends only `type`,
`sessionId` and `runKey`. Use a unique run key per retry if the SDK cannot
atomically verify an attempt. A future negotiated transport can include the
expected attempt and reject a changed generation at the execution boundary.

## Active portrait motion

Vendor [Persona.tsx](../src/conversation/Persona.tsx), [persona-motion.ts](../src/conversation/persona-motion.ts)
and [persona.css](../src/conversation/persona.css) together. Persona imports the stylesheet.
Keep the host's accessible label, visible status, result and controls. Bind a stable key
to the current instance, agent, session and profile. Leave the key unchanged while text streams.

```tsx
<Persona key={JSON.stringify([instanceId, agentId, sessionId, profile])}
  state={state} size={40} portrait={portrait} workPet={workPet}
  motion={isActiveHeader ? pose => localAtlases[profile]?.[pose] : undefined} />
```

`motion?: (state: PersonaState) => string | undefined` resolves a trusted local WebP URL.
Use a pinned host asset map. Keep message content and tool parameters out of the resolver.
Only the current session header opts in. The sidebar, empty illustration, history and
custom avatars stay static. Without a URL or a usable decoder the state portrait or work
pet stays visible. Blink is part of the atlas. The legacy static resolver still accepts
`blink` for compatibility.

Each of `classic`, `fold` and `chick` has one transparent still WebP atlas for each
of `idle thinking searching executing waiting success failed speaking mcp cua`.
Each 1536 × 1280 sheet contains 12 columns and 10 rows of 128 px cells in row-major
order. The canvas displays cells 0–119 at a nominal 60 Hz. The two-second cycle repeats
except for success and failed, which hold cell 119. Animation timestamps skip missed
cells. Each uninterrupted run uses the original animation timestamp as its time
origin. Sampling selects the nearest cell inside each two-second cycle, holding
cell 119 until the boundary. Repeated cells on faster displays skip drawing.
React never updates per frame. A two-entry cache shares local image decodes.
Only a visible, intersecting header requests its current sheet. React 19 ref cleanup
clears a retired canvas synchronously, including when a tool ends during decode.

The optional `motionPreference` on Persona, Assistant and PersonalWorkbenchHeader
defaults to `'system'` and responds to changes in the OS reduced-motion setting.
Use `'off'` for a still without resolving or loading an atlas. Pass `'on'` only
after the user explicitly enables animation in the app. It overrides only the
system reduced-motion setting. Keep status text and accessible labels independent
of the canvas in all three modes.

Hidden documents and offscreen headers suspend the clock. An unplugged battery
at or below 20% selects the still. Power detection depends on the
host exposing the Battery Status API. Unsupported or denied battery access leaves
the other gates in place. Views lacking canvas or intersection observation fall
back to the still. In system mode the media query must also be supported.

### Offline motion sync

Run from the Assistant checkout with reviewed Studio sources available locally.
The initial sync needs FFmpeg on PATH. It checks the Studio manifest, layout,
byte lengths and SHA-256, then decodes all 120 cells per sheet before writing.
Each cell must be distinct, have visible content and have transparent outer edges.
The read-only check repeats the metadata and digest checks without decoding.

```sh
node scripts/vendor-motion.mjs ../artwork
node scripts/vendor-motion.mjs ../artwork --check
npm test
npm --prefix personal-workbench test
npm run build
npm run archive
```

The tool copies unchanged files from `studio/portraits/motion/<profile>/<state>.webp`.
It extracts a lossless 128 px PNG beside each WebP without resizing or recoloring.
The poster for success and failed uses cell 119 so a still conveys the same outcome
as completed playback. The eight looping states use cell zero. The selected header
uses this poster while loading, with motion disabled or when decoding fails. Other slots retain
their original static art. Desktop can use the matching PNG for the current
`portrait` or `workPet` without changing the player. The tool records the source
path, Studio version, WebP and PNG SHA-256 values in
`src/brand/motion/manifest.json`. Tests and packaging require the complete
reviewed distribution. Missing URLs or unavailable files at runtime still fall back
to the selected static image. Static image loading and atlas decoding are independent.
The first successful canvas paint hides the still via CSS, even if it loads later.
Vite emits external files with relative URLs for the embedded and web entries.
The [standalone workbench](../personal-workbench/README.md) ships the same pinned
files in `dist/motion` and resolves the current atlas and poster relative to its ESM module.
Consumers may override this resolver. Desktop supplies its own pinned
local assets and only needs the three shared renderer files above for playback.
Review transparency, identity, timing and transitions at 40 and 44 logical pixels
in each target host before sign-off. Fixture tests do not measure delivered FPS.

## Artwork and packaging

Studio 0.2.0-rc.1 supplies the companion marks, lockups, tile and unchanged
`studio/pets/{classic,fold,chick}/work.svg` drawings. The 27 transparent 256 px
WebPs are project-supplied, first-party generated portrait derivatives. The supplied
reference is `studio/art/sources/faces.png` with SHA-256
`0379192d2e8979095d3f1fe43d528784266f00d6a45df8c826e17098eeead5d2`.
See the [portrait digests](../src/brand/personas.sha256) and the [brand digests](../src/brand/dcc-buddy.sha256). No recoloring or
external asset fetch is performed.

The web archive keeps the images next to the bundled modules and uses one stylesheet.
The standalone package embeds the same image bytes and scopes its CSS. Its host must
allow `img-src data:`. Render tests check the 40 px header, 56 px sidebar, 72 px empty
state and 44 px workbench slot. Live host layout, device scaling and motion still need
visual review. The npm names, archive path, host API and legacy storage key remain
compatible.

### Activity indicator

The transcript, the desktop workbench and embedded panels use the same three
decorative dots. The surrounding label carries the meaning. The 1.2 s wave
uses continuous compositor transforms and opacity. At 60 Hz, dots are nine
frames apart. The indicator uses no JavaScript timer.
Use the compact size for an activity headline, regular beside body text and
typing in the compact chat bubble. Use the host's semantic text or action
colour. Forced colours and reduced motion keep three static dots. During
approval, interruption, failure and settlement, remove the busy indicator.
