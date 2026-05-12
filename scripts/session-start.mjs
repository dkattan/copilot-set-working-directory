#!/usr/bin/env node

import process from "node:process";

import { setSelectedCwd, touchSession, withLockedState } from "../lib/state.mjs";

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
if (typeof input.sessionId !== "string" || typeof input.cwd !== "string") {
  process.exit(0);
}

await withLockedState(async (state) => {
  const hadNoActiveSessions = Object.keys(state.activeSessions).length === 0;
  touchSession(state, input.sessionId, input.cwd, input.timestamp ?? Date.now());

  if (hadNoActiveSessions || !state.selectedCwd) {
    setSelectedCwd(state, input.cwd, input.timestamp ?? Date.now());
  }
});
