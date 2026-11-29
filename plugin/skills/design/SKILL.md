---
name: design
description: "Start a UX/UI design workflow: parse a PRD, plan the page tree and user flows, build the design system/tokens/components, generate high-fidelity UI mockups, an interactive prototype, page states, design review and developer handoff, plus an importable Figma plugin for editable assets."
argument-hint: "<design brief> [--workspace DIR] [--component-library own|antd|vant|custom|none] [--targets web,tablet,mobile,miniapp] [--figma URL] [--prd PATH] [--design-stack TEXT] [--provider NAME] [--model NAME] [--review-rounds N]"
allowed-tools:
  - Read
  - AskUserQuestion
  - mcp__plugin_cowcode_runtime__inspect_workspaces
  - mcp__plugin_cowcode_runtime__start_design_workflow
disable-model-invocation: true
---

Start a UX/UI design workflow for `$ARGUMENTS`.

The workflow reads the current PRD (resolved via `docs/cowcode/product/latest.json`, fallback `docs/cowcode/product/prd.md`) and existing design specs, then produces `docs/cowcode/ux/<workflow-id>/v<N>/`: page tree, user flows, Design System/tokens, component library, UI mockups, interactive prototype, page states, design review, developer handoff, and an importable Figma plugin (`figma/manifest.json` + `code.js`). A `docs/cowcode/ux/latest.json` pointer records the current version.

## 1. Parse

Extract optional flags: `--workspace DIR`, `--component-library own|antd|vant|custom|none`, `--targets web,tablet,mobile,miniapp`, `--figma URL`, `--prd PATH`, `--design-stack TEXT`, `--provider NAME`, `--model NAME`, `--review-rounds N`（1–3）. Everything else is the design brief. If the brief and the PRD are both missing, ask for the brief.

## 2. Workspace and PRD preflight

- Use `--workspace DIR` if provided; otherwise call `inspect_workspaces` with `{role:"app"}` without `workspace_dir` and use the returned absolute `dir`.
- If the tool fails, relay the message and ask for a corrected absolute path.
- Read the current PRD: resolve `docs/cowcode/product/latest.json` and use its `docs_dir` (fallback `docs/cowcode/product/`), or use the `--prd` path. If it does not exist, continue with the design brief and mention that the PRD was not found.
- Do not ask layout or technology-stack questions; the design workflow uses one app workspace. For an existing project, the discovery stage reads its Tailwind/CSS/theme/components and reuses them.

## 3. Ask the binding design choices

If the flags do not already provide them, ask once with `AskUserQuestion`:

1. **组件库**: 自有组件库 / Ant Design / Vant / 自定义设计系统 / 不使用组件库。
2. **多端适配**（multi-select）: Web 桌面 / 平板 / 移动 H5 / 小程序。Every selected target must be covered by the design.
3. **Figma**:
   - 只生成可导入 Figma 的插件资产（推荐，无需 token）；
   - 复用现有 Figma 文件（选择后请在下一条消息提供 file/design URL；运行时需要设置 `FIGMA_TOKEN`）；
   - 不接入 Figma。

If the user chooses to reuse an existing Figma file but no `--figma` URL was provided, ask for the URL and stop this turn. Do not guess a URL.

The design stack is optional; use `--design-stack` or let the discovery detect the existing stack.

## 4. Start

Call `start_design_workflow` with:

- `requirement`: the design brief; if the user only references the PRD, use “根据 docs/cowcode/product/latest.json 指向的当前 PRD 完成 UX/UI 设计”
- `workspace_dir`: the absolute directory from preflight
- `component_library` and `targets` from the choices (targets as an array)
- `figma_url` when provided (the runtime reads it only if `FIGMA_TOKEN` is configured)
- `prd_path` when provided
- `design_stack` when provided
- optional `provider`, `model`, `review_rounds`

If the call reports an invalid path or configuration, relay the error and ask whether to correct it.

## 5. Hand off — do not poll

The workflow runs for minutes. **Never poll** with `follow_workflow` or `get_workflow_board` in a loop. The Claude Code statusline renders progress in place.

After a successful start, print one short card and stop:

- short id (first 8 characters)
- current stage: 设计调研
- 产物：`docs/cowcode/ux/<workflow-id>/v<N>/`（页面树、用户流程、Design System/tokens、组件库、UI 稿、交互原型、页面状态、设计评审、开发交接），`docs/cowcode/ux/latest.json` 指向当前版本
- Figma：`docs/cowcode/ux/<workflow-id>/v<N>/figma/manifest.json` 可在 Figma → Plugins → Development → Import plugin from manifest 导入，运行后生成可编辑图层/组件/Auto Layout/样式
- if `statusline.configured` is true: 底部状态栏每 2 秒刷新
- if false: 运行 `/cowcode:statusline` 开启；或用 `/cowcode:progress <short-id>` 查看一次快照
- 设计评审通过后可继续 `/cowcode:deliver <需求>`；技术方案会通过 `docs/cowcode/ux/latest.json` 读取当前版本的 handoff、tokens、页面树和原型
- 控制：`/cowcode:pause <id>`、`/cowcode:cancel-workflow <id>`

Reply in the user's language. Do not fabricate progress after the start call.
