---
name: setup
description: "Install and start the local CowCode runtime on this machine when none is reachable. Asks for confirmation before downloading the release binary."
argument-hint: "[--yes]"
allowed-tools:
  - AskUserQuestion
  - mcp__plugin_cowcode_runtime__runtime_info
  - mcp__plugin_cowcode_runtime__local_runtime
disable-model-invocation: true
---

Make sure the CowCode runtime is reachable for this project.

## 1. Inspect

Call `runtime_info`.

- If `local_runtime` is present and `local_runtime.loopback` is false, the configured `COWCODE_SERVER` points at a **remote** runtime that is unreachable. Explain that only the server operator can fix it and stop (no local install applies).
- If `runtime.connected` is true **and** `local_runtime.update_available` is false, report `runtime.mode`/`runtime.version` and stop.
- If `runtime.connected` is true **and** `local_runtime.update_available` is true, tell the user `latest_version` is available (installed: `binary_version`) and go to section 3 (upgrade question), then restart the runtime if they accept.

## 2. Status

Call `local_runtime` with `action=status` and summarize: server URL, whether the runtime is running, whether the binary is installed (and its version), and whether an update is available.

## 3. Confirm before downloading

If the binary is not installed (`binary_present` false) and `$ARGUMENTS` does not contain `--yes`, ask the user with AskUserQuestion before downloading:

- Question: 本地 runtime 未安装,是否从官方 release 下载 CowCode runtime(约 30MB)并安装到 `binary_path`?
- Options: "下载并安装(推荐)" / "取消"

If the user declines, explain alternatives: point `COWCODE_SERVER`/`COWCODE_TOKEN` at an existing (remote or already running) runtime, then stop.

If a binary is already installed but the runtime is not running, skip the download and continue to start (no confirmation needed for starting an already-installed binary).

If `update_available` is true, a newer runtime release exists (`latest_version` newer than `binary_version`): tell the user the new version and ask whether to upgrade now; on confirmation call `local_runtime` with `action=install` and `force: true`, then `action=start`. If the user declines, start the existing binary and mention the update again next time.

## 4. Install and start

- Call `local_runtime` with `action=install` (`force: true` when the user asked to upgrade or re-download).
- Call `local_runtime` with `action=start`.

If `start` fails with an error about `PLATFORM_URL`, explain the required configuration:

- `PLATFORM_URL`(计费准入与鉴权,必填)、`PLATFORM_SERVICE_TOKEN`、`API_TOKEN`(平台签发的 cc_ token)
- 模型凭证(如 `DEEPSEEK_API_KEY` / `ANTHROPIC_AUTH_TOKEN`)
- 写入 `~/.cowcode/runtime.env`(KEY=VALUE,每行一个)或 Claude Code 启动环境;然后重新执行本命令。

Report the log path (`~/.cowcode/logs/runtime.log`) for troubleshooting.

## 5. Verify

Call `runtime_info` again and confirm `runtime.connected` is true; report mode/version. Remind the user that the plugin authenticates with `COWCODE_TOKEN` — it must equal the runtime's `API_TOKEN` (platform `cc_` token) and Claude Code must be restarted after changing it.
