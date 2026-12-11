---
name: triage-radar
description: Find likely duplicate Jira issues for a given issue, with a similarity score and the words the two issues share. Use when triaging a new bug report, when asked "is this a duplicate?", or when you need related issues before estimating or assigning work.
---

# Triage Radar

Triage Radar answers one question well: **which existing issues does this one look like?**

It reads the issue, builds a weighted term profile from its summary and description
(TF-IDF over the project's recent issues), and ranks the rest of the project against it.
The result is deterministic: no model, no embeddings, no external calls. The same issue
and the same project always give the same ranking, and every match comes with the words
that produced it, so you can explain the answer instead of asserting it.

## When to use it

- A user pastes a bug report and asks whether it is already reported.
- You are about to triage, estimate or assign an issue and want the neighbours first.
- A support thread needs to be linked to the engineering issue that already covers it.

Do not use it to decide a duplicate on its own. It ranks candidates; a human (or you,
reading the summaries) confirms.

## The tool

`find-duplicate-issues`

| Input | Type | Required | Meaning |
| --- | --- | --- | --- |
| `issueKey` | string | yes | The issue to compare against, e.g. `PAY-42` |
| `limit` | integer | no | How many matches to return, 1-10. Default 5 |

Example result text:

```
3 likely duplicates of PAY-42, out of the 300 most recent issues in PAY:
- PAY-7 (62% match, In Progress, open 21d): PayPal payment fails at checkout with server error [shared: checkout, payment, paypal]
- PAY-91 (31% match, To Do, open 4d): Checkout hangs for PayPal buyers [shared: checkout, paypal]
- PAY-12 (14% match, Done, open 96d): Payment step timeout on mobile [shared: payment]
Similarity is computed from the issue text; scores are relative within this project.
```

## How to read the score

Scores are relative, not absolute: a 62% match means "more like this issue than anything
else in the scan", not "62% likely to be the same bug". Use the ranking and the shared
terms together. A short list with high scores is a strong signal; a long tail below ~15%
is usually just shared vocabulary.

## Limits worth knowing

- It scans the most recent 300 issues in the issue's project. Very old duplicates can fall
  outside that window.
- Matching is lexical. A duplicate written in different words ("killed" vs "terminated")
  can be missed; this is the price of a deterministic, explainable score.
- `find-duplicate-issues` is read-only. The app's other tool, `link-duplicate-issues`, only
  stages a duplicate link: the write happens when a person confirms it in the Jira panel or
  on the Duplicate Radar page. An agent cannot link anything on its own.

## Source

MIT licensed. `src/lib/similarity.js` (scoring), `src/lib/scan.js` (Jira reads),
`src/lib/tool.js` (tool result shape), `test/` (71 tests, `npm test`).
