---
name: cancel
description: Cancel the active CowCode run for this project or a specific run.
argument-hint: "[run-id] [session-id]"
allowed-tools:
  - mcp__plugin_cowcode_runtime__get_session
  - mcp__plugin_cowcode_runtime__cancel_run
disable-model-invocation: true
---

Cancel the active CowCode run.

`$ARGUMENTS` may contain a run id and/or a session id.

1. Call `cancel_run` with the run id, or with the session id so the tool resolves the active run. With neither, call `get_session` for the current project first and pass its active run id.
2. Report that cancellation was requested and the run status.
3. Offer `/cowcode:status` to check completion.

If there is no active run, say so.
