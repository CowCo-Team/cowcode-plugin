---
name: result
description: Show the latest CowCode run report, verification, and optional diff.
argument-hint: "[run-id] [--diff]"
allowed-tools:
  - mcp__plugin_cowcode_runtime__get_session
  - mcp__plugin_cowcode_runtime__get_run
  - mcp__plugin_cowcode_runtime__get_diff
disable-model-invocation: true
---

Show the latest CowCode result.

`$ARGUMENTS` may contain a run id and `--diff`.

1. If a run id is given, use it. Otherwise call `get_session` for the current project and use the active run or the latest turn.
2. Call `get_run`.
3. Report the outcome, summary, risks, changed files, verification commands and exit codes, and usage. Include session and turn ids.
4. If `--diff` was given, call `get_diff` with `max_chars` 40000 and show it in a fenced diff block. Warn that diffs for local-directory sessions include pre-existing uncommitted user changes.

Do not print raw JSON.
