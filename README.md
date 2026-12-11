# Triage Radar

A Forge app for Jira Cloud that answers one question: **which issues in this project already look like this one?**

It exposes a single MCP tool, `find-duplicate-issues`, through the Atlassian MCP server, so Rovo or any MCP-capable client can call it. A Jira issue panel shows the same ranking to a person.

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

17 tests cover the similarity engine, the Jira read layer (against a fake Jira) and the shape of the tool result an agent receives.

## Deploy and install

Needs an Atlassian account and the Forge CLI:

```
forge deploy --environment production
forge install --site <your-site>.atlassian.net --product jira --environment production
```

The app asks for one scope, `read:jira-work`, and writes nothing. It is read-only by design.

## Layout

- `manifest.yml` - `rovo:mcp` module, `action` module with declared inputs (`issueKey`, `limit`), `jira:issuePanel` module, one scope.
- `src/lib/similarity.js` - tokenizer, stopwords, IDF weighting, cosine ranking.
- `src/lib/adf.js` - flattens Atlassian Document Format bodies to plain text.
- `src/lib/scan.js` - the scan engine over Jira issues.
- `src/lib/tool.js` - shapes the result for an agent: text summary plus structured fields.
- `src/frontend/index.jsx` - UI Kit 2 issue panel.
- `test/` - unit tests.

## Status

Deployed to the production environment and verified end to end in a Rovo agent chat. Not published to the Atlassian Marketplace.

## License

MIT.
