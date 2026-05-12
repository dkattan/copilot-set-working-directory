import fs from "node:fs/promises";
import path from "node:path";

import { PLUGIN_NAME, STATE_DIR_ENV } from "./constants.mjs";
import { getCopilotHome, normalizeAbsolute } from "./path-utils.mjs";

const LOCK_RETRY_COUNT = 80;
const LOCK_RETRY_DELAY_MS = 25;

export function createEmptyState() {
  return {
    selectedCwd: null,
    activeSessions: {},
    updatedAt: 0,
  };
}

export function getStateDir() {
  return process.env[STATE_DIR_ENV] || path.join(getCopilotHome(), "plugin-data", PLUGIN_NAME);
}

export function getStateFile() {
  return path.join(getStateDir(), "state.json");
}

function getLockFile() {
  return path.join(getStateDir(), "state.lock");
}

async function sleep(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function ensureStateDir() {
  await fs.mkdir(getStateDir(), { recursive: true });
}

function normalizeState(state) {
  const normalized = createEmptyState();

  if (!state || typeof state !== "object") {
    return normalized;
  }

  if (typeof state.selectedCwd === "string") {
    normalized.selectedCwd = normalizeAbsolute(state.selectedCwd);
  }

  if (state.activeSessions && typeof state.activeSessions === "object") {
    for (const [sessionId, session] of Object.entries(state.activeSessions)) {
      if (!session || typeof session !== "object" || typeof session.actualCwd !== "string") {
        continue;
      }

      normalized.activeSessions[sessionId] = {
        actualCwd: normalizeAbsolute(session.actualCwd),
        startedAt: Number.isFinite(session.startedAt) ? session.startedAt : 0,
        updatedAt: Number.isFinite(session.updatedAt) ? session.updatedAt : 0,
      };
    }
  }

  if (Number.isFinite(state.updatedAt)) {
    normalized.updatedAt = state.updatedAt;
  }

  return normalized;
}

export async function loadState() {
  await ensureStateDir();

  try {
    const raw = await fs.readFile(getStateFile(), "utf8");
    return normalizeState(JSON.parse(raw));
  } catch (error) {
    if (error && error.code === "ENOENT") {
      return createEmptyState();
    }

    throw error;
  }
}

async function writeState(state) {
  const stateFile = getStateFile();
  const tempFile = `${stateFile}.tmp`;

  await fs.writeFile(tempFile, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  await fs.rename(tempFile, stateFile);
}

async function acquireLock() {
  await ensureStateDir();

  const lockFile = getLockFile();

  for (let attempt = 0; attempt < LOCK_RETRY_COUNT; attempt += 1) {
    try {
      const handle = await fs.open(lockFile, "wx");

      return async () => {
        await handle.close();
        await fs.rm(lockFile, { force: true });
      };
    } catch (error) {
      if (!error || error.code !== "EEXIST") {
        throw error;
      }

      await sleep(LOCK_RETRY_DELAY_MS);
    }
  }

  throw new Error(`Timed out waiting for plugin state lock: ${lockFile}`);
}

export async function withLockedState(mutator) {
  const release = await acquireLock();

  try {
    const state = await loadState();
    const result = await mutator(state);
    await writeState(state);
    return result;
  } finally {
    await release();
  }
}

export function getPrimaryActualCwd(state) {
  for (const session of Object.values(state.activeSessions)) {
    if (session && typeof session.actualCwd === "string") {
      return session.actualCwd;
    }
  }

  return null;
}

export function touchSession(state, sessionId, actualCwd, timestamp = Date.now()) {
  const previousActualCwd = state.activeSessions[sessionId]?.actualCwd ?? null;

  state.activeSessions[sessionId] = {
    actualCwd: normalizeAbsolute(actualCwd),
    startedAt: state.activeSessions[sessionId]?.startedAt ?? timestamp,
    updatedAt: timestamp,
  };

  state.updatedAt = timestamp;

  return previousActualCwd;
}

export function setSelectedCwd(state, cwd, timestamp = Date.now()) {
  state.selectedCwd = normalizeAbsolute(cwd);
  state.updatedAt = timestamp;
  return state.selectedCwd;
}

export function removeSession(state, sessionId, timestamp = Date.now()) {
  delete state.activeSessions[sessionId];

  if (Object.keys(state.activeSessions).length === 0) {
    state.selectedCwd = null;
  }

  state.updatedAt = timestamp;
}
