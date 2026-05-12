#!/usr/bin/env node

import process from "node:process";

import { removeSession, withLockedState } from "../lib/state.mjs";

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
if (typeof input.sessionId !== "string") {
  process.exit(0);
}

await withLockedState(async (state) => {
  removeSession(state, input.sessionId, input.timestamp ?? Date.now());
});
