---
name: account
description: Show the CowCode account plan, included credit, wallet balance, concurrency limit, BYOK key status, and recent usage.
argument-hint: ""
disable-model-invocation: true
allowed-tools: [mcp__plugin_cowcode_runtime__get_account, mcp__plugin_cowcode_runtime__list_model_keys]
---

Show the current account state. Call `get_account` and `list_model_keys`, then summarize:

- subscription plan, status, period end, remaining included credit;
- wallet balance in CNY;
- concurrency limit;
- configured BYOK providers and last4 only (never a key);
- usage this period: runs, tokens, cost, subscription-covered, wallet-charged.

If billing is disabled, say so. If the user has no subscription and the platform key is unavailable, suggest asking the operator to activate a plan or top up the wallet. Never ask the user to paste an API key into the chat; for BYOK use `/cowcode:key`.
