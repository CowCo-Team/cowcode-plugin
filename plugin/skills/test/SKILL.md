---
name: test
description: "Start a QA/testing workflow: analyze the PRD, design test cases with expert review, execute functional/integration/e2e/performance tests, localize defects, optionally let a coding agent fix them, regress, and write a test report."
argument-hint: "<testing requirement> [--workspace DIR] [--prd PATH] [--fix-mode ask|auto|off] [--max-fix-rounds N] [--layers functional,integration,e2e,performance] [--performance-tool auto|k6|repo] [--provider NAME] [--model NAME] [--review-rounds N]"
allowed-tools:
  - Read
  - AskUserQuestion
  - mcp__plugin_cowcode_runtime__inspect_workspaces
  - mcp__plugin_cowcode_runtime__start_qa_workflow
disable-model-invocation: true
---

Start a QA/testing workflow for `$ARGUMENTS`.

The workflow reads the current PRD (resolved via `docs/cowcode/product/latest.json`, fallback `docs/cowcode/product/prd.md`), designs and expert-reviews test cases, then executes functional → integration → e2e → performance layers with real automated tests in the sandbox. Failed cases become defects; with approval the Coding Agent fixes them and the workflow re-runs regression. Artifacts go to `docs/cowcode/qa/<workflow-id>/v<N>/` with a `docs/cowcode/qa/latest.json` pointer.

## 1. Parse

Extract optional flags: `--workspace DIR`, `--prd PATH`, `--fix-mode ask|auto|off`, `--max-fix-rounds N`（1–3）, `--layers functional,integration,e2e,performance`（comma-separated）, `--performance-tool auto|k6|repo`, `--provider NAME`, `--model NAME`, `--review-rounds N`（1–3）. Everything else is the testing requirement.

## 2. Workspace and PRD preflight

- Use `--workspace DIR` if provided; otherwise call `inspect_workspaces` with `{role:"app"}` without `workspace_dir` and use the returned absolute `dir`.
- If the tool fails, relay the message and ask for a corrected absolute path.
- Read the current PRD: resolve `docs/cowcode/product/latest.json` and use its `docs_dir` (fallback `docs/cowcode/product/`), or use the `--prd` path. If it does not exist, continue with the testing requirement and mention that the PRD was not found.
- The workflow uses one app workspace. The project should already contain an implementation to test.

## 3. Ask the fix policy if missing

If `--fix-mode` was not provided, ask once with `AskUserQuestion`:

1. **缺陷修复策略**
   - `ask`（推荐）：测试完成后暂停，列出缺陷，确认后再让 Coding Agent 自动修复并复测；
   - `auto`：发现缺陷后自动修复并复测；
   - `off`：只生成测试报告，不自动修复。

Do not ask about layers or performance tooling unless the user explicitly wants to change the defaults: all four layers are enabled, and performance reuses repo tooling or generates k6.

## 4. Start

Call `start_qa_workflow` with:

- `requirement`: the testing requirement
- `workspace_dir`: the absolute directory from preflight
- `prd_path` when provided
- `fix_mode` from the choice or `--fix-mode`
- optional `max_fix_rounds`, `layers`, `performance_tool`, `provider`, `model`, `review_rounds`

If the call reports an invalid path or configuration, relay the error and ask whether to correct it.

## 5. Hand off — do not poll

The workflow runs for minutes. **Never poll** with `follow_workflow` or `get_workflow_board` in a loop. The Claude Code statusline renders progress in place.

After a successful start, print one short card and stop:

- short id (first 8 characters)
- current stage: 测试分析
- pipeline: 测试分析 → 用例设计 → 用例评审 → 测试执行（功能/集成/E2E/性能）→ 缺陷修复 → 回归验证 → 测试报告
- 产物：`docs/cowcode/qa/<workflow-id>/v<N>/{test-analysis,test-plan,test-cases,automation-plan,performance-plan,execution-report,defects,regression-report,test-report}.md`
- fix mode: `ask` 时测试完成后会暂停在“等待确认修复”；用 `/cowcode:resume <id>` 批准自动修复
- if `statusline.configured` is true: 底部状态栏每 2 秒刷新
- if false: 运行 `/cowcode:statusline` 开启；或用 `/cowcode:progress <short-id>` 查看一次快照
- 控制：`/cowcode:pause <id>`、`/cowcode:resume <id>`、`/cowcode:cancel-workflow <id>`

Reply in the user's language. Do not fabricate progress after the start call.
