#!/usr/bin/env node

import fs from "node:fs/promises";
import process from "node:process";

import { resolveDirectoryInput } from "../lib/path-utils.mjs";
import { setSelectedCwd, touchSession, withLockedState } from "../lib/state.mjs";

function stripWrappingQuotes(value) {
  if (
    (value.startsWith('"') && value.endsWith('"'))
    || (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }

  return value;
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
if (typeof input.prompt !== "string" || typeof input.cwd !== "string") {
  process.exit(0);
}

const match = input.prompt.trim().match(/^\/(?:cwd|cd)\s+(.+)$/);
if (!match) {
  process.exit(0);
}

const requestedPath = stripWrappingQuotes(match[1].trim());
if (!requestedPath) {
  process.exit(0);
}

await withLockedState(async (state) => {
  const timestamp = input.timestamp ?? Date.now();
  const sessionId = typeof input.sessionId === "string" ? input.sessionId : "unknown-session";
  touchSession(state, sessionId, input.cwd, timestamp);

  const baseDir = state.selectedCwd || input.cwd;
  const resolvedPath = resolveDirectoryInput(requestedPath, baseDir);

  try {
    const stats = await fs.stat(resolvedPath);
    if (stats.isDirectory()) {
      setSelectedCwd(state, resolvedPath, timestamp);
    }
  } catch (error) {
    if (!error || error.code !== "ENOENT") {
      throw error;
    }
  }
});
