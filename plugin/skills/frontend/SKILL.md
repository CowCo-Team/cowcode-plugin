---
name: frontend
description: "Develop an existing frontend project directly. Locates the frontend component (including monorepo subdirectories), sends a coding task to CowCode, follows the run, and reports the result."
argument-hint: "<task> [--project DIR] [--new] [--approval ask] [--provider NAME] [--model NAME]"
allowed-tools:
  - mcp__plugin_cowcode_runtime__locate_component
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

Develop the frontend component for the task in `$ARGUMENTS`.

## 1. Resolve the component

Parse `<task>` plus optional flags: `--project DIR`, `--new`, `--approval ask|auto`, `--provider NAME`, `--model NAME`.

Call `locate_component` with `component: "frontend"` and `dir` = `--project` value when given (otherwise omit it to use the current Claude Code project directory).

- If `selected` is set, use it.
- If `selected` is null and `candidates` are present, use `AskUserQuestion` to let the user pick one (show each candidate's relative path and evidence; the user may type an absolute path).
- If nothing is found, ask for the frontend directory.
- If `selected.repo_root` is null and the component directory is non-empty and not a git repository, stop and tell the user to run `git init` there or use an existing repository. Never initialize git yourself.

`workspace` = `selected.repo_root ?? selected.dir`. `component_path` = `selected.component_path` (relative to the workspace; null for a standalone repository).

## 2. Submit the task

Build the spec. When `component_path` is set, prefix it:

`Component scope: work only inside <component_path> (frontend). Do not modify files outside it.`

Then append the task.

1. Call `get_session` with `project_dir` = workspace.
2. If `--new` and a session exists, close it only when it is idle; if busy, tell the user to run `/cowcode:cancel` first.
3. If no session exists, call `start_session` with `project_dir`, the prefixed spec, `verify_dir` = component_path (omit when null), and any provider/model/approval flags.
4. If a session exists, call `send_turn` with the prefixed spec. Warn that the scope applies to this turn only and that the existing session may not have `verify_dir`; suggest `--new` to bind the scope and verification directory to a fresh session.
5. If the workspace is owned by a workflow, relay the error and stop; do not retry.

## 3. Follow and report

Follow the run with `follow_run` (`wait_seconds: 20`) until `done`; narrate concise status and tool names, never raw JSON. Handle approvals with `AskUserQuestion` (Approve / Deny / Stop) and `decide_approval`. Stop after at most 12 polls without completion and report the run id.

On completion report the outcome, short summary, changed files, verification status, risks, and the session id; mention `/cowcode:result --diff` and `/cowcode:status`.

In monorepos the workspace is the repository root: changes are scoped by prompt, while diff/checkpoint cover the whole repository. Reply in the user's language. Do not claim success without run evidence.
