---
name: progress
description: "Show a one-shot snapshot of a delivery, product, UX/UI design, or QA workflow. Live progress stays in the Claude Code statusline; this skill never polls."
argument-hint: "[workflow-id]"
allowed-tools:
  - mcp__plugin_cowcode_runtime__get_workflow_board
  - mcp__plugin_cowcode_runtime__list_workflows
disable-model-invocation: true
---

Show a compact, one-shot snapshot of a delivery, product, or UX/UI design workflow.

Resolve the workflow id from `$ARGUMENTS`; if absent, call `list_workflows` and choose the most recent non-terminal workflow (ask if ambiguous).

Call `get_workflow_board` **once**. Do not call `follow_workflow`, do not loop, and do not print any checklist or fenced queue block. Calling this tool also lets the statusline adopt the workflow.

## Format

Render only the stages that have been reached (never preview future stages):

- Stage icons: `✓` done, `◐` active, `❚❚` paused, `✖` failed.
- Design version = `design_revision + 1` (initial design has no suffix; after one revision it is `技术方案 v2`); review round as `专家评审 2/2`.
- For review: completed experts, total experts, and blocker count; if the latest review is `revising`, say `正在按评审意见修订技术方案`.
- For tasks: `任务 3/8`, the running/next task key and title.
- Paused: pause reason plus `/cowcode:resume <id>`.
- Completed: `已完成 · 8/8 任务`.
- Failed/cancelled: error or pause detail.
- For product workflows (`workflow.kind === "product"`): show 需求理解 → 产品方案 → 产品评审 for action `plan` (or 需求验收 / 产品数据分析 for the other actions); include `product_revision` (v2 after one revision), the discovery verdict, product review round/experts/blockers, acceptance verdict with pass/total, and `product_summary.docs_dir` (the versioned docs directory). The board's product artifacts are stripped; use `/cowcode:board <id> --plan` for excerpts.
- For design workflows (`workflow.kind === "design"`): show 设计调研 → 设计方案 → 设计评审; include `ux_revision` (v2 after one revision), component library, targets, page count, whether UI/prototype/Figma assets exist, design review round/experts/blockers, and `design_summary.docs_dir` (the versioned docs directory). The board's UX artifacts and HTML are stripped; use `/cowcode:board <id> --plan` for an excerpt.
- For QA workflows (`workflow.kind === "qa"`): show 测试分析 → 用例设计 → 用例评审 → 测试执行（逐层状态）→ 缺陷修复 → 回归验证 → 测试报告; include `qa_revision`, active layer, case pass/fail counts, open/fixed defects, fix mode/round, and `qa_summary.docs_dir` (the versioned docs directory). When the workflow is paused at `qa_fix_approval`, say "等待确认修复，运行 `/cowcode:resume <id>` 批准" and never imply fixes already ran.
- In `qa_fixing`, also show the defect list (`qa_summary.defects`: severity, id, status, title, covering task_key when present) and fix task statuses (`qa_summary.fix_tasks`: task_key, status, attempts, covered defect ids, last_error); mark open defects without a task_key as not auto-fixable, and failed fix tasks as leaving their defects unresolved.
- If the board includes `task_timings`, rank tasks by `elapsed_seconds` (wall clock, cumulative across every attempt) and show the 3 slowest with title/key, `elapsed`, `active` and `attempts` when attempts > 1 or `suspended_seconds >= 60`. `active_seconds` excludes host suspension; when they differ, explain that the wall clock included host sleep. If `task_timings` is absent, fall back to `timings` (per-run durations). This is the main signal for workflow optimization; keep it to one short line or a small list.
- End with `/cowcode:board <id> --reviews` (findings) or `--design` / `--plan` (full design or product plan) only when relevant.

Example:

```markdown
**专家评审 · 第 2/2 轮** — 2/4 专家完成，17 blocker
✓ 技术方案 v2   ◐ 专家评审
当前：正在按评审意见修订技术方案

详细 findings：`/cowcode:board 089dc02f --reviews`
```

Example for a product workflow:

```markdown
**产品评审 · 第 1/2 轮** — 3/4 专家完成
✓ 需求理解   ✓ 产品方案   ◐ 产品评审
相似功能判断：extend_existing · 产物：`docs/cowcode/product/<workflow-id>/v<N>/`（`latest.json` 指向最新）

详细看板：`/cowcode:board 4f8a2c10`
```

Example for implementation:

```markdown
**任务实现 · 3/8** — 当前 `T2 接口开发`
✓ 技术方案 v2   ✓ 专家评审   ✓ 任务拆解   ◐ 实现
耗时：总 2h14m（活跃 1h58m）· 最慢：T1 数据层 38m（活跃 30m，3 次尝试）、T2 接口开发 12m

详细看板：`/cowcode:board 089dc02f`
```

If the statusline is not enabled, add one short line: `运行 /cowcode:statusline 开启底部实时进度。` Reply in the user's language.
