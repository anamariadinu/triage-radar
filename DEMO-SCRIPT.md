# Two-minute demo, second by second

Recording notes: 1440x900 browser window, one tab, Jira issue `PAY-42` already open and
scrolled to the Triage Radar panel. Cursor movements slow and few. No music, no intro
card longer than two seconds. Voice-over read at a normal pace; the numbers below assume
about 150 words per minute.

| Time | On screen | Voice-over |
| --- | --- | --- |
| 0:00-0:06 | Title card: "Triage Radar — duplicate detection as an MCP tool". | "Every Jira project has the same bug filed three times. Triage Radar finds the other two." |
| 0:06-0:16 | Jira issue PAY-42 open, panel visible on the right, list of matches. | "This is PAY-42, a checkout crash. On the right, the app already shows the closest issues in the project." |
| 0:16-0:26 | Zoom the top match: PAY-7, its score, and the shared terms `checkout, payment, paypal`. | "Top match: PAY-7, and it tells you why — checkout, payment, paypal. Not a black box." |
| 0:26-0:38 | Cut to Rovo Studio, custom agent with the Triage Radar tools attached. | "Same engine, agent surface. This is a Forge app using the Rovo MCP module, so Rovo can call it as a tool." |
| 0:38-0:52 | Type in the agent: "Is PAY-42 a duplicate of anything? What should I link?" Send. | "I ask in plain language. The agent picks the tool, passes the issue key, and gets back a ranked list with reasons." |
| 0:52-1:04 | Agent answer appears, quoting PAY-7 and PAY-91 with scores. | "It answers with issue keys and scores, and it can explain each one, because the reason travels with the match." |
| 1:04-1:18 | Cut to terminal: `npm test`, 17 tests pass. Then the manifest open at the `rovo:mcp` and `action` blocks. | "Under it: a deterministic TF-IDF ranking, no model call, no embeddings, no cost per request. Seventeen tests, no Atlassian account needed." |
| 1:18-1:30 | Manifest highlight: `app.rovo` tag, description, keywords; scope `read:jira-work`. | "One scope, read only. App metadata for the Rovo directory is already in the manifest, and the whole tool ships with an open-source SKILL.md." |
| 1:30-1:44 | Back to Jira, second issue PAY-91, panel showing PAY-42 as its top match. | "It works both ways: open the other issue and the first one comes back. That symmetry is what makes it usable in real triage." |
| 1:44-2:00 | Closing card: repo URL, MIT licence, "17 tests, one scope, no model calls". | "Triage Radar. A duplicate check you can explain, in one tool call. MIT licensed, on GitHub." |

## Shot list (what to prepare before recording)

1. Jira site with the app installed, project PAY seeded with 12-15 issues, PAY-42 and
   PAY-7 deliberately overlapping in wording.
2. Rovo Studio custom agent with the two Triage Radar tools attached, empty conversation.
3. Terminal already at the repo root, `npm test` output cached so the run is instant.
4. `manifest.yml` open in an editor with the `rovo:mcp` and `app.rovo` blocks visible.

Scores depend on the seeded project: with two candidates in the unit fixture the top match
scores 31%. Whatever the panel shows on the day is what gets said out loud; do not script a
number that is not on screen.

## Failure modes to avoid

- Do not show the panel and claim it is the MCP tool. Name which surface is on screen.
- Do not let the agent's answer appear without the score; the score is the proof.
- Do not narrate features that are not on screen. Everything claimed is visible.
