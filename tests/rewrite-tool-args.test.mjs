import test from "node:test";
import assert from "node:assert/strict";

import { rewriteToolArgs } from "../lib/rewrite-tool-args.mjs";
import { resolveDirectoryInput, resolvePathForSelection, stripCopilotBashPrefix } from "../lib/path-utils.mjs";

test("resolvePathForSelection maps old absolute cwd paths into the selected cwd", () => {
  const actualCwd = "/repo";
  const selectedCwd = "/repo/packages/plugin";

  assert.equal(
    resolvePathForSelection("/repo/src/index.ts", actualCwd, selectedCwd),
    "/repo/packages/plugin/src/index.ts",
  );
});

test("resolveDirectoryInput resolves relative paths against the provided base directory", () => {
  assert.equal(
    resolveDirectoryInput("src/backend", "/repo"),
    "/repo/src/backend",
  );
});

test("stripCopilotBashPrefix removes the injected cwd wrapper", () => {
  assert.equal(
    stripCopilotBashPrefix("cd /repo && ls -la"),
    "ls -la",
  );
});

test("rewriteToolArgs rewrites bash commands into the selected cwd", () => {
  const result = rewriteToolArgs({
    toolName: "bash",
    toolArgs: {
      command: "cd /repo && ls -la",
    },
    actualCwd: "/repo",
    selectedCwd: "/repo/packages/plugin",
  });

  assert.deepEqual(result, {
    command: "cd '/repo/packages/plugin' && ls -la",
  });
});

test("rewriteToolArgs assigns selected cwd when rg paths are omitted", () => {
  const result = rewriteToolArgs({
    toolName: "rg",
    toolArgs: {
      pattern: "TODO",
    },
    actualCwd: "/repo",
    selectedCwd: "/repo/packages/plugin",
  });

  assert.deepEqual(result, {
    pattern: "TODO",
    paths: "/repo/packages/plugin",
  });
});

test("rewriteToolArgs rewrites view paths into the selected cwd", () => {
  const result = rewriteToolArgs({
    toolName: "view",
    toolArgs: {
      path: "/repo/src/index.ts",
    },
    actualCwd: "/repo",
    selectedCwd: "/repo/packages/plugin",
  });

  assert.deepEqual(result, {
    path: "/repo/packages/plugin/src/index.ts",
  });
});
