# DCC Assistant

The shared web conversation surface for DCC-MCP Desktop and embedded DCC panels. This is a staged extraction of the **production CueMesh chat UI**, not a launcher, model, runtime, or replacement for all Desktop screens. See [migration scope and provenance](MIGRATION.md).

The static entry deliberately starts **disconnected**. No agent, session, assistant response, endpoint, or active DCC instance is invented. A normal browser can display the workspace and narrow-panel navigation; sending requires an explicitly bound host client.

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
2. For a bound host use a separate, trusted application entry on that origin: load the stylesheet referenced by the packaged index and `import { mountAssistant } from './host.js'`. Call `const unmount = mountAssistant(container, client)` with an implementation of [AssistantClient](src/client.ts). Do **not** also mount the unbound entry in this document. Neither host discovery nor runtime services are part of this repository.
3. Supply immutable snapshots through `getSnapshot()` and `subscribe()`. `instanceId` identifies a single active instance; snapshots and operations must match. The host must scope and authorize every read and mutation (including agent/session/run ownership), return only visible main sessions and revalidate at dispatch. `send` resolves once accepted, not when the model finishes; publish `pending` changes and final history through the subscription. Replace snapshots atomically and explicitly disconnect on loss of scope. On instance replacement, call `unmount()`, destroy old subscriptions, and mount a new client. Incomplete, revoked, read-only or stale context must never enable sending.

There is **no implemented live broker** here: [Desktop adoption](https://github.com/dcc-mcp/dcc-mcp-desktop/issues/32) owns the native integration. A host must never pass keys, filesystem handles, raw command clients or unfiltered RPC to a web page. Assistant Markdown renders links/images as inert descriptions; no raw HTML or active embeds. See [LICENSE](LICENSE), [NOTICE](NOTICE) and [TRADEMARKS.md](TRADEMARKS.md).
