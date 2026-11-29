---
name: deliver
description: "Start a staged delivery workflow: technical design, expert review, task breakdown, then implementation. Supports full-stack, frontend-only, and backend-only projects. Live progress appears in the Claude Code statusline; no polling."
argument-hint: "<requirement> [--combined|--split] [--frontend-only|--backend-only] [--workspace DIR] [--component-path DIR] [--frontend DIR] [--backend DIR] [--frontend-stack TEXT] [--backend-stack TEXT] [--provider NAME] [--model NAME] [--review-rounds N] [--target-tasks N] [--max-tasks N]"
allowed-tools:
  - mcp__plugin_cowcode_runtime__start_workflow
  - mcp__plugin_cowcode_runtime__inspect_workspaces
  - mcp__plugin_cowcode_runtime__locate_component
  - AskUserQuestion
disable-model-invocation: true
---

Start a staged delivery workflow for the requirement in `$ARGUMENTS`:

technical design → automatic expert review of the design → backend/frontend task breakdown → automatic task-by-task implementation.

The design phase does not create delivery tasks. Tasks are generated only after the design review passes.

## 1. Parse

Extract optional flags: `--combined`, `--split`, `--frontend-only`, `--backend-only`, `--workspace DIR`, `--component-path DIR`, `--frontend DIR`, `--backend DIR`, `--frontend-stack TEXT`, `--backend-stack TEXT`, `--provider NAME`, `--model NAME`, `--review-rounds N`, `--target-tasks N`, `--max-tasks N`. Everything else is the requirement. If the requirement is empty, ask the user for it.

## 2. Workspace preflight

### Component-scoped mode (`--frontend-only` / `--backend-only`)

Use this when the requirement targets an existing or new frontend-only or backend-only project.

- The two flags are mutually exclusive and imply `combined`. Reject them when combined with `--split`, `--frontend`, or `--backend`.
- Resolve the workspace:
  - Use `--workspace DIR` if provided; otherwise call `locate_component` with the chosen component and the current Claude Code project directory.
  - If `selected` is returned, the workspace is `selected.repo_root ?? selected.dir`; the component path is `--component-path DIR` if provided, otherwise `selected.component_path`.
  - If `selected` is null but `candidates` exist, use `AskUserQuestion` to let the user pick one, then use that candidate's `repo_root`/`component_path`.
  - If nothing is found, use the current project directory as the workspace and leave the component path empty.
- Call `inspect_workspaces` on the resolved workspace. If it is greenfield, ask the technology-stack question only for the selected component (do not ask about layout or the other side). Existing repositories skip setup questions.
- Continue to Start with `mode: "combined"`, one `app` workspace, `config.component`, `config.component_path`, and `config.stack` containing only the selected side.

### Full-stack mode

Resolve candidate workspaces from the flags:

- **Combined** (recommended for a monorepo/single project): use `--workspace DIR` if provided, otherwise the current Claude Code project directory.
- **Split**: use `--frontend DIR` and `--backend DIR`. If either is missing, ask for it. They must be distinct absolute directories.

These layout and stack questions apply only when neither `--frontend-only` nor `--backend-only` was given.

Always call `inspect_workspaces` with the candidate workspaces before asking setup questions. When using the current Claude Code project directory, pass `{role:"app"}` without `workspace_dir`; the tool resolves it and returns the absolute `dir` to reuse in `start_workflow`. It reports `kind` (`missing`, `empty`, `unborn`, `baseline`, `existing`, `remote`) and `greenfield` per workspace. If it fails (for example a non-empty non-git directory), relay the message and ask for a corrected path. Never invent paths; the user can select Other and type an absolute path.

Only when no layout flag was given and the current project directory is greenfield, ask the layout once with `AskUserQuestion`:

- 同一项目目录（单工作区，推荐）
- 前后端两个兄弟目录（两个工作区）

If the user chooses split, collect the missing frontend/backend absolute directories and call `inspect_workspaces` again. Existing repositories keep the silent combined default.

Ask about the technology stack only for greenfield local workspaces, and only for sides not already provided through `--frontend-stack` / `--backend-stack`. Skip existing repositories and `repo_url` workspaces.

- Frontend choices: React + TypeScript + Vite / Next.js / Vue 3 + TypeScript + Vite / 由设计决定
- Backend choices: Go / Node.js + TypeScript / Python + FastAPI / 由设计决定

Combined: ask frontend and backend in the same `AskUserQuestion` call. Split: ask only the greenfield component(s). Never ask setup questions for an existing repository; the design phase inspects existing code.

## 3. Start

Call `start_workflow` with:

- `requirement`
- `mode`: `combined` or `split`
- `workspaces`: combined `[{role:"app", workspace_dir: <dir returned by inspect_workspaces>}]`; split `[{role:"frontend", workspace_dir}, {role:"backend", workspace_dir}]`
- optional `provider`, `model`
- `config.stack` when the user selected a stack: `{frontend, backend}`, concrete selections only; omit "由设计决定" sides and omit `stack` entirely when neither side was chosen
- `config.component` / `config.component_path` in component-scoped mode (`frontend` or `backend`, plus the workspace-relative path when known)
- `config.review_rounds` if provided (1–3; default 2)
- `config.target_tasks` / `config.max_tasks` if provided (defaults 8/12 combined, 10/14 split, 6/10 component-scoped; vertical slices are preferred)

If the call reports that a path is invalid, relay the error and ask whether to correct the path.

If the workspace contains `docs/cowcode/product/latest.json` (or legacy `docs/cowcode/product/prd.md`), mention that the design phase will read the PRD, business flows, prototype and acceptance criteria as a binding product baseline. This is how a `/cowcode:product` plan feeds technical delivery. If `docs/cowcode/ux/latest.json` exists (or legacy `docs/cowcode/ux/handoff.md`) from `/cowcode:design`, mention that the technical design and frontend tasks will read the UX handoff, tokens, components, page tree, states and prototype as binding UI specifications.

## 4. Hand off to the statusline — do not poll

The workflow runs for minutes. **Never call `follow_workflow`, `get_workflow_board`, or `get_workflow` in a loop**, and never print a vertical queue/checklist. The Claude Code statusline reads the runtime directly and refreshes in place without model turns.

After `start_workflow` succeeds, print one short card and stop:

- Use the short id (first 8 characters) and the returned mode.
- Show only the current stage (the design just started). Do not list future stages.
- Mention that a validated design is written to `docs/cowcode/design/<workflow-id>/v<N>/design.md` in the workspace (with a `docs/cowcode/design/latest.json` pointer) and updated on each revision.
- If `statusline.configured` is true, say the bottom statusline updates live.
- If `statusline.configured` is false, tell the user to run `/cowcode:statusline` once to enable it, or `/cowcode:progress <short-id>` for a one-shot snapshot.
- Mention `/cowcode:pause <id>`, `/cowcode:cancel-workflow <id>` as controls.

Example when the statusline is enabled:

```markdown
已启动工作流 `089dc02f`（单工作区 · 评审 2 轮）
当前：生成技术方案
底部状态栏每 2 秒刷新实时进度。
```

Example when it is not enabled:

```markdown
已启动工作流 `089dc02f`（单工作区 · 评审 2 轮）
当前：生成技术方案
运行 `/cowcode:statusline` 可开启底部实时进度；或用 `/cowcode:progress 089dc02f` 查看一次快照。
```

Reply in the user's language. Do not fabricate progress after the start call. If the user later asks to wait until completion, that is an explicit request and may use the MCP wait tool once; routine progress stays in the statusline.
