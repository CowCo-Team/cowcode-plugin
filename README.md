# CowCode Claude Code plugin

Delegate coding sessions, staged delivery workflows (tech design → expert review
→ task breakdown → implementation), product planning, UX/UI design and QA
testing to a CowCode runtime, directly from Claude Code.

## Requirements

- Claude Code with plugin support, Node.js 22+
- A CowCode runtime: either a remote server you were given access to, or a
  local runtime installed on this machine (`/cowcode:setup` downloads it for
  you after asking).

## Install

```bash
claude plugin marketplace add CowCo-Team/cowcode-plugin
claude plugin install cowcode@cowcode
```

## Configure

Set these in your Claude Code environment (`~/.claude/settings.json` → `env`):

- `COWCODE_SERVER` — runtime URL, default `http://127.0.0.1:8080`
- `COWCODE_TOKEN` — platform-issued `cc_` access token

Then run `/cowcode:setup` once: it detects the runtime, and if none is running
offers to install the local runtime binary (checksum-verified download from the
official release). When you are ready, try:

```text
/cowcode:task 给用户列表加分页和测试
/cowcode:deliver 加一个带前后端的订单功能
```
