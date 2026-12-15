# Running Triage Radar

Triage Radar is a Forge app for Jira Cloud. One engine, three surfaces: the
`find-duplicate-issues` tool that a Rovo agent calls, the **Triage Radar** panel on a Jira
issue, and the **Duplicate Radar** page that groups a whole project's issues.

## Current state

- Deployed to the production environment and installed on the demo site
  `one-atlas-vrjw.atlassian.net`; the demo was recorded against that site.
- Verified end to end on production: the panel button opens the Rovo chat on the app's own
  agent, and the agent answers with our own numbers for `DESIGN-8` (5 ranked matches, scores
  50 / 30 / 20 / 17 / 17). `@Triage Radar Finder` in Rovo chat reaches the same agent.
- 93 tests pass locally with no Atlassian account (`npm test`).
- Source is public: https://github.com/anamariadinu/triage-radar (MIT).
- Not published to the Atlassian Marketplace. It is shared by installation link: the public
  link in the Codegeist submission installs it on any Jira Cloud site where you are an admin.
  The link is not repeated in this repository, so use the one in the submission; deploying
  from source (step 2) is the fallback.

## 1. Check the engine without any Atlassian account (about 1 minute)

```
npm install
npm test
```

Node 22 or newer, no network, no Atlassian account, no Forge CLI. 93 tests cover the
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
   with the score and the shared words. The project page is the **Duplicate Radar** tab in the
   project's tab row (it can sit under **More** when the row is full), or straight at
   `/jira/core/projects/<KEY>/apps/<appId>/<environmentId>`.

## 3. Call it from Rovo (about 1 minute)

The app brings its own Rovo agent, **Triage Radar Finder**, so there is nothing to create,
publish or configure. Two ways in, both on the same agent:

1. Open an issue in a project with a few issues and press **Ask Triage Radar Finder** in the
   Triage Radar panel. The Rovo chat opens on that agent with the question already written.
2. Or open Rovo chat yourself, type `@Triage Radar Finder`, then
   `Find duplicates for <PROJECT>-<NUMBER>`.

The agent calls the tool and answers with the ranked matches. The raw tool result is
JSON: `issueKey`, `projectKey`, `scanned`, `matches[]` (each with `key`, `summary`,
`status`, `score`, `sharedTerms`, `onlyHere`, `onlyThere`, `alreadyLinked`, `ageDays`)
and a `text` summary.

Rovo's default chat, with no agent named, does not have the app's tools. That is how
Atlassian scopes them: a tool belongs to an agent, not to the generic chat. Naming the agent,
or pressing the button, is what puts the tools in the conversation.

The manifest also declares a `rovo:mcp` module, so the same two tools are also published
through the Atlassian MCP server, at
`https://mcp.atlassian.com/forge/0937c5a8-bff1-4bf7-bcbe-2404c64b713e`. External exposure is
off by default and is set per installation: on the demo site it is on, under Atlassian
Administration > Connected apps > Triage Radar > Details > Tools, in the section "Expose
tools to MCP-compatible apps". The endpoint asks for an Atlassian sign-in and a consent
screen. The path the demo shows is the app's own agent, above.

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
