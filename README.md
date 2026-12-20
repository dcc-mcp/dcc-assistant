# DCC Buddy

> **Shared Chat UI (`@dcc-mcp/dcc-assistant`)** — disambiguated from [DCC Buddy Desktop (`dcc-mcp-desktop`)](https://github.com/dcc-mcp/dcc-mcp-desktop) and [Companion Daemon (`agent-buddy`)](https://github.com/dcc-mcp/agent-buddy).

[Website](https://dcc-mcp.github.io/) · [llms.txt](https://dcc-mcp.github.io/llms.txt) · [DCC Buddy Desktop (`dcc-mcp-desktop`)](https://github.com/dcc-mcp/dcc-mcp-desktop) · [Companion Daemon (`agent-buddy`)](https://github.com/dcc-mcp/agent-buddy) · [Host SDK (`dcc-assistant-host`)](https://github.com/dcc-mcp/dcc-assistant-host)

**DCC Assistant** provides the shared DCC Buddy conversation surface for Desktop and embedded DCC panels (`dcc-assistant-web-<version>.zip`). This is a staged extraction of the **production CueMesh chat UI**, not a launcher, model, runtime, or replacement for all Desktop screens. See [migration scope and provenance](MIGRATION.md).

The static entry deliberately starts **disconnected**. No agent, session, assistant response, endpoint, or active DCC instance is invented. A normal browser can display the workspace and narrow-panel navigation; sending requires an explicitly bound host client.

## Conversation display

**简洁 / Simple** is the default. It shows the user’s own messages, the visible answer as it arrives, and a small indicator only while a run is pending. **编码 / Coding** adds provider-published summaries, tool names, commands/exit codes and diffs. It does not reveal private reasoning, raw arguments, tool output or authorization state. Change the display with **对话模式** in the toolbar; drafts, history, connection, stop and approvals belong to the same session in both modes.

For the conversation mode (`simple` or `coding`), DCC Buddy restores `dcc-buddy:conversation-mode:v1` first, migrates a valid `dcc-assistant:conversation-mode:v1` on mount, and keeps the original key readable by older hosts. Storage-denied hosts can still switch modes in memory. See the [control inventory, host contract and test boundaries](docs/conversation-display.md).

Embedded panels and clients with a [scoped composer](docs/embedded-hosts.md#scoped-composer) also offer a per-surface reading scale. Only the choice of scale and mode can be saved. The page keeps drafts, selected files and handoff choices in memory.

## Personal assistant

DCC Buddy shows 小L, 小X or 小C in the header, sidebar and empty conversation. A host-approved avatar takes priority. The [expression and asset contract](docs/shared-conversation.md#personal-assistant) describes identity selection, live tool activity, accessibility and offline packaging.
The active session header loads [local motion atlases](docs/shared-conversation.md#active-portrait-motion) on demand. Static fallbacks preserve the final expression for success and failure.

## Embedded editors

Set the scoped snapshot's optional `host` to adapt DCC Buddy to the actual editor. Native appearance and input preferences take precedence. The native SDK uses `mountHostAssistant` and its existing four-intent transport. See the [offline integration audit](docs/host-integration-audit.md), [the embedded host contract](docs/embedded-hosts.md) and [the 62-product reference register](docs/host-sources.md).

## Build and verify

Use Node 24.11.1 and npm. From a fresh checkout:

```sh
npm ci --ignore-scripts
npx --no-install playwright install chromium     # test browser only; Linux CI adds --with-deps
npm run validate
```

Alternatively, with the browser installed: `vx just validate`. For an installed Playwright-supported branded browser, set `ASSISTANT_TEST_BROWSER=msedge` or `chrome` when running the smoke. `npm test` runs unit/render tests without a browser. `npm run dev` starts a loopback-only Vite preview for local UI development; the production CSP intentionally disallows Vite HMR connections. No dependency installation hooks are required.

`npm run build` emits `dist/`; `npm run archive` writes **`artifacts/dcc-assistant-web-<version>.zip`** with `index.html` at the root, bundled JS/CSS and legal notices, plus a separate `.zip.sha256`. `npm run smoke` checks the digest and serves the actual ZIP contents under a nested prefix on a temporary test server. Browser tests cover the disconnected page and a separately served, test-only typed client (history, creation, send/update/cancel). No live DCC or agent runtime is involved. The CI artifact is a review build, **not a signed release**. Version alone does not establish trust: obtain the exact digest from a trusted distribution channel and verify before enabling a build. No release is created automatically.

## Host integration

1. Serve or map the verified ZIP **as a directory tree** under a host-controlled, module-capable local origin. Preserve the paths and JavaScript/CSS MIME types; raw `file://` is unsupported. Open the root `index.html` for the disconnected view. Do not enable a privileged generic JS bridge in this view. No session, network, or file privileges are necessary to render it.
2. For a native binding, import `mountHostAssistant` from `./host.js` in the verified document. Pass the root element, fixed instance ID, scoped transport and explicit `{surface}`. This binding takes ownership of the root even if the static shell loaded first. A separate trusted entry can instead load the packaged stylesheet and call `mountAssistant(container, client)` with an [AssistantClient](src/client.ts). Both functions return an unmount callback. See [the native entry and composer contract](docs/embedded-hosts.md).
3. Supply immutable snapshots through `getSnapshot()` and `subscribe()`. `instanceId` identifies a single active instance; snapshots and operations must match. The host must scope and authorize every read and mutation (including agent/session/run ownership), return only visible main sessions and revalidate at dispatch. `send` resolves once accepted, not when the model finishes; publish `pending` changes and final history through the subscription. Replace snapshots atomically and explicitly disconnect on loss of scope. On instance replacement, call `unmount()`, destroy old subscriptions, and mount a new client. Incomplete, revoked, read-only or stale context must never enable sending.

There is **no implemented live broker** here: [Desktop adoption](https://github.com/dcc-mcp/dcc-mcp-desktop/issues/32) owns the native integration. A host must never pass keys, filesystem handles, raw command clients or unfiltered RPC to a web page. Assistant Markdown renders links/images as inert descriptions; no raw HTML or active embeds. See [LICENSE](LICENSE), [NOTICE](NOTICE) and [TRADEMARKS.md](TRADEMARKS.md).

## Maintainer release procedure (not run by CI)

After review, integration acceptance and merge, run the workflow on the **exact** protected `main` commit selected for release. Obtain the successful `Verify shared assistant` **push** run ID through the trusted repository UI; do not use a fork or `pull_request` artifact. Example POSIX shell commands (GitHub CLI, `jq`, `sha256sum` and Node required):

```sh
set -eu
repo=dcc-mcp/dcc-assistant
: "${RUN_ID:?Set the reviewed successful main push workflow run ID}"
gh api "repos/$repo/actions/runs/$RUN_ID" > run.json
jq -e '.conclusion=="success" and .event=="push" and .head_branch=="main" and .path==".github/workflows/verify.yml" and .head_repository.full_name=="dcc-mcp/dcc-assistant"' run.json >/dev/null
commit=$(jq -er '.head_sha' run.json)
git fetch origin main --tags
git merge-base --is-ancestor "$commit" origin/main
version=$(git show "$commit:package.json" | node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0,"utf8")).version)')
tag="v$version"
name="dcc-assistant-web-$version.zip"
# A maintainer creates and pushes this exact protected version tag via approved policy.
# Refuse a missing or mismatched tag; do not let gh create one from the default branch.
test "$(git rev-parse "$tag^{commit}")" = "$commit"
mkdir release-input && cd release-input
gh run download "$RUN_ID" -R "$repo" -n "dcc-assistant-web-$commit"
test "$(wc -l < "$name.sha256")" -eq 1
test "$(cut -c67- "$name.sha256")" = "$name"
sha256sum -c "$name.sha256"
gh release create "$tag" "$name" "$name.sha256" -R "$repo" --verify-tag --draft \
  --title "DCC Buddy $version" --notes "Validated UI artifact from $commit, workflow run $RUN_ID."
```

Run these commands from a trusted checkout in a clean workspace (the example creates `run.json` and `release-input/`; never commit them). Validate the draft digest and host compatibility before publishing the draft. If a tag or published release already exists unexpectedly, stop and investigate rather than overwriting assets. Consumers pin this asset and digest; **Desktop does not rebuild the UI**.
