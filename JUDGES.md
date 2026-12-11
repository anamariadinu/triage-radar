# Running Triage Radar

Triage Radar is a Forge app for Jira Cloud. It has two surfaces over one engine: an MCP
tool (`find-duplicate-issues`) that Rovo calls, and a Jira issue panel that shows the
same ranking to a person.

## Current state

- Deployed to the production environment (version 2.0.0) and installed on the development
  site `one-atlas-vrjw.atlassian.net` while building; the demo was recorded against that
  site.
- Verified end to end: in a Rovo agent chat, the tool was called with `DESIGN-8` and
  returned our own JSON (5 ranked matches, scores 50 / 30 / 20 / 17 / 17).
- 31 tests pass locally with no Atlassian account (`npm test`).
- Distribution is set to "Sharing with anyone" in the developer console, with a public
  privacy policy URL, so the installation link works for any Jira Cloud site.
- Not published to the Atlassian Marketplace.

## 1. Check the engine without any Atlassian account (about 1 minute)

The source is not published in a public repository for this submission. The 17 offline
tests (`npm install && npm test`, Node 22+) need no network and no Atlassian account; they
cover the similarity engine, the Jira read layer and the tool result contract.

31 tests, Node 22+. They cover the similarity engine, the Jira read layer (against a
fake Jira) and the exact shape of the tool result an agent receives. No network, no
account, no Forge CLI.

## 2. Install the app on your own Jira Cloud site (about 3 minutes)

1. You need a Jira Cloud site where you are an admin.
2. Open the installation link: (installation link: see the Devpost submission page)
3. Pick your site, choose Jira, and approve the one permission the app asks for
   (`read:jira-work`). The app asks for nothing else and writes nothing.
4. After installing, open any issue in a project with at least a few issues. You should
   see a **Triage Radar** panel on the right side of the issue, listing the issues in
   that project that look most like the one you are reading, with the score and the
   shared words.

## 3. Call it from Rovo (about 2 minutes)

1. In the same site, open Rovo and create (or edit) an agent.
2. Add the tool **Find duplicate issues** (from the Triage Radar app) to the agent and
   publish it.
3. Ask it, in plain language: `Find duplicates for <PROJECT>-<NUMBER>`, using an issue
   key from a project with a handful of issues.
4. The agent calls the tool and answers with the ranked matches. The raw tool result is
   JSON: `issueKey`, `projectKey`, `scanned`, `matches[]` (each with `key`, `summary`,
   `status`, `score`, `sharedTerms`, `ageDays`) and a `text` summary.

## What to look for

- The top match should be plausible when you open it, and the `sharedTerms` should be
  words you can see in both issues.
- The scores should separate: a real duplicate pair typically lands far above the tail.
- Same input, same output. There is no model in the scoring path, so re-running the same
  query gives the identical ranking.

## Limits worth knowing

- It scans the 50 most recent issues in the same project (open and closed), not the whole
  site.
- The scan never writes. The one write is a duplicate link, and only after a person confirms it in the panel.
- It compares text only. Two issues about the same thing written in different words will
  score lower than they deserve; that is the trade for a ranking you can explain.
