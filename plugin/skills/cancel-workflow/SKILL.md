---
name: cancel-workflow
description: "Cancel a staged delivery workflow and request cancellation of its running task."
argument-hint: "[workflow-id]"
allowed-tools:
  - mcp__plugin_cowcode_runtime__cancel_workflow
  - mcp__plugin_cowcode_runtime__list_workflows
disable-model-invocation: true
---

Cancel the given workflow id from `$ARGUMENTS`. If no id is given, call `list_workflows` and choose the most recent non-terminal workflow; ask if ambiguous.

Cancellation is a destructive action: confirm with the user before calling `cancel_workflow` unless they explicitly asked to cancel that id. Then report the final workflow status. The local project files remain and completed tasks keep their changes.
