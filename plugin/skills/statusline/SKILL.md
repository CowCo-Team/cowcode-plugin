---
name: statusline
description: "Enable, inspect, or disable the Claude Code statusline that shows live delivery, product, UX/UI design, and QA workflow progress (design, expert review, task breakdown, implementation; product discovery, PRD, product review, acceptance, analytics; design research, design plan, UI/prototype, design review; QA analysis, case design/review, test execution, defect fixes, regression, test report)."
argument-hint: "[--remove]"
allowed-tools:
  - mcp__plugin_cowcode_runtime__configure_statusline
  - AskUserQuestion
disable-model-invocation: true
---

Configure the live workflow statusline. It renders progress in place at the bottom of Claude Code; no polling, no repeated MCP calls.

## Disable

If `$ARGUMENTS` contains `--remove` or `--disable`:

1. Call `configure_statusline` with `action: "disable"`.
2. If the result has `conflict: true`, stop and explain that the configured statusline is managed by another tool; do not edit `settings.json` manually.
3. Otherwise report that it was removed, and mention the backup path if one is returned.

## Enable

1. Call `configure_statusline` with `action: "status"`.
2. If `configured` is true and `ours` is false, another statusline is configured. Show its command and use `AskUserQuestion`:
   - "替换现有 statusline（会备份 settings.json）"
   - "保留现有 statusline"
   If the user keeps it, stop. If they choose replace, call `action: "enable"` with `force_hash` set to the returned `command_hash`.
3. Otherwise call `configure_statusline` with `action: "enable"`.
4. If the enable call returns `conflict: true` (for example, the file changed between calls), show the new command and ask again before using its `command_hash`.
5. Report:
   - Enabled and the refresh interval (2 seconds by default).
   - It shows the current stage only: design, then expert review, then task breakdown, then implementation; completed stages stay checked.
   - Settings path and backup path.
   - Any `warnings` (for example, project-level settings overriding the user-level statusline).
   - If it does not appear immediately, restart Claude Code once.

## Rules

- Never edit `~/.claude/settings.json` directly; only use `configure_statusline`.
- Never enable or replace a statusline without the user invoking this skill.
- Existing workflows started before the statusline was enabled are adopted after one `/cowcode:progress <id>` call.
- Reply in the user's language.

Example confirmation:

```markdown
底部状态栏已启用，每 2 秒刷新：
**专家评审 第 2/2 轮 · 2/4 专家 · 1 blocker**
✓ 技术方案 v1   ◐ 专家评审

设置：`~/.claude/settings.json`（已备份）
```
