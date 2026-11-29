---
name: approve
description: Show or decide pending approval requests for the current CowCode run.
argument-hint: "[approval-id] [approve|deny] [reason]"
allowed-tools:
  - mcp__plugin_cowcode_runtime__get_session
  - mcp__plugin_cowcode_runtime__list_approvals
  - mcp__plugin_cowcode_runtime__decide_approval
  - mcp__plugin_cowcode_runtime__follow_run
  - mcp__plugin_cowcode_runtime__get_run
  - AskUserQuestion
disable-model-invocation: true
---

Show or decide pending CowCode approvals.

`$ARGUMENTS` may contain an approval id, the words `approve` or `deny`, and an optional reason.

1. Call `get_session` for the current project (omit `project_dir`) or with an explicit session id if one was provided.
2. If there are no pending approvals, say so and stop. Approvals exist only for sessions created with `approval=ask`.
3. If an explicit approval id and an approve/deny intent are given, call `decide_approval` with `approved=true|false` and the reason.
4. Otherwise use `AskUserQuestion` to choose Approve or Deny for each pending approval, showing the tool name and preview. For Deny, ask for a reason. Call `decide_approval` for each.
5. After deciding, call `follow_run` with the run id and current cursor until done, then summarize the outcome with `get_run`.

If `AskUserQuestion` is unavailable (headless), list the approvals and instruct the user to pass the id with `approve` or `deny`.
