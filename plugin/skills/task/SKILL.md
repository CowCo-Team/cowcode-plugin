---
name: task
description: Send a coding task to the self-hosted CowCode, continuing the current project session when one exists.
argument-hint: "<task> [--new] [--approval ask] [--provider NAME] [--model NAME] [--project DIR]"
allowed-tools:
  - mcp__plugin_cowcode_runtime__get_session
  - mcp__plugin_cowcode_runtime__start_session
  - mcp__plugin_cowcode_runtime__send_turn
  - mcp__plugin_cowcode_runtime__follow_run
  - mcp__plugin_cowcode_runtime__get_run
  - mcp__plugin_cowcode_runtime__list_approvals
  - mcp__plugin_cowcode_runtime__decide_approval
  - mcp__plugin_cowcode_runtime__close_session
  - AskUserQuestion
disable-model-invocation: true
---

Send the user's task to the self-hosted CowCode for the current project.

## Argument parsing

`$ARGUMENTS` contains the task followed by optional flags:

- `--new` — close this project's current session and start a fresh one.
- `--approval ask|auto` — approval policy for a NEW session (default `auto`). Existing sessions keep their stored policy.
- `--provider NAME`, `--model NAME` — provider/model overrides for a NEW session.
- `--project DIR` — absolute project directory. Default: the current Claude Code project.

Strip recognized flags from the task text. If the remaining task is empty, ask the user what to do. Do not interpret similar words inside normal prose as flags.

## Workflow

1. Call `get_session` with `project_dir` (omit it to use the current Claude Code project).
2. If `--new` was given and a session exists, call `close_session`. If the session is busy, stop and tell the user to run `/cowcode:cancel` first. Then start a new session.
3. If no session exists, call `start_session` with the task as `spec` and any provider/model/approval flags.
4. Otherwise call `send_turn` with the session id and the task.
   If `start_session` reports that an active session already uses this directory, call `get_session` and `send_turn` instead. If the session is busy, call `follow_run` with the session id to follow the active run instead of retrying.
5. Follow the run by repeatedly calling `follow_run` with `run_id` and `since_seq` set to the returned `cursor`, `wait_seconds` 20, until `done` is true. Narrate concise progress: status changes, tool names, verification pass/fail. Never print raw JSON or full file contents.
6. If `pending_approvals` is present:
   - In an interactive session, show each tool name and preview and use `AskUserQuestion` with Approve / Deny / Stop. For Deny, ask for an optional reason. Call `decide_approval` for each pending approval, then continue following.
   - If `AskUserQuestion` is unavailable (headless), stop and report the run id and approval ids, and tell the user to run `/cowcode:approve`.
7. On completion, call `get_run` if the final summary is incomplete. Report the outcome, a short summary, changed files, verification status, risks, and the session id. Mention `/cowcode:result --diff` and `/cowcode:status`.
8. Stop after at most 12 follow polls without completion. Report the run id and that `/cowcode:status` can check it later. Do not claim success.

Do not ask for confirmation before submitting. The default approval policy is `auto`.
