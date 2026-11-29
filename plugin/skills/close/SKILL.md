---
name: close
description: Close the CowCode session for this project or a specific session id.
argument-hint: "[session-id]"
allowed-tools:
  - mcp__plugin_cowcode_runtime__close_session
disable-model-invocation: true
---

Close the CowCode session for this project.

If `$ARGUMENTS` contains a session id, call `close_session` with `session_id`; otherwise call `close_session` with the current project directory (omit `project_dir`).

If the tool reports that the session is busy, tell the user to run `/cowcode:cancel` first and retry.

On success, confirm the closed session id and that files in the local workspace directory were preserved.
