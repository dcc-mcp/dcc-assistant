import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AGENT_ACTIVITY_SCHEMA,
  mergeAgentActivities,
  parseAgentActivityFences,
  readAgentActivities,
  AgentActivityList,
  parseUnifiedDiff,
} from "@auroraview/agent-ui";
import { AgentThread } from "../.test-build/agent-ui/thread.js";

test("validated activity fences produce tool, command, and diff projections", () => {
  const content = [
    "Before",
    "```auroraview-tool",
    JSON.stringify({ schema: AGENT_ACTIVITY_SCHEMA, kind: "tool", id: "tool-1",
      status: "running", name: "Read scene" }),
    "```",
    "```auroraview-command",
    JSON.stringify({ schema: AGENT_ACTIVITY_SCHEMA, kind: "command", id: "command-1",
      status: "queued", command: "npm test", output: "ok" }),
    "```",
    "```auroraview-diff",
    JSON.stringify({ schema: AGENT_ACTIVITY_SCHEMA, kind: "diff", id: "diff-1",
      status: "completed", path: "src/example.ts", patch: "@@ -1 +1 @@\n-old\n+new" }),
    "```",
    "After",
  ].join("\n");

  const parsed = parseAgentActivityFences(content);
  assert.deepEqual(parsed.activities.map(({ kind }) => kind), ["tool", "command", "diff"]);
  assert.equal(parsed.activities[1].status, "pending");
  assert.match(parsed.content, /Before/);
  assert.match(parsed.content, /After/);
  assert.doesNotMatch(parsed.content, /Read scene/);
});

test("invalid, inherited, and oversized activity input is rejected", () => {
  const activities = readAgentActivities([
    { kind: "tool", id: "ok", status: "success", name: "Valid tool" },
    { kind: "tool", id: "proto", status: "__proto__", name: "Unsafe" },
    { kind: "command", id: "constructor", status: "constructor", command: "Unsafe" },
    { kind: "diff", id: "invalid", status: "invented", patch: "+unsafe" },
  ]);
  assert.deepEqual(activities.map(({ id }) => id), ["ok"]);
  assert.equal(activities[0].status, "completed");

  const inheritedLanguage = parseAgentActivityFences([
    "```constructor",
    JSON.stringify({ kind: "tool", status: "completed", name: "Unsafe" }),
    "```",
  ].join("\n"));
  assert.equal(inheritedLanguage.activities.length, 0);
  assert.match(inheritedLanguage.content, /constructor/);

  assert.equal(mergeAgentActivities(
    [{ kind: "tool", id: "same", status: "running", name: "Host" }],
    [{ kind: "tool", id: "same", status: "completed", name: "Fence" }],
  )[0].name, "Host");
});

test("unified diff line numbers remain stable and content stays text", () => {
  const lines = parseUnifiedDiff([
    "@@ -10,2 +20,3 @@",
    " context",
    "-old",
    "+new",
    "+<img src=x onerror=alert(1)>",
  ].join("\n"));
  assert.deepEqual(lines.map(({ kind }) => kind), ["hunk", "context", "remove", "add", "add"]);
  assert.deepEqual([lines[1].oldLine, lines[1].newLine], [10, 20]);
  assert.deepEqual([lines[2].oldLine, lines[3].newLine, lines[4].newLine], [11, 21, 22]);
  assert.equal(lines[4].text, "+<img src=x onerror=alert(1)>");
});

test("tool, command, and diff cards are compact and escape untrusted markup", () => {
  const html = renderToStaticMarkup(React.createElement(AgentActivityList, {
    activities: [
      { kind: "tool", id: "tool", status: "completed", name: "Read scene",
        input: "scene.blend", output: "<script>alert('no')</script>" },
      { kind: "command", id: "command", status: "failed", command: "npm test", output: "failed" },
      { kind: "diff", id: "diff", status: "completed", path: "src/example.ts",
        patch: "@@ -1 +1 @@\n-old\n+<img src=x onerror=alert(1)>" },
    ],
  }));
  assert.equal((html.match(/aria-expanded="false"/g) ?? []).length, 3);
  assert.match(html, /Read scene/);
  assert.match(html, /Copy diff/);
  assert.match(html, /src\/example\.ts/);
  assert.doesNotMatch(html, /<script>alert/);
  assert.doesNotMatch(html, /<img src=x/);
});

test("AgentThread renders input, active streaming state, and host messages", () => {
  const html = renderToStaticMarkup(React.createElement(AgentThread, {
    messages: [{ id: "assistant-1", role: "assistant", content: "Committed answer" }],
    pending: {
      key: "run-1",
      input: "Build a scene",
      text: "Working on it",
    },
    enabled: true,
    onSend: async () => {},
    onCancel: async () => {},
  }));
  assert.match(html, /Committed answer/);
  assert.match(html, /Build a scene/);
  assert.match(html, /Working on it/);
  assert.match(html, /aria-label="Message"/);
  assert.match(html, /aria-label="Stop"/);
});

test("conversation CSS keeps a centered readable line length", async () => {
  const css = await readFile(new URL("../node_modules/@auroraview/agent-ui/src/styles.css", import.meta.url), "utf8");
  assert.match(css, /max-width:\s*55rem/);
  assert.match(css, /container-type:\s*inline-size/);
  assert.match(css, /av-agent-activity-status\[data-status="running"\]/);
});

test("draft recovery is retried from state, not a single post-create snapshot read", async () => {
  const assistant = await readFile(new URL("../src/Assistant.tsx", import.meta.url), "utf8");
  // The recovery intent is held in state so a failed follow-up read cannot drop it.
  assert.match(assistant, /useState<DraftOwner>\(\)/u);
  assert.match(assistant, /setPendingRecovery/u);
  // It is resolved from an effect that observes every snapshot change, with explicit cancel.
  assert.match(assistant, /recoveryDestination\(pendingRecovery/u);
  assert.match(assistant, /取消恢复/u);
  // There must be no one-shot read tied directly to the create action.
  assert.doesNotMatch(assistant, /if \(recover && client && intent\.kind==='create'\)/u);
});

test("supplement writes lock ordinary actions without locking explicit cancel", async () => {
  const assistant = await readFile(new URL("../src/Assistant.tsx", import.meta.url), "utf8");
  assert.match(assistant, /const enabled = .*supplementBusy/u);
  assert.match(assistant, /const locked = .*supplementBusy/u);
  assert.match(assistant, /disabled=\{!!pending \|\| busy \|\| supplementBusy/u);
  assert.match(assistant, /inputEnabled=\{!!session && view\.canSend && !busy && !supplementBusy\}/u);
  assert.match(assistant, /canCancel=\{!!session && !settled && view\.canCancel && !busy\}/u);
});

test("host notices are height-bounded and scrollable so the composer stays reachable", async () => {
  const css = await readFile(new URL("../src/cuemesh/workbench.css", import.meta.url), "utf8");
  const region = css.match(/\.cm-notice-region\s*\{([^}]*)\}/u);
  assert.ok(region, "notice region must be styled");
  assert.match(region[1], /max-height:\s*7rem/u);
  assert.match(region[1], /overflow-y:\s*auto/u);
  assert.match(css, /\.cm-notice-region\s+\.cm-chat-error\s*\{[^}]*overflow-wrap:\s*anywhere/u);
  const assistant = await readFile(new URL("../src/Assistant.tsx", import.meta.url), "utf8");
  assert.match(assistant, /className="cm-notice-region"/u);
  assert.match(assistant, /tabIndex=\{0\}/u);
});
