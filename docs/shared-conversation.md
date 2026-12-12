# Shared conversation presentation

Edit `src/conversation` here. Desktop consumes a checked-in snapshot at
`src/vendor/conversation`. Both use React 19. The host thread retains its own
assistant-ui runtime, send and cancel gates, session scope, activity normalization,
approvals, scroll handling and composer controls. Pass already projected text and
activity to `ConversationReply`. Load `conversation.css` after the workspace CSS.
The Personal Agent surface keeps its native Markdown actions and uses the same
gallery, typography and preview interactions. Desktop mounts its native occlusion
guard through `PreviewGuard`.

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
do not require a sibling checkout. After editing the Desktop AuroraView adapter,
refresh its local file dependency using the repository's normal clean install.

## Images

A trusted client may publish `images` on a user or assistant message, or alongside
the assistant's pending text. Each entry has a display `name`, `mimeType`
(`image/png`, `image/jpeg` or `image/webp`) and raw base64 `data`. Supply only
public, session-scoped previews. Limit previews to 12 entries, 4 MiB of encoded
text per entry and 8 MiB of encoded text per message. The host should resize and
validate images before publishing. The renderer checks format prefixes and limits.
Markdown cannot initiate navigation or image downloads. This contract adds no upload
or file-reading capability. An omitted pending list inherits images from the matching
assistant message ID. An empty list clears them.

Enter or Space opens a focused preview. Left and Right change pictures, 1 selects
actual size, 0 fits the image, and Escape returns to the thumbnail. Use the native
scrollbars to inspect a large original. Reduced motion disables the stream pulse.

## Brand

The Assistant shell uses the Studio 0.2.0-rc.1 family wordmarks, Buddy marks and
Buddy favicon. The product label is DCC Buddy. npm and host API identifiers are
unchanged. The brand artwork stays separate from the vendored components.
