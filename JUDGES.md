# Running Triage Radar

Triage Radar is a Forge app. It has two surfaces over one engine: an MCP tool
(`find_duplicate_issues`) and a Jira issue panel that shows the same ranking to a human.

## Status

Not deployed, not published to the Marketplace. The repository is the source of truth;
`npm test` runs the whole engine and the tool contract locally with no Atlassian account
(17 tests, Node 22+, no network).

## 1. Check it without any Atlassian account (about 1 minute)

```bash
git clone <repo>
cd triage-radar
npm install
npm test
```

That covers the similarity engine, the Jira read layer (against a fake Jira) and the exact
shape of the tool result an agent receives.

## 2. Install it on a Jira site (about 5 minutes)

Prerequisites: Node 22.23.4+ or 24.22.1+, the Forge CLI, and a Jira Cloud site where you
are an admin.

```bash
npm install -g @forge/cli
forge login                       # log in with your Atlassian account
cd triage-radar
# put your own app id in manifest.yml (Developer Console > Create app > "app id")
forge deploy --environment development --non-interactive
forge install --site <your-site>.atlassian.net --product jira --environment development --non-interactive
```

Then open any issue: the **Triage Radar** panel appears on the right and lists the closest
issues in that project.

The MCP tool is enabled on the same install. To use it from an agent, an admin turns the
app on under **Apps > Sites > Connected apps** (external MCP exposure is off by default),
and the tool is then available at
`https://mcp.atlassian.com/forge/<your-app-id>`. In Rovo Studio, add the app's tools to a
custom agent and ask it "is PAY-42 a duplicate of anything?".

The app requests one scope: `read:jira-work`. It never writes to Jira.

## 3. What to look at in the demo

`DEMO-SCRIPT.md` is the second-by-second plan for the two-minute video, including which
numbers on screen come from the engine and which come from Jira.
