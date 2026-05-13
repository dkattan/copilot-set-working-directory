# copilot-set-working-directory

A GitHub Copilot CLI plugin that adds a `setWorkingDirectory` tool and keeps later relative tool calls aligned with that directory.

## Why this exists

Copilot CLI exposes `/cwd` for users, and the SDK exposes `workingDirectory` when a session is created, but there is no documented live session RPC for changing the current directory mid-session from a plugin tool. This plugin fills that gap by combining:

1. An MCP tool named `setWorkingDirectory`
2. Plugin hooks that rewrite later built-in tool calls so they execute relative to the selected directory

That means the model can switch its effective working directory without requiring the user to manually run `/cwd`.

## What it does

- Exposes `setWorkingDirectory` as an MCP tool
- Persists the selected directory in `~/.copilot/plugin-data/copilot-set-working-directory/state.json`
- Rewrites later built-in tool arguments for:
  - `bash`
  - `glob`
  - `rg`
  - `view`
  - `create`
  - `edit`
  - `lsp`
- Tracks session start and end so the plugin resets back to the session cwd when a fresh session begins
- Best-effort syncs the plugin state when the user manually runs `/cwd ...` or `/cd ...`

## Install

### From GitHub

```bash
copilot plugin install dkattan/copilot-set-working-directory
```

### From a local checkout

```bash
git clone https://github.com/dkattan/copilot-set-working-directory.git
cd copilot-set-working-directory
copilot plugin install ./
```

## Usage

After the plugin is installed, Copilot can call the `setWorkingDirectory` tool when it wants later relative work to happen in another directory.

Example intent:

> Change into `src/backend` and keep working there for the next few steps.

The tool accepts:

- `path`: absolute path or a path relative to the current plugin-managed working directory
- `reset`: when `true`, reset back to the Copilot session's actual cwd captured by the hooks

## How the rewrite works

Copilot CLI still thinks the session cwd is whatever the session started with, so the plugin does not mutate the host session directly. Instead, the hooks rewrite later tool calls:

- `bash` commands are re-prefixed with `cd <selected-dir> && ...`
- `rg` and `glob` default their `paths` to the selected directory when omitted
- absolute paths rooted under the old session cwd are remapped into the selected directory
- relative file paths are resolved against the selected directory

This makes the selected directory behave like an effective session cwd for the main agent's common file and shell tools.

## Skill

The plugin also ships a skill, `working-directory-sync`, that teaches the model when to call `setWorkingDirectory`.

## Limitations

- This plugin does **not** call Copilot CLI's built-in `/cwd` command or mutate an undocumented session RPC.
- The rewrite layer targets the main agent's built-in path-based tools. It does **not** transparently retarget subagent `task` executions, because the `task` tool does not expose a cwd argument that a hook can rewrite.
- The `bash` rewrite assumes the current Copilot CLI behavior on macOS/Linux, where the CLI prefixes shell commands with `cd <session-cwd> && ...`.

## Troubleshooting

If `copilot mcp list` does not show the plugin-contributed server on your CLI build, but the plugin is installed, start a fresh interactive session after installation. During development against Copilot CLI `1.0.45`, the standalone MCP server and hook rewrites validated correctly, but the noninteractive `copilot mcp list` command did not enumerate the plugin server in an isolated test home.

If you installed `0.1.0` and saw the plugin skill load but the MCP server fail with `Connection closed`, or later `bash`/file tool calls kept using the original cwd after `setWorkingDirectory`, update or reinstall the plugin. Version `0.1.1` fixes direct-install MCP launching via `${PLUGIN_ROOT}`, handles the raw JSON-RPC stdio transport used by current Copilot CLI builds, and parses stringified hook tool arguments before rewriting them.

```bash
copilot plugin update copilot-set-working-directory
```

## Development

Run the test suite:

```bash
npm test
```

Reinstall the plugin after local changes:

```bash
copilot plugin install ./
```
