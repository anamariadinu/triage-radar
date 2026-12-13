# Triage Radar — Codegeist 2026 submission

Form-ready copy. Everything here is in English, as the rules require.

| Field on the form | Value |
| --- | --- |
| Project name | Triage Radar |
| Tagline | The duplicate check your triage is missing, in one tool call. |
| Category | Apps for Software Teams |
| Bonus prize | Best app with Atlassian MCP |
| Demo video (YouTube, public) | https://youtu.be/PY0gyUrleZk |
| Source code (public) | https://github.com/anamariadinu/triage-radar |
| Install link for judges | In the Codegeist submission form on Devpost, and in the "Try it" paragraph of the public project page. It opens the app page on Atlassian with a Get app button. You need an Atlassian account (free, any account) and a Jira Cloud site where you are an admin. |
| Built with | Forge, Node.js 22, Rovo MCP module, Jira REST API v3, UI Kit, node:test |

## What it does

Triage Radar is a Forge app that answers one question well: which issues in this
project already look like this one?

It ships two tools, `find-duplicate-issues` and `link-duplicate-issues`; the first is the one
Rovo calls in the demo, and the second only stages a link for a person to confirm. Give it a
Jira issue key and it
returns the issues in the same project that most resemble it, ranked, each with its
score and the exact words the two issues share. Ask Rovo "find duplicates for DESIGN-8"
and the agent calls the tool and answers with named issues and a reason instead of a
guess.

The same engine backs a Jira issue panel, so a person triaging by hand sees the
identical ranking on the issue they are reading, and a Duplicate Radar project page groups
that ranking across the whole project with the same shared words as evidence.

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
- 93 tests over the engine, the Jira layer, the link rules, the grouping rules and both tool
  contracts. `npm test` needs no Atlassian account and no network.
- An open-source `SKILL.md` so the tool can be handed to any MCP-capable agent with the
  guidance it needs to use the score honestly.

## How the project meets the main technology requirement

The project is built on Atlassian Forge and integrates with Jira. It declares the
`rovo:mcp` module and two `action` modules, so the scan is described to Rovo as a tool with
declared inputs, and the app's own Rovo agent, **Triage Radar Finder**, calls it and answers
from our own JSON. The panel button opens that agent with the question already written, and
`@Triage Radar Finder` reaches it from Rovo chat. The external MCP route, where a third-party
MCP client connects to the app through the Atlassian MCP server, is **not enabled on the demo
site**: the OAuth callback is not accepted there, so we do not claim it works.

It also ships `jira:issuePanel` and `jira:projectPage` modules, so the same engine is
available inside the Jira issue view and as a project-wide grouped view. It is deployed to
the production environment, installed on a Jira Cloud site, and was verified end to end there
before recording the demo.

## What's next

- Learn from which suggestions people actually confirm, and rank by that next time.
- Hybrid scoring: lexical first, embeddings only for the top few candidates.

## Links

- Source code: https://github.com/anamariadinu/triage-radar
- Demo video: https://youtu.be/PY0gyUrleZk
- Install link for judges: in the Codegeist submission form on Devpost (opens the app page on Atlassian with a Get app button; needs an Atlassian account and a Jira Cloud site where you are an admin).
- Judge instructions: `JUDGES.md` in this repository.
