# How accurate is Triage Radar? A measured answer

This folder holds a labelled set of ticket pairs and the script that scores the app's own
detector on it. Everything here runs offline against `src/lib/clusters.js` and
`src/lib/similarity.js` from this repository (commit `5775103`): no Forge deploy, no Jira
call, no model.

The question the numbers answer: **when the Duplicate Radar grouping decides two tickets
belong together, is it right, and how many of the real duplicates does it find?**

## The set

60 tickets, 1,770 pairs, 25 pairs labelled as duplicates.

| Where the tickets come from | Tickets | Duplicate pairs |
| --- | --- | --- |
| The DESIGN project on `one-atlas-vrjw.atlassian.net`, read through the Jira REST API (read-only) | 9 (all of them) | 5 |
| Written for this set, in the project's style: short summaries, one-line descriptions, many empty | 51 | 20 |

The 9 real tickets are the whole project, so nothing was picked to look good. DESIGN has
real duplicates in it, which is why it is usable at all: DESIGN-6/7 are the same text twice,
DESIGN-8/9 are linked as **Duplicate** on the site itself, and DESIGN-3/4 and DESIGN-5/6/7
are design and dev-support tickets filed for the same piece of work.

The other 51 tickets are written, and this is the honest weak point of the set: 20 of the 25
duplicate pairs are pairs I wrote knowing they were duplicates. They are spread over the
kinds of duplicates a design team actually files, and the wording was deliberately varied so
the pairs are not all copy-paste:

- `obvious` (8 pairs): the same request, reworded. "Export button missing on the brand asset
  page" / "Brand asset page has no export button".
- `hard` (5 pairs): the same problem with almost no shared vocabulary. "Video intro freezes
  when the promo starts" / "Playback stalls right at the beginning of the launch clip".
- `short` (4 pairs): summary only, no description.
- `romanian` (3 pairs): the same request, in Romanian.
- plus 14 single tickets that are near-misses on purpose (same wording, different page;
  same page, different problem; same template, different product).

Labels are mine, except DESIGN-8/9, which the site itself links as a duplicate. Two of the
five real pairs are arguable (a design ticket and a dev-support ticket for the same work can
be read as related rather than duplicate); the script prints the numbers for all labels and
for the certain ones separately.

## Run it

```
git clone https://github.com/anamariadinu/triage-radar
cd triage-radar
node accuracy/accuracy.mjs
```

Node 22. No `npm install` needed for this script. It prints all three sets below, the
per-category breakdown and the score separation, and writes `pairs.csv` next to you: all 1,770
pairs with their label, cosine score and whether the detector grouped them, so any number here
can be checked pair by pair. The two smaller sets are cut from `corpus.json` by the script, so
there is one file of tickets and labels to inspect or dispute.

## Cross-check against the deployed app

`README.md` records the panel result for DESIGN-8 on the demo site: its top match is
DESIGN-9 at 50. Running this same engine locally over the 9 DESIGN tickets gives DESIGN-9 at
50 as DESIGN-8's top match, and the grouping puts the two in one group. That is the only
check possible without touching production, and it does not prove the deployed build is
identical to this commit.

## Results at the real thresholds (35% mutual-nearest, 65% any pair)

| Set | Tickets | Pairs | TP | FP | FN | TN | Precision | Recall | F1 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DESIGN only (9 real tickets) | 9 | 36 | 3 | 0 | 2 | 31 | 100.0% | 60.0% | 75.0% |
| DESIGN + 51 written tickets | 60 | 1,770 | 7 | 0 | 18 | 1,745 | 100.0% | 28.0% | 43.8% |
| Same 60-ticket set cut to 49 | 49 | 1,176 | 18 | 4 | 7 | 1,147 | 81.8% | 72.0% | 76.6% |

On the certain labels only (22 of the 25 pairs): 100.0% precision and 27.3% recall on the
60-ticket set, 100.0% and 100.0% on DESIGN only.

Read the third row next to the second: it is the same tickets with 11 single tickets removed
so the corpus drops below 50 issues, and the detector behaves very differently. That is not a
trick of the set. `clusters.js` turns on its rare-word guard at 50 issues
(`RARE_DF_MIN_ISSUES`), and above that size the guard is what decides most pairs.

## Per category, 60 tickets

| Category | Duplicate pairs | Found | Missed | Scores of the pairs |
| --- | --- | --- | --- | --- |
| real (DESIGN) | 5 | 2 | 3 | 55, 62, 62, 64, 100 |
| obvious (reworded) | 8 | 0 | 8 | 59, 66, 69, 71, 78, 80, 81, 87 |
| hard (paraphrase) | 5 | 0 | 5 | 18, 29, 29, 32, 50 |
| short (summary only) | 4 | 4 | 0 | 100, 100, 100, 100 |
| romanian | 3 | 1 | 2 | 18, 71, 86 |

At 49 tickets the same categories come out: obvious 8/8, short 4/4, romanian 2/3, real 3/5,
hard 1/5.

## Where the 18 misses come from

- **11 pairs scored high enough and were then dropped by the rare-word guard.** Every one of
  the 8 "obvious" pairs is here, at 59-87%. The guard drops a pair when each ticket uses a
  word the other does not and that word appears in three or fewer tickets. In a 60-ticket
  project that is most ordinary vocabulary: the pair at 80%, "Export button missing on the
  brand asset page" vs "Brand asset page has no export button", is dropped because one says
  "way" and the other says "designer", each used once in the project.

  How much this costs on a real backlog is a fair question, because I wrote those 51 tickets
  and gave each one its own wording. The check below is the honest counterweight: on 147 real
  tickets from five other projects on the same site, only 12 pairs score 65% or more at all,
  and the guard drops 2 of them. Both drops look right (EMEA against AMER for the same
  training request; "qa testing" against "more testing systems"). So the guard is expensive on
  reworded duplicates where each side contributes a distinctive word, which is how I wrote my
  set, and cheap on real tickets, which mostly score high only when they are near-identical.
  The recall in the table above is the pessimistic end of that range.
- **5 pairs never reach a threshold**: paraphrases with almost no shared words, at 18-32%.
  A lexical scorer cannot see them, and no threshold change fixes that.
- **2 pairs sit at 62% and are not each other's closest match**, because DESIGN-6 and
  DESIGN-7 are identical to each other at 100%. DESIGN-5 is a duplicate of both and joins
  neither.

There were **no false pairs** in the 60-ticket set. At 49 tickets the four false pairs are
all near-misses the name guard was meant to catch but could not, because it needs both
tickets to name something: "Create prototype for new video for overwatch" merged with
"...for Apex Legends" (66%), "Add dark mode to the style guide" with "Dark mode section in
style guide has wrong token names" (65% and 61%), and the printed brochure with the printed
poster (66%).

## How well the score separates, before any grouping rule

All 1,770 pairs, ordered by cosine score: the 25 duplicate pairs run from 18% to 100% with a
median of 69%; the 1,745 non-duplicates top out at 67% with a median of 0%. The scoring
engine separates the two populations; the loss happens in the grouping rules on top of it.

Pure score threshold, no grouping rules (diagnostic only, this is not how the app decides):

| Threshold | TP | FP | FN | Precision | Recall |
| --- | --- | --- | --- | --- | --- |
| 35% | 20 | 23 | 5 | 46.5% | 80.0% |
| 50% | 20 | 11 | 5 | 64.5% | 80.0% |
| 65% | 14 | 3 | 11 | 82.4% | 56.0% |
| 70% | 12 | 0 | 13 | 100.0% | 48.0% |

## Does the guard also drop real duplicates?

The projects on the same site have no duplicate labels, but they do show what the guard does
to pairs the score calls near-identical. Each project is scanned on its own, as the app does:

| Project | Tickets | Pairs at 65% or more | Grouped | Dropped |
| --- | --- | --- | --- | --- |
| MC | 56 | 2 | 2 | 0 |
| ENGS | 29 | 8 | 7 | 1 |
| MSD | 18 | 1 | 1 | 0 |
| SALES | 30 | 1 | 0 | 1 |
| CX, MOB | 14 | 0 | 0 | 0 |
| **Total** | **147** | **12** | **10** | **2** |

The 10 grouped pairs are duplicates on inspection: "on prem test box" three times, "Financial
approval required for this task" twice, "shiny new blue button" against "new button that is
shiny". The 2 dropped pairs are two different requests: EMEA against AMER training for the
same contractor, and "qa testing" against "more testing systems". On this sample the guard
costs almost nothing, and my written set is where it looks expensive.

## What happens if the rare-word guard is removed

The guard is the one rule that decides most pairs above 50 issues, so it is fair to ask what
it is worth. I ran the same two corpora against five versions of the grouping rule, each one
a modified copy of `clusters.js` outside this repository. Nothing in `src/` changed.

| Grouping rule | 60 tickets: P / R / F1 | 49 tickets: P / R / F1 | Licence templates stay apart | Groups on MC (56 real) |
| --- | --- | --- | --- | --- |
| As shipped | 100.0 / 28.0 / 43.8 | 81.8 / 72.0 / 76.6 | yes | 5 |
| Guard off | 78.3 / 72.0 / 75.0 | 81.8 / 72.0 / 76.6 | **no** | 8 |
| Guard only below 65% | 78.9 / 60.0 / 68.2 | 81.8 / 72.0 / 76.6 | **no** | 5 |
| Guard on the summary only | 100.0 / 52.0 / 68.4 | 81.8 / 72.0 / 76.6 | yes | 2 |
| Guard only when the two tickets differ by at most 3 words | 87.5 / 56.0 / 68.3 | 81.8 / 72.0 / 76.6 | yes | 8 |

Two checks decide between them, and both come from outside my written tickets:

- **The case the guard was built for.** Four tickets, "confirm access to system and updated
  license for adobe creative cloud" (twice), "...for slack", "...for aws", written in lower
  case inside a 60-ticket project. Without the guard the three products merge into one group;
  with it, only the two identical tickets group. Any variant that fires only below 65% or only
  on near-identical texts also merges them, because those pairs score above 65%.
- **A real project.** On MC's 56 tickets the guard's absence adds three groups at 35-38%:
  "Campaign - Social media posting(s)" with "Campaign - Community posting", "Video Editing and
  Post-Production" with "Incorporate Graphics and Animations", "Filming Customer Success
  Stories" with "Storyboard Creation for Marketing Video". None of the three is a duplicate.
  The summary-only variant goes the other way and loses three of MC's five groups.

So every version that raises recall on my set pays for it with false groups on real tickets,
and the version that keeps 100% precision on my set while raising recall (summary only) does
it by making the guard harsher on real data. The guard stays as it is. The 28% recall above is
the price of the precision, and the price is highest on the sample I wrote, where each ticket
carries its own wording.

## What this set does not cover

- **Size.** 60 tickets, 25 labelled duplicate pairs. The confidence interval on a recall of
  7/25 is wide; a difference of one or two pairs moves it by four to eight points.
- **Who labelled.** I did, working from the tickets and from the site's own duplicate link.
  The labels are in `corpus.json` for anyone to dispute; the two arguable real pairs are
  marked `certain: false` and reported separately.
- **The written tickets are written.** They are not a random sample of anybody's backlog. I
  chose the topics, so the vocabulary is spread out: 87.7% of the terms appear in three or
  fewer tickets, against 80.4% in a real 56-ticket project and 94.0% in a real 29-ticket one
  on the same site. That is in the normal range, but it is my sample, not a measured one.
- **Another language.** A Romanian and an English ticket for the same missing export button
  score 21%. The tokenizer has Romanian stopwords but nothing that crosses languages.
- **Long tickets.** The longest description here is about 25 words. Real bug reports with
  stack traces, tables and attachments are untested; the app reads text only and ignores
  attachments and screenshots.
- **One project.** Every ticket is from DESIGN or written in its style. A backend project
  with different vocabulary is untested.
- **The 300/1000-issue caps** the app applies per project are not exercised at this size.
- **Grouping, not ranking.** These numbers are about which pairs land in one group. The issue
  panel's ranked list, and whether the right ticket is at the top of it, is a different
  measurement.

## What was not touched

The 9 real tickets were read with `GET /rest/api/3/search/jql` against the site; nothing was
created, edited or linked. No deploy, no Forge command, no change to the repository's
published state.
