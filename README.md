# Triage Radar (Forge app)

A Jira issue panel that finds the issues most likely to duplicate or overlap the one you are reading, and shows why.
Everything is computed from the issue text with TF-IDF cosine similarity, so the app needs no AI provider, no API key
and no Forge LLM credits. It stays inside Forge's free monthly usage allowance.

## What it does

1. Reads the current issue (summary, description, labels) through the Jira REST API as the app.
2. Pulls the 50 most recent issues in the same project.
3. Ranks them by deterministic text similarity and shows the top 5 with a score, the shared terms and the status.

## Layout

- `manifest.yml` - Jira issue panel module, one resolver function, scope `read:jira-work`.
- `src/index.js` - resolver `getSimilar`: Jira reads plus ranking.
- `src/lib/similarity.js` - tokenizer, stopwords (English and Romanian), IDF weighting, cosine ranking.
- `src/lib/adf.js` - flattens Atlassian Document Format bodies to plain text.
- `src/frontend/index.jsx` - UI Kit 2 panel.
- `test/` - unit tests for the ranking and the ADF flattening (`npm test`).

## Local checks that need no Atlassian account

```
npm install
npm test          # ranking and ADF unit tests
forge lint        # manifest and source checks
```

`forge deploy` and `forge install` need an Atlassian account, an API scoped token and a Developer Space. They are not run here.

## Notes

- Jira search uses `/rest/api/3/search/jql`; the old `/rest/api/3/search` endpoint has been removed from Jira Cloud.
- No Forge LLM calls: that capability has zero free allowance, so calling it would create a bill.
- `package.json` sets `"type": "module"` so the unit tests can import the same ES modules the app bundles.

## As an MCP tool

`manifest.yml` declares a `rovo:mcp` module whose single tool, `find-duplicate-issues`,
is backed by the same scan engine the panel uses:

```yaml
modules:
  rovo:mcp:
    - key: triage-radar-mcp
      name: Triage Radar MCP
      tools:
        - find-duplicate-issues
```

The tool takes `issueKey` (required) and `limit` (1-10, default 5) and returns the ranked
matches plus a `text` field written for an agent to read out. `SKILL.md` is the
open-source skill file that tells an agent when to call it and how to read the score.

Once deployed and enabled by a site admin under **Apps > Sites > Connected apps**, the
tool is reachable at `https://mcp.atlassian.com/forge/<app-id>` and can be attached to a
custom agent in Rovo Studio.

## Install

See `JUDGES.md`. `npm test` runs everything locally with no Atlassian account.

## Docs

- `JUDGES.md` — how to run and install it
- `SKILL.md` — the tool contract, for agents
- `SUBMISSION.md` — what this is and why it is deterministic
- `DEMO-SCRIPT.md` — the two-minute demo, second by second
