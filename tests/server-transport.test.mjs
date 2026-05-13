import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

const serverPath = fileURLToPath(new URL("../server/index.mjs", import.meta.url));

function waitForParsedOutput(stream, parser, timeoutMs = 5_000) {
  return new Promise((resolve, reject) => {
    let buffer = Buffer.alloc(0);

    const cleanup = () => {
      clearTimeout(timeoutId);
      stream.off("data", onData);
      stream.off("error", onError);
    };

    const onError = (error) => {
      cleanup();
      reject(error);
    };

    const onData = (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      const parsed = parser(buffer);
      if (parsed === null) {
        return;
      }

      cleanup();
      resolve(parsed);
    };

    const timeoutId = setTimeout(() => {
      cleanup();
      reject(new Error(`Timed out waiting for server output: ${buffer.toString("utf8")}`));
    }, timeoutMs);

    stream.on("data", onData);
    stream.on("error", onError);
  });
}

function parseRawJsonLine(buffer) {
  const newlineIndex = buffer.indexOf(0x0a);
  if (newlineIndex === -1) {
    return null;
  }

  return JSON.parse(buffer.slice(0, newlineIndex).toString("utf8").trim());
}

function parseFramedJson(buffer) {
  const headerBoundary = buffer.indexOf("\r\n\r\n");
  if (headerBoundary === -1) {
    return null;
  }

  const headerText = buffer.slice(0, headerBoundary).toString("utf8");
  const match = headerText.match(/Content-Length:\s*(\d+)/i);
  if (!match) {
    throw new Error(`Missing Content-Length header: ${headerText}`);
  }

  const contentLength = Number.parseInt(match[1], 10);
  const bodyStart = headerBoundary + 4;
  const bodyEnd = bodyStart + contentLength;
  if (buffer.length < bodyEnd) {
    return null;
  }

  return JSON.parse(buffer.slice(bodyStart, bodyEnd).toString("utf8"));
}

async function withServer(run) {
  const child = spawn(process.execPath, [serverPath], {
    stdio: ["pipe", "pipe", "pipe"],
  });

  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });

  try {
    await run(child, () => stderr);
  } finally {
    if (!child.killed) {
      child.kill();
    }

    await once(child, "close");
  }
}

test("server responds to raw JSON-RPC stdio messages", async () => {
  await withServer(async (child, getStderr) => {
    const responsePromise = waitForParsedOutput(child.stdout, parseRawJsonLine);

    child.stdin.write(JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
      },
    }));

    const response = await responsePromise;
    assert.equal(response.jsonrpc, "2.0");
    assert.equal(response.id, 1);
    assert.equal(response.result.serverInfo.name, "copilot-set-working-directory");
    assert.equal(response.result.serverInfo.version, "0.1.1", getStderr());
  });
});

test("server still responds to Content-Length framed stdio messages", async () => {
  await withServer(async (child) => {
    const responsePromise = waitForParsedOutput(child.stdout, parseFramedJson);

    const request = JSON.stringify({
      jsonrpc: "2.0",
      id: 2,
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
      },
    });

    child.stdin.write(`Content-Length: ${Buffer.byteLength(request, "utf8")}\r\n\r\n${request}`);

    const response = await responsePromise;
    assert.equal(response.jsonrpc, "2.0");
    assert.equal(response.id, 2);
    assert.equal(response.result.serverInfo.name, "copilot-set-working-directory");
    assert.equal(response.result.serverInfo.version, "0.1.1");
  });
});
