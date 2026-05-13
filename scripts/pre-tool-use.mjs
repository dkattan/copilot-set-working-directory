#!/usr/bin/env node

import process from "node:process";

import { PLUGIN_NAME, TOOL_NAME } from "../lib/constants.mjs";
import { rewriteToolArgs } from "../lib/rewrite-tool-args.mjs";
import { setSelectedCwd, touchSession, withLockedState } from "../lib/state.mjs";

function parseToolArgs(toolArgs) {
  if (typeof toolArgs !== "string") {
    return toolArgs;
  }

  try {
    return JSON.parse(toolArgs);
  } catch {
    return toolArgs;
  }
}

const rawInput = await new Promise((resolve) => {
  let data = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    data += chunk;
  });
  process.stdin.on("end", () => resolve(data));
});

if (!rawInput.trim()) {
  process.exit(0);
}

const input = JSON.parse(rawInput);
if (typeof input.toolName !== "string" || typeof input.cwd !== "string") {
  process.exit(0);
}

if (input.toolName === TOOL_NAME || input.toolName === `${PLUGIN_NAME}-${TOOL_NAME}`) {
  process.exit(0);
}

const toolArgs = parseToolArgs(input.toolArgs);

const output = await withLockedState(async (state) => {
  const sessionId = typeof input.sessionId === "string" ? input.sessionId : "unknown-session";
  const timestamp = input.timestamp ?? Date.now();
  const previousActualCwd = touchSession(state, sessionId, input.cwd, timestamp);

  if (!state.selectedCwd || state.selectedCwd === previousActualCwd) {
    setSelectedCwd(state, input.cwd, timestamp);
  }

  const selectedCwd = state.selectedCwd || input.cwd;
  const modifiedArgs = rewriteToolArgs({
    toolName: input.toolName,
    toolArgs,
    actualCwd: input.cwd,
    selectedCwd,
  });

  if (!modifiedArgs) {
    return null;
  }

  return {
    permissionDecision: "allow",
    modifiedArgs,
  };
});

if (output) {
  process.stdout.write(JSON.stringify(output));
}
