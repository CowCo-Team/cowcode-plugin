---
name: board
description: "Show the staged workflow stage, expert review findings, and delivery, product, UX/UI design, or QA workflow status."
argument-hint: "[workflow-id] [--design] [--plan] [--reviews]"
allowed-tools:
  - mcp__plugin_cowcode_runtime__get_workflow_board
  - mcp__plugin_cowcode_runtime__get_workflow
  - mcp__plugin_cowcode_runtime__list_workflows
disable-model-invocation: true
---

Show the workflow board (delivery, product, UX/UI design, or QA).

If `$ARGUMENTS` contains a workflow id, use it. Otherwise call `list_workflows` with `status` empty and pick the most recent workflow that is not completed/cancelled/failed; if several are active, ask which one.

Call `get_workflow_board` for the chosen id. Report:

- workflow id, kind (delivery/product/design), stage/status, mode (combined/split), design/product/UX revision, current review round, pause reason/detail, error
- for delivery: frontend and backend tasks separately, each with key, title, status, dependencies, linked run id, and last error; counts and the next ready task
- for product: the `product_summary` fields — action (plan/accept/analytics), discovery verdict, plan revision, acceptance verdict and pass/total, analytics availability — plus `product_summary.docs_dir` (the versioned docs directory)
- for design: the `design_summary` fields — phase, UX revision, component library, targets, page count, plan/build availability, Figma source status, Figma assets — plus `design_summary.docs_dir` (the versioned docs directory)
- for QA: the `qa_summary` fields — stage, revision, active layer, per-layer pass/fail counts, case counts, open/fixed defects, fix mode/round, fix approval pending, gate reuse (`gate_run_id`, `gate_reused_layers`) — plus `qa_summary.docs_dir` (the versioned docs directory). If `fix_approval_pending` is true, tell the user to run `/cowcode:resume <id>` to approve automatic fixes
- for QA in `qa_fixing`: also list `qa_summary.defects` (severity, id, status, title, covering task_key) and `qa_summary.fix_tasks` (task_key, status, attempts, covered defect ids, last error); mark defects without a task_key as not auto-fixable, and failed fix tasks as leaving their defects unresolved
- review rounds with status, expert verdicts, carried-forward experts, and findings grouped by severity (blocker first)
- workspace/session ids

If `--design` is present and the workflow is delivery, also call `get_workflow` and show the technical design Markdown (bounded).
If `--plan` is present and the workflow is product, also call `get_workflow` and show the PRD / acceptance / analytics report excerpt (bounded). The board intentionally omits the full product artifacts.
If `--plan` is present and the workflow is design, also call `get_workflow` and show a bounded UX handoff/page-tree/design-review excerpt. The board intentionally omits the full UX artifacts and HTML.
If `--reviews` is present, include the full review findings and summaries.

Do not dump raw JSON. End with the relevant controls: `/cowcode:pause`, `/cowcode:resume`, `/cowcode:cancel-workflow`.
