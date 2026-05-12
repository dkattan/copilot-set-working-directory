import os from "node:os";
import path from "node:path";

export function getCopilotHome() {
  return process.env.COPILOT_HOME || path.join(os.homedir(), ".copilot");
}

export function expandHome(value) {
  if (typeof value !== "string") {
    return value;
  }

  if (value === "~") {
    return os.homedir();
  }

  if (value.startsWith("~/") || value.startsWith("~\\")) {
    return path.join(os.homedir(), value.slice(2));
  }

  return value;
}

export function normalizeAbsolute(value) {
  return path.normalize(path.resolve(expandHome(value)));
}

export function isWithinBase(targetPath, basePath) {
  const relativePath = path.relative(basePath, targetPath);
  return relativePath === "" || (!relativePath.startsWith("..") && !path.isAbsolute(relativePath));
}

export function resolveDirectoryInput(inputPath, baseDir) {
  const expanded = expandHome(inputPath);
  if (path.isAbsolute(expanded)) {
    return path.normalize(expanded);
  }

  return path.normalize(path.resolve(baseDir, expanded));
}

export function resolvePathForSelection(inputPath, actualCwd, selectedCwd) {
  if (typeof inputPath !== "string" || inputPath.length === 0) {
    return inputPath;
  }

  const expanded = expandHome(inputPath);
  const baseDir = selectedCwd || actualCwd || process.cwd();

  if (path.isAbsolute(expanded)) {
    if (actualCwd && selectedCwd && actualCwd !== selectedCwd && isWithinBase(expanded, actualCwd)) {
      return path.normalize(path.join(selectedCwd, path.relative(actualCwd, expanded)));
    }

    return path.normalize(expanded);
  }

  return path.normalize(path.resolve(baseDir, expanded));
}

export function quotePosixShellPath(value) {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

const COPILOT_BASH_PREFIX_RE = /^cd\s+((?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^&])+?)\s*&&\s*/;

export function stripCopilotBashPrefix(command) {
  if (typeof command !== "string") {
    return command;
  }

  const trimmed = command.trimStart();
  if (!trimmed.startsWith("cd ")) {
    return command;
  }

  const match = trimmed.match(COPILOT_BASH_PREFIX_RE);
  if (!match) {
    return command;
  }

  return trimmed.slice(match[0].length);
}

export function rewriteBashCommand(command, selectedCwd) {
  const body = stripCopilotBashPrefix(command);
  return `cd ${quotePosixShellPath(selectedCwd)} && ${body}`;
}
