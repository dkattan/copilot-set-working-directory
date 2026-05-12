---
name: working-directory-sync
description: Keep later relative tool calls aligned after switching directories by using the setWorkingDirectory tool.
---

Use this skill when work needs to continue in a different directory for more than one tool call.

Rules:

- If you only need a one-off shell command in another directory, `bash` with `cd ... && ...` is fine.
- If you expect **later** `bash`, `rg`, `glob`, `view`, `edit`, `create`, or `lsp` calls to use another directory, call `setWorkingDirectory` first.
- Prefer `setWorkingDirectory` over relying on a bare shell `cd`, because shell `cd` does not persist across later tool calls.
- If the user wants to return to the original session cwd, call `setWorkingDirectory` with `reset: true`.

Examples:

- "Switch into `src/backend` and keep working there."
- "Use the plugin directory as the current directory for the next few steps."
- "Reset back to the session root before continuing."
