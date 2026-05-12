import { resolvePathForSelection, rewriteBashCommand } from "./path-utils.mjs";

function rewriteSinglePathArgs(toolArgs, fieldNames, actualCwd, selectedCwd) {
  if (!toolArgs || typeof toolArgs !== "object") {
    return null;
  }

  let modified = false;
  const nextArgs = { ...toolArgs };

  for (const fieldName of fieldNames) {
    if (typeof nextArgs[fieldName] !== "string" || nextArgs[fieldName].length === 0) {
      continue;
    }

    const nextPath = resolvePathForSelection(nextArgs[fieldName], actualCwd, selectedCwd);
    if (nextPath !== nextArgs[fieldName]) {
      nextArgs[fieldName] = nextPath;
      modified = true;
    }
  }

  return modified ? nextArgs : null;
}

function rewriteSearchArgs(toolArgs, actualCwd, selectedCwd) {
  const nextArgs = toolArgs && typeof toolArgs === "object" ? { ...toolArgs } : {};

  if (nextArgs.paths === undefined) {
    nextArgs.paths = selectedCwd;
    return nextArgs;
  }

  if (typeof nextArgs.paths === "string") {
    const nextPath = resolvePathForSelection(nextArgs.paths, actualCwd, selectedCwd);
    return nextPath === nextArgs.paths ? null : { ...nextArgs, paths: nextPath };
  }

  if (Array.isArray(nextArgs.paths)) {
    const nextPaths = nextArgs.paths.map((value) =>
      typeof value === "string" ? resolvePathForSelection(value, actualCwd, selectedCwd) : value,
    );

    const changed = nextPaths.some((value, index) => value !== nextArgs.paths[index]);
    return changed ? { ...nextArgs, paths: nextPaths } : null;
  }

  return null;
}

function rewriteBashArgs(toolArgs, selectedCwd) {
  if (!toolArgs || typeof toolArgs !== "object" || typeof toolArgs.command !== "string") {
    return null;
  }

  const nextCommand = rewriteBashCommand(toolArgs.command, selectedCwd);
  if (nextCommand === toolArgs.command) {
    return null;
  }

  return {
    ...toolArgs,
    command: nextCommand,
  };
}

export function rewriteToolArgs({ toolName, toolArgs, actualCwd, selectedCwd }) {
  if (!selectedCwd || selectedCwd === actualCwd) {
    return null;
  }

  switch (toolName) {
    case "bash":
      return rewriteBashArgs(toolArgs, selectedCwd);
    case "glob":
    case "rg":
      return rewriteSearchArgs(toolArgs, actualCwd, selectedCwd);
    case "view":
    case "create":
    case "edit":
      return rewriteSinglePathArgs(toolArgs, ["path", "file_path"], actualCwd, selectedCwd);
    case "lsp":
      return rewriteSinglePathArgs(toolArgs, ["file"], actualCwd, selectedCwd);
    default:
      return null;
  }
}
