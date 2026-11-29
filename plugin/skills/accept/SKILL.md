---
name: accept
description: "Run product acceptance: verify an implemented workspace against the approved PRD and acceptance checklist, producing a versioned acceptance report under docs/cowcode/product/<workflow-id>/v<N>/."
argument-hint: "[context] [--workspace DIR] [--provider NAME] [--model NAME]"
allowed-tools:
  - Read
  - mcp__plugin_cowcode_runtime__inspect_workspaces
  - mcp__plugin_cowcode_runtime__start_product_workflow
disable-model-invocation: true
---

Run product acceptance for `$ARGUMENTS`.

## 1. Parse

Extract optional flags: `--workspace DIR`, `--provider NAME`, `--model NAME`. Everything else is supplemental acceptance context (for example which release or build to check). If no context is given, use "按 PRD 验收当前实现".

## 2. Workspace preflight

- Use `--workspace DIR` if provided; otherwise call `inspect_workspaces` with `{role:"app"}` without `workspace_dir` and use the returned absolute `dir`.
- Read `<workspace>/docs/cowcode/product/latest.json` and use its `docs_dir` field to read `acceptance.md` and `prd.md` using absolute paths. If the pointer is missing, fall back to `<workspace>/docs/cowcode/product/`.
- If either file is missing, stop and tell the user to run `/cowcode:product` first to generate the product docs (or pass the correct `--workspace`). Do not start an acceptance workflow without a checklist.

## 3. Start

Call `start_product_workflow` with:

- `requirement`: the acceptance context plus any explicit focus areas
- `action`: `"accept"`
- `workspace_dir`: the absolute directory from preflight
- optional `provider`, `model`

If the call reports an invalid path, relay the error and ask whether to correct it.

## 4. Hand off — do not poll

After a successful start, print one short card and stop:

- short id (first 8 characters)
- current stage: 需求验收
- 报告会写入 `docs/cowcode/product/<workflow-id>/v<N>/acceptance-report.md`（每条验收标准带有 pass/fail/not_verifiable 和证据）
- acceptance verdict `pass` / `partial` / `fail` / `not_verifiable` 会在状态栏和看板中显示
- if `statusline.configured` is true: 底部状态栏每 2 秒刷新
- if false: 运行 `/cowcode:statusline` 开启；或用 `/cowcode:progress <short-id>` 查看一次快照
- 控制：`/cowcode:pause <id>`、`/cowcode:cancel-workflow <id>`

Reply in the user's language. Do not fabricate progress after the start call.
