---
name: key
description: Store a BYOK model API key through a local hidden-input helper so it never appears in the chat transcript.
argument-hint: "[provider]"
disable-model-invocation: true
allowed-tools: [Bash, mcp__plugin_cowcode_runtime__get_account]
---

Help the user store a model API key without exposing it in the conversation.

Rules:
- Never ask the user to paste an API key into the chat.
- Never accept an API key as a skill argument or tool argument.
- The key is entered only through the local helper's hidden terminal prompt.

Steps:
1. If `$ARGUMENTS` names a provider, remember it; otherwise ask the user which provider (for example deepseek, anthropic, qwen).
2. Ask the user to run this in a normal terminal (or with the Claude Code `!` command), substituting the provider:
   `bash "${CLAUDE_PLUGIN_ROOT}/scripts/cowcode-key" <provider>`
   Useful variants: `--list`, `--delete <provider>`.
3. If they cannot open a terminal, tell them to run the helper outside Claude Code. Do not offer to type the key in chat.
4. After the helper reports the provider and last4, call `get_account` and confirm the key status (provider and last4 only).
