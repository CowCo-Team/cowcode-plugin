---
name: product
description: "Start a product-manager workflow: inspect the existing product, detect similar features, analyze impact, generate a PRD with business flows, prototype, acceptance criteria and analytics plan, then review it."
argument-hint: "<requirement> [--workspace DIR] [--provider NAME] [--model NAME] [--review-rounds N]"
allowed-tools:
  - mcp__plugin_cowcode_runtime__inspect_workspaces
  - mcp__plugin_cowcode_runtime__start_product_workflow
disable-model-invocation: true
---

Start a product-manager workflow for the requirement in `$ARGUMENTS`:

需求理解（读现有产品、查相似功能、分析影响范围）→ 生成产品方案（PRD / 业务流程 / 原型 / 验收标准 / 指标埋点）→ 产品专家评审 → 自动修订 → 完成。

## 1. Parse

Extract optional flags: `--workspace DIR`, `--provider NAME`, `--model NAME`, `--review-rounds N`（1–3）. Everything else is the requirement. If the requirement is empty, ask the user for it.

## 2. Workspace preflight

- Use `--workspace DIR` if provided; otherwise call `inspect_workspaces` with `{role:"app"}` without `workspace_dir` and use the returned absolute `dir`.
- If the tool fails (for example a non-empty non-git directory), relay the message and ask for a corrected absolute path.
- Do **not** ask layout or technology-stack questions. The product workflow always uses one `app` workspace and supports both existing repositories and greenfield directories.

## 3. Start

Call `start_product_workflow` with:

- `requirement`
- `action`: `"plan"`
- `workspace_dir`: the absolute directory from preflight
- optional `provider`, `model`, and `review_rounds`

If the call reports an invalid path or configuration, relay the error and ask whether to correct it.

## 4. Hand off — do not poll

The workflow runs for minutes. **Never poll** with `follow_workflow` or `get_workflow_board` in a loop. The Claude Code statusline renders progress in place.

After a successful start, print one short card and stop:

- short id (first 8 characters)
- current stage: 理解现有产品
- 产物会写入 workspace 的 `docs/cowcode/product/<workflow-id>/v<N>/`：`prd.md`、`flows.md`、`prototype.md`、`prototype/index.html`、`acceptance.md`、`analytics.md`；`docs/cowcode/product/latest.json` 指向当前版本
- 说明工作流会自动判断是否有相似功能、给出影响范围，并经过产品专家评审和自动修订
- if `statusline.configured` is true: 底部状态栏每 2 秒刷新
- if false: 运行 `/cowcode:statusline` 开启；或用 `/cowcode:progress <short-id>` 查看一次快照
- 完成后可继续 `/cowcode:deliver <需求>` 进入技术交付（技术方案会读取 PRD 作为产品基线）；`/cowcode:accept` 做需求验收，`/cowcode:analytics` 做产品数据分析
- 控制：`/cowcode:pause <id>`、`/cowcode:cancel-workflow <id>`

Example:

```markdown
已启动产品工作流 `4f8a2c10`（单工作区 · 评审 2 轮）
当前：理解现有产品（查相似功能、分析影响范围）
产物将写入 `docs/cowcode/product/<workflow-id>/v<N>/`（`latest.json` 指向最新版本），完成后可继续 `/cowcode:deliver` 进入技术交付。
底部状态栏每 2 秒刷新实时进度。
```

Reply in the user's language. Do not fabricate progress after the start call.
