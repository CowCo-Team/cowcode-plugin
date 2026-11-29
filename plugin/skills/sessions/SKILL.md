---
name: sessions
description: List CowCode sessions and mark the ones for the current project.
argument-hint: "[--all] [--status active|closed] [--limit N]"
allowed-tools:
  - mcp__plugin_cowcode_runtime__list_sessions
disable-model-invocation: true
---

List CowCode sessions.

Parse `$ARGUMENTS` for `--all`, `--status active|closed`, and `--limit N` (default 20).

Call `list_sessions` with the parsed limit and status. By default show only sessions whose `current` flag is true (the current project directory); with `--all`, show every returned session.

For each session show: id, state, turn count, provider/model, and a short charter preview. Include the workspace directory only for `--all` or when it differs from the current project.

End with a hint for `/cowcode:status <id>`, `/cowcode:task <task>`, and `/cowcode:close <id>`.
