# Triage Radar — submission copy

**Category:** Best app with Atlassian MCP

**Tagline:** The duplicate check your triage is missing, in one tool call.

## What it does

Triage Radar exposes a single MCP tool, `find_duplicate_issues`, that takes a Jira issue
key and returns the issues in that project that most look like it, ranked, with the words
the two issues share. Ask Rovo "is PAY-42 a duplicate of anything?" and it answers with
named issues and a reason, not a guess.

The same engine backs a Jira issue panel, so a human triaging by hand sees the identical
ranking on the issue they are reading.

## Why it is not just an LLM prompt

The score is TF-IDF cosine over the issue text, computed inside the Forge function. No
model call, no embeddings, no external service, no per-request cost, and the same input
always gives the same ranking. Every match carries the shared terms that produced it, so
the agent can explain its answer and a human can check it. Duplicate detection is exactly
the kind of task where "it looked plausible" is the failure mode.

## How it is built

- Forge app, `nodejs22.x` runtime, one scope: `read:jira-work`.
- `rovo:mcp` module exposing the action `find-duplicate-issues` as a tool, plus an
  `action` module with declared inputs (`issueKey`, `limit`) so Rovo knows when to call it.
- `jira:issuePanel` module sharing the same scan engine for the human view.
- `app.rovo` metadata (`tag`, `description`, `keywords`) already in the manifest.
- 17 tests over the engine, the Jira layer and the tool contract; `npm test` needs no
  Atlassian account.
- Open-source `SKILL.md` so the tool can be handed to any MCP-capable agent with the
  guidance it needs to use the score honestly.

## Built with

Forge, Node.js, Rovo MCP module, Jira REST API v3, UI Kit, node:test.

## What's next

- Scan window beyond the 50 most recent issues, with paging.
- Optional "confirm and link as duplicate" action, write-scoped and separate.
- Hybrid scoring: lexical first, embeddings only for the top candidates.
