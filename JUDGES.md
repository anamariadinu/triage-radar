# Running Triage Radar

Triage Radar is a Forge app for Jira Cloud. One engine, three surfaces: the
`find-duplicate-issues` tool that a Rovo agent calls, the **Triage Radar** panel on a Jira
issue, and the **Duplicate Radar** page that groups a whole project's issues.

## Current state

- Deployed to the production environment, Forge app version 5.13.0, installed on the
  development site `one-atlas-vrjw.atlassian.net`; the demo was recorded against that site.
- Verified end to end: in a Rovo Studio agent chat, the tool was called with `DESIGN-8` and
  returned our own JSON (5 ranked matches, scores 50 / 30 / 20 / 17 / 17).
- 71 tests pass locally with no Atlassian account (`npm test`).
- Source is public: https://github.com/anamariadinu/triage-radar (MIT).
- Not published to the Atlassian Marketplace, and there is no public install link in this
  repository. To run it yourself, deploy from source (step 2).

## 1. Check the engine without any Atlassian account (about 1 minute)

```
npm install
npm test
```

Node 22 or newer, no network, no Atlassian account, no Forge CLI. 71 tests cover the
similarity engine, the Jira read layer (against a fake Jira), the duplicate-link rules, the
grouping rules and the exact shape of the tool result an agent receives.

## 2. Run the app on a Jira Cloud site (about 5 minutes)

1. You need a Jira Cloud site where you are an admin, and the Forge CLI logged in
   (`forge login`).
2. From the repository root: `forge deploy --environment production`, then
   `forge install --site <your-site>.atlassian.net --product jira --environment production`.
3. The app asks for two scopes: `read:jira-work` (every read) and `write:jira-work` (the one
   write, a duplicate link, and only after a person confirms it). It asks for nothing else.
4. Open any issue in a project with a few issues. A **Triage Radar** panel appears on the
   right, listing the issues in that project that look most like the one you are reading,
   with the score and the shared words. The project page is under **Apps → Duplicate Radar**.

## 3. Call it from Rovo (about 2 minutes)

1. In the same site, open Rovo Studio and create (or edit) an agent.
2. Add the tool **Find duplicate issues** (from the Triage Radar app) and publish the agent.
3. Ask it in plain language: `Find duplicates for <PROJECT>-<NUMBER>`, using an issue key
   from a project with a handful of issues.
4. The agent calls the tool and answers with the ranked matches. The raw tool result is
   JSON: `issueKey`, `projectKey`, `scanned`, `matches[]` (each with `key`, `summary`,
   `status`, `score`, `sharedTerms`, `onlyHere`, `onlyThere`, `alreadyLinked`, `ageDays`)
   and a `text` summary.

The manifest also declares a `rovo:mcp` module, so the same tools can be exposed through the
Atlassian MCP server. That external route is **not enabled on the demo site** (the OAuth
callback is not accepted there), so the working path, and the one the demo uses, is the
Studio agent above.

## What to look for

- The top match should be plausible when you open it, and the `sharedTerms` should be words
  you can see in both issues.
- The scores should separate: a real duplicate pair typically lands far above the tail.
- Same input, same output. There is no model in the scoring path, so re-running the same
  query gives the identical ranking.

## Limits worth knowing

- The issue panel and the tool read the 300 most recent issues of the same project (open and
  closed). The Duplicate Radar page reads up to 1000, page by page, and says on the page how
  far it got and whether a cap stopped it.
- The scan never writes. The only write is a duplicate link, and only after a person
  confirms it in the panel or on the page.
- It compares text only. Two issues about the same thing written in different words will
  score lower than they deserve; that is the trade for a ranking you can explain.
- Grouping has two rules: each issue is the other's closest match and they score at least
  35%, or any two issues score at least 65%. Two tickets that read the same but name a
  different product, person or place are kept apart.
