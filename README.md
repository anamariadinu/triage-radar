# Triage Radar

A Forge app for Jira Cloud that answers one question: **which issues in this project already look like this one?**

It exposes two MCP tools through the Atlassian MCP server, so Rovo or any MCP-capable client can call them: `find-duplicate-issues` ranks the issues that look like this one, and `link-duplicate-issues` stages a duplicate link. A Jira issue panel shows the same ranking to a person, and the panel is the only place a link is written.

The score is TF-IDF cosine similarity computed inside the Forge function. No model call, no embeddings, no external service, no per-request cost. The same input always gives the same ranking, and every match carries the terms that produced it.

```json
{
  "issueKey": "DESIGN-8",
  "projectKey": "DESIGN",
  "scanned": 8,
  "matches": [
    { "key": "DESIGN-9", "score": 50, "status": "To Do" },
    { "key": "DESIGN-1", "score": 30 },
    { "key": "DESIGN-5", "score": 20 }
  ]
}
```

## Run the tests

No Atlassian account, no network, no Forge CLI:

```
npm install
npm test
```

31 tests cover the similarity engine, the Jira read layer (against a fake Jira), the link rules and the shape of both tool results.

## Deploy and install

Needs an Atlassian account and the Forge CLI:

```
forge deploy --environment production
forge install --site <your-site>.atlassian.net --product jira --environment production
```

The app asks for `read:jira-work` and `write:jira-work`. The scan never writes. The only write is a duplicate link, and only when a person presses the confirm button in the issue panel.

## Linking as a duplicate

`link-duplicate-issues` never writes. It checks that the two issues are in the same project and that the pair is one the scan itself ranked, then returns the score, the shared words and the one place a person can confirm: the Triage Radar panel. In the panel, "Link as duplicate" turns into a confirm/cancel pair, and the resolver links the pair through `POST /rest/api/3/issueLink` with the site's own duplicate link type. An agent cannot link anything on its own.

## Layout

- `manifest.yml` - `rovo:mcp` module with both tools, two `action` modules with declared inputs, `jira:issuePanel` module, two scopes.
- `src/lib/similarity.js` - tokenizer, stopwords, IDF weighting, cosine ranking.
- `src/lib/adf.js` - flattens Atlassian Document Format bodies to plain text.
- `src/lib/scan.js` - the scan engine over Jira issues.
- `src/lib/link.js` - duplicate link rules: validation, the ranked-pair guard, the Jira link payload.
- `src/lib/tool.js` - shapes both tool results for an agent: text summary plus structured fields.
- `src/frontend/index.jsx` - UI Kit 2 issue panel.
- `test/` - unit tests.

## Status

Deployed to the production environment and verified end to end in a Rovo agent chat. Not published to the Atlassian Marketplace.

## License

MIT.
