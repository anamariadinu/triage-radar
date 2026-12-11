# Triage Radar — Codegeist 2026 submission

Form-ready copy. Everything here is in English, as the rules require.

| Field on the form | Value |
| --- | --- |
| Project name | Triage Radar |
| Tagline | The duplicate check your triage is missing, in one tool call. |
| Category | Apps for Software Teams |
| Bonus prize | Best app with Atlassian MCP |
| Demo video (YouTube, public) | https://youtu.be/UA9vyWDmCv0 |
| Source code (public) | https://github.com/anamariadinu/triage-radar |
| Install link for judges | (installation link: see the Devpost submission page) |
| Built with | Forge, Node.js 22, Rovo MCP module, Jira REST API v3, UI Kit, node:test |

## What it does

Triage Radar is a Forge app that answers one question well: which issues in this
project already look like this one?

It exposes a single MCP tool, `find-duplicate-issues`. Give it a Jira issue key and it
returns the issues in the same project that most resemble it, ranked, each with its
score and the exact words the two issues share. Ask Rovo "find duplicates for DESIGN-8"
and the agent calls the tool and answers with named issues and a reason instead of a
guess.

The same engine backs a Jira issue panel, so a person triaging by hand sees the
identical ranking on the issue they are reading.

Real output from the demo project, untouched:

```json
{
  "issueKey": "DESIGN-8",
  "projectKey": "DESIGN",
  "scanned": 8,
  "matches": [
    { "key": "DESIGN-9", "score": 50, "status": "To Do" },
    { "key": "DESIGN-1", "score": 30 },
    { "key": "DESIGN-5", "score": 20 },
    { "key": "DESIGN-7", "score": 17 },
    { "key": "DESIGN-6", "score": 17 }
  ]
}
```

The ranking separates: one clear candidate at 50, then a long tail. A tool that says
"these are all duplicates" is useless in triage, so the score and the shared words are
part of the answer, not a hidden detail.

## Why it is not just an LLM prompt

The score is TF-IDF cosine similarity over the issue text, computed inside the Forge
function. No model call, no embeddings, no external service, no per-request cost, and
the same input always gives the same ranking.

Every match carries the shared terms that produced it (`sharedTerms` in the JSON), so
the agent can explain its answer and a human can check it in two seconds. Duplicate
detection is exactly the kind of task where "it looked plausible" is the failure mode.

## How it is built

- Forge app, `nodejs22.x` runtime, two scopes: `read:jira-work` and `write:jira-work`.
- `rovo:mcp` module exposing the action `find-duplicate-issues` as an MCP tool, plus an
  `action` module with declared inputs (`issueKey`, `limit`) so Rovo knows when to call
  it and what to pass.
- `jira:issuePanel` module sharing the same scan engine for the human view.
- `app.rovo` metadata (`tag`, `description`, `keywords`) in the manifest.
- 31 tests over the engine, the Jira layer, the link rules and both tool contracts. `npm test` needs no
  Atlassian account and no network.
- An open-source `SKILL.md` so the tool can be handed to any MCP-capable agent with the
  guidance it needs to use the score honestly.

## How the project meets the main technology requirement

The project is built on Atlassian Forge and integrates with Jira. It declares the
`rovo:mcp` module, so the duplicate scan is exposed as a tool through the Atlassian MCP
server and can be called by Rovo and by any MCP-capable client. It also ships a
`jira:issuePanel` module, so the same capability is available inside the Jira issue
view. It is deployed to the production environment, installed on a Jira Cloud site, and was
verified end to end in a Rovo agent chat before recording the demo.

## What's next

- Scan window beyond the 50 most recent issues, with paging.
- Learn from which suggestions people actually confirm, and rank by that next time.
- Hybrid scoring: lexical first, embeddings only for the top few candidates.

## Links

- Source code: https://github.com/anamariadinu/triage-radar
- Demo video: https://youtu.be/UA9vyWDmCv0
- Install link for judges: (installation link: see the Devpost submission page)
- Judge instructions: `JUDGES.md` in this repository.
