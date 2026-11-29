---
name: bugfix
description: "Fix a single reported bug directly: reproduce it with a failing regression test, identify the root cause, apply a minimal fix, and verify with real commands."
argument-hint: "<bug description | --defect DEF-ID> [--workflow ID] [--project DIR] [--component frontend|backend] [--verify-dir DIR] [--new] [--approval ask|auto] [--provider NAME] [--model NAME]"
allowed-tools:
  - Read
  - AskUserQuestion
  - mcp__plugin_cowcode_runtime__locate_component
  - mcp__plugin_cowcode_runtime__get_workflow
  - mcp__plugin_cowcode_runtime__get_session
  - mcp__plugin_cowcode_runtime__start_session
  - mcp__plugin_cowcode_runtime__send_turn
  - mcp__plugin_cowcode_runtime__follow_run
  - mcp__plugin_cowcode_runtime__get_run
  - mcp__plugin_cowcode_runtime__list_approvals
  - mcp__plugin_cowcode_runtime__decide_approval
  - mcp__plugin_cowcode_runtime__close_session
disable-model-invocation: true
---

Fix the single bug described in `$ARGUMENTS`.

Parse the bug description plus optional flags:

- `--defect DEF-ID` — reuse a QA defect instead of (or in addition to) a free-form description.
- `--workflow ID` — QA workflow id that owns the defect (optional; otherwise resolve `docs/cowcode/qa/latest.json` and read `defects.md` from its `docs_dir`, falling back to `docs/cowcode/qa/`).
- `--project DIR` — absolute project directory; default is the current Claude Code project.
- `--component frontend|backend` — locate the component inside a monorepo and scope the fix to it.
- `--verify-dir DIR` — workspace-relative directory for verification commands (defaults to the component path).
- `--new` — start a fresh bugfix-mode session instead of sending a turn to the existing session.
- `--approval ask|auto` — approval policy for a NEW session (default auto).
- `--provider NAME`, `--model NAME` — provider/model for a NEW session.

If neither a bug description nor `--defect` has usable details, ask for the bug description and stop.

## 1. Build the bug context

When `--defect` is provided:

- If `--workflow ID` is provided, call `get_workflow` and look in `workflow.qa.execution.defects` for that id. Include id, title, severity, layer, case ids, expected/actual, reproduction steps, suspected area, and evidence.
- Otherwise resolve the current QA docs via `docs/cowcode/qa/latest.json` (`docs_dir`, fallback `docs/cowcode/qa/`), `Read` `defects.md`, and extract the `### <id>` section.
- If the defect cannot be found, say so and ask for the bug details or a correct workflow id. Do not guess.

## 2. Resolve the workspace

If `--component` is provided:

- Call `locate_component` with the component and `dir` = `--project` when given, otherwise omit it.
- If `selected` is set, use it. If `selected` is null but candidates exist, use `AskUserQuestion` to let the user choose. If nothing is found, ask for the directory.
- `workspace` = `selected.repo_root ?? selected.dir`; `component_path` = `selected.component_path`.
- If `selected.repo_root` is null and the directory is non-empty and not a git repository, stop and tell the user to run `git init` or use an existing repository. Never initialize git yourself.
- Set `verify_dir` = `--verify-dir`, otherwise `component_path` when it is not null.

Otherwise `workspace` = `--project` (absolute) or the current Claude Code project; `verify_dir` = `--verify-dir` when provided.

## 3. Submit the bugfix

Build the spec with this structure:

```text
Single bug fix. Work only on this bug. Do not add features, refactor unrelated code, or change configuration without evidence that the bug requires it.

Bug:
<description, or the QA defect details above>

Required protocol:
1. Reproduce first: inspect the relevant code and add or update an automated test that fails for this bug. Run it and record the failing command/output. If you cannot reproduce it, stop and report exactly what you checked instead of guessing.
2. State the root cause with concrete file:line evidence before fixing.
3. Make the smallest coherent fix. Do not weaken, skip, delete, or rewrite existing tests to hide the failure.
4. Re-run the reproduction test and the tests covering the current feature. Do not run a full regression or unrelated suites; scope verification to the affected feature. Add or adjust tests only when they are factually wrong, and say why.
5. Call attempt_completion with: root cause, fix summary, regression test path, verification commands/results, and remaining risks.

Do not modify unrelated files and do not claim success before the verification commands have actually run and passed.
```

When `component_path` is set, prefix the spec with:

`Component scope: work only inside <component_path> (<frontend|backend>). Do not modify files outside it.`

Then:

1. Call `get_session` with `project_dir` = workspace.
2. If `--new` and a session exists, close it only when idle; if busy, tell the user to run `/cowcode:cancel` first. Then start a new session.
3. If no session exists, call `start_session` with `project_dir`, the spec, `mode: "bugfix"`, `verify_dir` when set, and any provider/model/approval flags.
4. Otherwise call `send_turn` with the existing session id and the spec. Warn that an existing session keeps its original mode (usually `coding`), so the reproduce-first protocol applies only to this turn; suggest `--new` for a dedicated bugfix session.
5. If the workspace is owned by a workflow, relay the error and stop; do not retry.

## 4. Follow and report

Follow the run with `follow_run` (`wait_seconds: 20`, continuing with `since_seq`) until `done`; narrate concise status and tool names, never raw JSON. Handle approvals with `AskUserQuestion` (Approve / Deny / Stop) and `decide_approval`. Stop after at most 12 polls without completion and report the run/session id.

On completion report:

- outcome and whether verification passed
- root cause with file/line evidence from the run
- the fix and the regression test path
- verification commands and results
- changed files and remaining risks
- session id; mention `/cowcode:result --diff` and `/cowcode:status`

If the user is actually describing several unrelated bugs or asking for a full test pass, suggest `/cowcode:test` (QA workflow) instead. Reply in the user's language. Never claim success without run evidence.
