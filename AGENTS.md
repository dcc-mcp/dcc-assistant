# AGENTS.md

- This repository owns the portable assistant UI and static asset build, not a runtime, MCP server, desktop app, or Maya plugin. Keep shared code DCC-neutral.
- Preserve the production CueMesh workspace layout, compact sizing, matte tokens and upstream copyright notices. See [MIGRATION.md](MIGRATION.md) before adding any Desktop route or vendor dependency.
- Keep integration behind `AssistantClient`. No generic command proxy, credentials in JS or URLs, host globals, guessed endpoints or synthetic sessions. A missing client stays visibly disconnected. Native and backend authorization belongs to the host.
- Use English code, identifiers, comments and conventional commits (`feat: ...`). Retain product-language UI copy. Do not check in builds, caches, dumps, live prompts, sessions, media, or tokens.
- Tool versions live in `vx.toml`; use `vx just validate` after installing the approved Playwright Chromium browser, or the npm equivalents in [README.md](README.md). Use the public registry, lockfile, and `npm ci --ignore-scripts`. Keep production package licenses and artifact checks up to date.
