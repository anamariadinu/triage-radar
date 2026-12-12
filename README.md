# Triage Radar

A Forge app for Jira Cloud that answers one question: **which issues in this project already look like this one?**

It ships two tools, declared in the manifest: `find-duplicate-issues` ranks the issues that look like this one, and `link-duplicate-issues` stages a duplicate link without writing anything. A Jira issue panel shows the same ranking to the person reading the issue, and a Duplicate Radar project page shows it grouped across the whole project. The only write in the app is a duplicate link, and only after a person confirms it in the panel or on the page.

How the tools are reached: the app brings its own Rovo agent, **Triage Radar Finder**. Pressing **Ask Triage Radar Finder** in the issue panel opens the Rovo chat on that agent with the question already written, and `@Triage Radar Finder` in Rovo chat reaches the same agent. Rovo's default chat, with no agent named, does not have an app's tools: Atlassian gives them to an agent. The `rovo:mcp` module is declared in the manifest as well, but the external MCP route is not enabled on the demo site, so this README does not claim it works.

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

76 tests cover the similarity engine, the Jira read layer (against a fake Jira), the link rules, the grouping rules, the shape of both tool results, and the Rovo agent the panel opens.

## Deploy and install

Needs an Atlassian account and the Forge CLI:

```
forge deploy --environment production
forge install --site <your-site>.atlassian.net --product jira --environment production
```

The app asks for `read:jira-work` and `write:jira-work`: reads run as the app, and the one write runs as the person who pressed confirm. The scan never writes. The only write is a duplicate link, and only when a person presses the confirm button in the issue panel or on the Duplicate Radar page.

## Linking as a duplicate

`link-duplicate-issues` never writes. It checks that the two issues are in the same project and that the pair is one the scan itself ranked, then returns the score, the shared words and the one place a person can confirm: the Triage Radar panel. In the panel, "Link as duplicate" turns into a confirm/cancel pair, and the resolver links the pair through `POST /rest/api/3/issueLink` with the site's own duplicate link type. An agent cannot link anything on its own.

## Layout

- `manifest.yml` - `rovo:mcp` module with both tools, two `action` modules with declared inputs, `jira:issuePanel`, `jira:issueContext` and `jira:projectPage` modules, two scopes.
- `src/lib/similarity.js` - tokenizer, stopwords, IDF weighting, cosine ranking.
- `src/lib/adf.js` - flattens Atlassian Document Format bodies to plain text.
- `src/lib/scan.js` - the scan engine over Jira issues.
- `src/lib/link.js` - duplicate link rules: validation, the ranked-pair guard, the Jira link payload.
- `src/lib/tool.js` - shapes both tool results for an agent: text summary plus structured fields.
- `src/frontend/index.jsx` - one UI Kit 2 resource serving both surfaces: the issue panel and the Duplicate Radar project page.
- `test/` - unit tests.

## Status

Deployed to the production environment and installed on the demo site, and verified end to end there: the panel button opens the Rovo chat on the app's agent, and it answers with our scores. Not published to the Atlassian Marketplace. Forge keeps its own version counter and increments it on every deploy, so `package.json` and the deployed version can drift; the Forge one is the one that matters.

## License

MIT.
