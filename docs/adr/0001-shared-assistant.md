# ADR 0001 — One assistant web build, multiple DCC hosts

**Decision:** this repository owns the shared assistant frontend **source**, frontend tests and versioned static web assets. It is not a release mirror. The source starts in [Desktop](https://github.com/dcc-mcp/dcc-mcp-desktop); its existing surface remains the working default until the migration gates pass.

| Owner | Responsibility |
| --- | --- |
| DCC Assistant | The shared conversation UX and portable `dcc-assistant-web-<version>.zip`, with `index.html` at its root, relative assets, version and SHA-256. No credentials, native commands or new tool execution engine. |
| DCC MCP Desktop | Supplies the Personal Agent runtime integration and client-facing session contract. Selects a compatible UI version, hosts it, and retains native/account settings and desktop-only UI. CueMesh remains the owner of agent execution, authorization and sessions; see [Desktop ADR 0006](https://github.com/dcc-mcp/dcc-mcp-desktop/blob/main/docs/adr/0006-personal-agent-workspace.md). |
| [Maya Assistant](https://github.com/dcc-mcp/maya-assistant) | Registers the Maya menu, identifies the originating local MCP instance, asks Desktop for a scoped session and mounts or focuses the UI through the Maya AuroraView adapter. |
| AuroraView Maya / Core | Native view ownership, supported local asset origins, UI-thread and disposal semantics. No assistant-specific agent or auth implementation. |
| DCC MCP adapters / Gateway | Resolve and authorize the exact target and execute tools. Headless automation remains usable without Desktop or the assistant plugin. |

## Lifecycle and boundaries

An embedded assistant requires a ready Desktop runtime, not necessarily a visible desktop window. Installing Desktop, loading a static page or seeing a Maya process is not proof that a session is live. A host supplies a verified instance identity; Desktop verifies it against the active registration and grant. The web build must not select a target by window focus or trust a `source=maya` query string as authorization. If Maya A disconnects, a session bound to A must not silently switch to Maya B.

Hosts pin validated versioned artifacts rather than following `latest` at launch. A staged asset is not a released asset, and an opened panel is not a successful agent turn. No production cutover is implied by this decision.

## Acceptance and owners

1. **Portable build and Desktop parity:** [migration tracker](https://github.com/dcc-mcp/dcc-assistant/issues/1). Produce and verify one archive; preserve or explicitly account for each feature in the existing assistant route. Retain safe rollback.
2. **Authenticated embedded sessions:** [Desktop #32](https://github.com/dcc-mcp/dcc-mcp-desktop/issues/32). Confirm a read-only task for A still reads A after focusing B, handles disconnection, and preserves approvals.
3. **Maya host acceptance:** [Maya Assistant #1](https://github.com/dcc-mcp/maya-assistant/issues/1) and [AuroraView Maya #3](https://github.com/try-auroraview/auroraview-maya/issues/3). Verify real Maya mount/focus/unload/reopen on named versions. Mocked or standalone tests do not substitute for GUI evidence.
