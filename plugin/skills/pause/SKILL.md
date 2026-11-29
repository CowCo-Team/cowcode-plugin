---
name: pause
description: "Pause a staged delivery workflow after the current step."
argument-hint: "[workflow-id]"
allowed-tools:
  - mcp__plugin_cowcode_runtime__pause_workflow
  - mcp__plugin_cowcode_runtime__list_workflows
disable-model-invocation: true
---

Pause the given workflow id from `$ARGUMENTS`. If no id is given, call `list_workflows` and choose the most recent running/designing/reviewing/implementing workflow; ask if ambiguous.

Call `pause_workflow` and confirm the new status. Explain that the current run may finish before the workflow actually stops scheduling work. Use `/cowcode:board <id>` to inspect and `/cowcode:resume <id>` to continue.
