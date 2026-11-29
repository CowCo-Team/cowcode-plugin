---
name: status
description: Show the CowCode session, plan, latest turn, and pending approvals for this project.
argument-hint: "[session-id]"
allowed-tools:
  - mcp__plugin_cowcode_runtime__get_session
  - mcp__plugin_cowcode_runtime__runtime_info
disable-model-invocation: true
---

Show the CowCode state for this project.

If `$ARGUMENTS` contains a session id, call `get_session` with `session_id`; otherwise call `get_session` with the current project directory (omit `project_dir`).

If `get_session` fails, call `runtime_info` and report whether the MCP server can reach the runtime and which project directory it resolved.

If no session exists, say so and suggest `/cowcode:task <task>`.

Otherwise report concisely:

- session id, state, provider/model, approval policy, turn count
- workspace directory
- plan explanation and steps with status markers
- active run (id/status/turn) and latest finished turn (outcome, short summary, changed files, verification)
- pending approvals with their ids and tool names, plus how to decide them

Do not dump raw JSON.
