---
name: analytics
description: "Run product data analysis over the workspace: inspect analytics instrumentation, event definitions, dashboards and data files, producing a versioned analytics report under docs/cowcode/product/<workflow-id>/v<N>/."
argument-hint: "<question> [--workspace DIR] [--provider NAME] [--model NAME]"
allowed-tools:
  - mcp__plugin_cowcode_runtime__inspect_workspaces
  - mcp__plugin_cowcode_runtime__start_product_workflow
disable-model-invocation: true
---

Run product data analysis for the question in `$ARGUMENTS`.

## 1. Parse

Extract optional flags: `--workspace DIR`, `--provider NAME`, `--model NAME`. Everything else is the analysis question (for example "分析发布转化漏斗和失败原因"). If the question is empty, ask the user what they want to analyze.

## 2. Workspace preflight

- Use `--workspace DIR` if provided; otherwise call `inspect_workspaces` with `{role:"app"}` without `workspace_dir` and use the returned absolute `dir`.
- Do not require `analytics.md` in the current product docs (resolve `docs/cowcode/product/latest.json`, fallback `docs/cowcode/product/`); if it exists the PM agent uses it as the approved measurement plan. If it does not exist, the analysis will inspect the existing instrumentation and report data gaps.

## 3. Start

Call `start_product_workflow` with:

- `requirement`: the analysis question and any metric definitions or data locations the user mentioned
- `action`: `"analytics"`
- `workspace_dir`: the absolute directory from preflight
- optional `provider`, `model`

If the call reports an invalid path, relay the error and ask whether to correct it.

## 4. Hand off — do not poll

After a successful start, print one short card and stop:

- short id (first 8 characters)
- current stage: 产品数据分析
- 报告会写入 `docs/cowcode/product/<workflow-id>/v<N>/analytics-report.md`（指标、趋势、漏斗、异常、数据缺口、埋点建议）
- if `statusline.configured` is true: 底部状态栏每 2 秒刷新
- if false: 运行 `/cowcode:statusline` 开启；或用 `/cowcode:progress <short-id>` 查看一次快照
- 控制：`/cowcode:pause <id>`、`/cowcode:cancel-workflow <id>`

Reply in the user's language. Do not fabricate progress after the start call.
