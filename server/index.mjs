#!/usr/bin/env node

import fs from "node:fs/promises";
import process from "node:process";

import { PLUGIN_NAME, TOOL_NAME } from "../lib/constants.mjs";
import { resolveDirectoryInput } from "../lib/path-utils.mjs";
import { getPrimaryActualCwd, loadState, setSelectedCwd, withLockedState } from "../lib/state.mjs";

const VERSION = "0.1.1";
const SUPPORTED_PROTOCOL_VERSION = "2024-11-05";

let buffer = Buffer.alloc(0);
let transportMode = null;

function writeMessage(message) {
  const payload = Buffer.from(JSON.stringify(message), "utf8");
  if (transportMode === "raw-json") {
    process.stdout.write(payload);
    process.stdout.write("\n");
    return;
  }

  process.stdout.write(`Content-Length: ${payload.length}\r\n\r\n`);
  process.stdout.write(payload);
}

function writeResult(id, result) {
  writeMessage({
    jsonrpc: "2.0",
    id,
    result,
  });
}

function writeError(id, code, message) {
  writeMessage({
    jsonrpc: "2.0",
    id,
    error: {
      code,
      message,
    },
  });
}

function getToolDefinition() {
  return {
    name: TOOL_NAME,
    description:
      "Persist a plugin-managed working directory so later relative bash/search/file tool calls run inside that directory.",
    inputSchema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description:
            "Absolute path or a path relative to the current plugin-managed working directory. Omit when reset is true.",
        },
        reset: {
          type: "boolean",
          description: "Reset back to the Copilot session's actual cwd captured by the plugin hooks.",
        },
      },
      additionalProperties: false,
    },
  };
}

async function setWorkingDirectory(args) {
  const state = await loadState();
  const actualCwd = getPrimaryActualCwd(state);

  let resolvedPath;
  if (args.reset === true) {
    if (!actualCwd) {
      return {
        isError: true,
        text: "The plugin has not observed a live Copilot session cwd yet, so there is nothing to reset to.",
      };
    }

    resolvedPath = actualCwd;
  } else if (typeof args.path === "string" && args.path.trim().length > 0) {
    const baseDir = state.selectedCwd || actualCwd || process.cwd();
    resolvedPath = resolveDirectoryInput(args.path.trim(), baseDir);
  } else {
    return {
      isError: true,
      text: "Provide a non-empty path, or call setWorkingDirectory with reset=true.",
    };
  }

  let stats;
  try {
    stats = await fs.stat(resolvedPath);
  } catch (error) {
    if (error && error.code === "ENOENT") {
      return {
        isError: true,
        text: `Directory does not exist: ${resolvedPath}`,
      };
    }

    throw error;
  }

  if (!stats.isDirectory()) {
    return {
      isError: true,
      text: `Path is not a directory: ${resolvedPath}`,
    };
  }

  const appliedPath = await withLockedState(async (nextState) => {
    setSelectedCwd(nextState, resolvedPath);
    return nextState.selectedCwd;
  });

  return {
    isError: false,
    text:
      `Working directory set to ${appliedPath}. `
      + "This plugin will rewrite subsequent relative bash, search, and file tool calls to use that directory.",
  };
}

async function handleRequest(message) {
  switch (message.method) {
    case "initialize":
      writeResult(message.id, {
        protocolVersion: message.params?.protocolVersion || SUPPORTED_PROTOCOL_VERSION,
        capabilities: {
          tools: {},
        },
        serverInfo: {
          name: PLUGIN_NAME,
          version: VERSION,
        },
      });
      return;
    case "tools/list":
      writeResult(message.id, {
        tools: [getToolDefinition()],
      });
      return;
    case "tools/call": {
      const toolName = message.params?.name;
      if (toolName !== TOOL_NAME) {
        writeResult(message.id, {
          content: [
            {
              type: "text",
              text: `Unknown tool: ${toolName}`,
            },
          ],
          isError: true,
        });
        return;
      }

      try {
        const result = await setWorkingDirectory(message.params?.arguments ?? {});
        writeResult(message.id, {
          content: [
            {
              type: "text",
              text: result.text,
            },
          ],
          isError: result.isError,
        });
      } catch (error) {
        writeResult(message.id, {
          content: [
            {
              type: "text",
              text: `setWorkingDirectory failed: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
          isError: true,
        });
      }
      return;
    }
    case "ping":
      writeResult(message.id, {});
      return;
    default:
      writeError(message.id, -32601, `Method not found: ${message.method}`);
  }
}

function parseContentLength(headerText) {
  const headerLines = headerText.split(/\r?\n/);
  const contentLengthLine = headerLines.find((line) => line.toLowerCase().startsWith("content-length:"));

  if (!contentLengthLine) {
    return null;
  }

  return Number.parseInt(contentLengthLine.split(":")[1].trim(), 10);
}

function findHeaderBoundary(bufferToInspect) {
  const crlfBoundary = bufferToInspect.indexOf("\r\n\r\n");
  if (crlfBoundary !== -1) {
    return {
      index: crlfBoundary,
      delimiterLength: 4,
    };
  }

  const lfBoundary = bufferToInspect.indexOf("\n\n");
  if (lfBoundary !== -1) {
    return {
      index: lfBoundary,
      delimiterLength: 2,
    };
  }

  return null;
}

function tryParseRawJsonBuffer() {
  const rawText = buffer.toString("utf8");
  const trimmed = rawText.trim();
  if (trimmed.length === 0) {
    buffer = Buffer.alloc(0);
    return null;
  }

  try {
    const message = JSON.parse(trimmed);
    buffer = Buffer.alloc(0);
    return message;
  } catch {
    return null;
  }
}

function processBuffer() {
  while (true) {
    const headerBoundary = findHeaderBoundary(buffer);
    if (!headerBoundary) {
      const message = tryParseRawJsonBuffer();
      if (!message) {
        return;
      }

      transportMode = transportMode || "raw-json";
      if (message.id !== undefined && message.method) {
        void handleRequest(message);
      }

      continue;
    }

    transportMode = transportMode || "content-length";
    const headerText = buffer.slice(0, headerBoundary.index).toString("utf8");
    const contentLength = parseContentLength(headerText);
    if (!Number.isFinite(contentLength)) {
      throw new Error(`Invalid Content-Length header: ${headerText}`);
    }

    const messageStart = headerBoundary.index + headerBoundary.delimiterLength;
    const messageEnd = messageStart + contentLength;
    if (buffer.length < messageEnd) {
      return;
    }

    const rawMessage = buffer.slice(messageStart, messageEnd).toString("utf8");
    buffer = buffer.slice(messageEnd);

    const message = JSON.parse(rawMessage);
    if (message.id === undefined || !message.method) {
      continue;
    }

    void handleRequest(message);
  }
}

process.stdin.on("data", (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  processBuffer();
});

process.stdin.on("error", (error) => {
  process.stderr.write(`${PLUGIN_NAME} stdin error: ${error instanceof Error ? error.message : String(error)}\n`);
});

process.on("uncaughtException", (error) => {
  process.stderr.write(`${PLUGIN_NAME} uncaught exception: ${error.stack || error.message}\n`);
  process.exit(1);
});

process.on("unhandledRejection", (error) => {
  process.stderr.write(`${PLUGIN_NAME} unhandled rejection: ${error instanceof Error ? error.stack || error.message : String(error)}\n`);
  process.exit(1);
});
