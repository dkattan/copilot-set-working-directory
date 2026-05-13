import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(new URL("../scripts/pre-tool-use.mjs", import.meta.url));

async function runPreToolUse({ state, input }) {
  const stateDir = await fs.mkdtemp(path.join(os.tmpdir(), "copilot-set-working-directory-"));
  const stateFile = path.join(stateDir, "state.json");
  await fs.writeFile(stateFile, `${JSON.stringify(state, null, 2)}\n`, "utf8");

  const child = spawn(process.execPath, [scriptPath], {
    env: {
      ...process.env,
      COPILOT_SET_WORKDIR_STATE_DIR: stateDir,
    },
    stdio: ["pipe", "pipe", "pipe"],
  });

  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    stdout += chunk;
  });
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });

  child.stdin.end(JSON.stringify(input));

  try {
    const [code] = await once(child, "close");
    assert.equal(code, 0, stderr);
    return stdout;
  } finally {
    await fs.rm(stateDir, { recursive: true, force: true });
  }
}

test("pre-tool-use rewrites stringified bash arguments into the selected cwd", async () => {
  const stdout = await runPreToolUse({
    state: {
      selectedCwd: "/repo/packages/plugin",
      activeSessions: {
        s1: {
          actualCwd: "/repo",
          startedAt: 0,
          updatedAt: 0,
        },
      },
      updatedAt: 0,
    },
    input: {
      sessionId: "s1",
      timestamp: 1,
      cwd: "/repo",
      toolName: "bash",
      toolArgs: "{\"command\":\"pwd\"}",
    },
  });

  assert.deepEqual(JSON.parse(stdout), {
    permissionDecision: "allow",
    modifiedArgs: {
      command: "cd '/repo/packages/plugin' && pwd",
    },
  });
});
