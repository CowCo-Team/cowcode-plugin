---
name: resume
description: "Resume a paused delivery workflow and retry any failed task."
argument-hint: "[workflow-id]"
allowed-tools:
  - mcp__plugin_cowcode_runtime__resume_workflow
  - mcp__plugin_cowcode_runtime__list_workflows
  - mcp__plugin_cowcode_runtime__get_workflow_board
disable-model-invocation: true
---

Resume the given workflow id from `$ARGUMENTS`. If no id is given, call `list_workflows` and choose the most recent paused workflow; ask if ambiguous.

Call `resume_workflow`. Note that failed or cancelled tasks are reset to pending and will be attempted again. Then call `get_workflow_board` and report the resumed stage and next task.

If resume returns a 409 saying all review rounds are exhausted with blocking findings, do not retry. Explain that resuming would immediately pause again, and suggest `/cowcode:cancel-workflow <id>` followed by a new `/cowcode:deliver` (optionally with a stronger `--provider`/`--model`).
