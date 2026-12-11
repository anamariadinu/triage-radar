import { rankSimilar } from './similarity.js';
import { adfToText } from './adf.js';

export const ISSUE_FIELDS = 'summary,description,labels,status,project,created';
export const CANDIDATE_FIELDS = 'summary,description,labels,status,created,issuelinks';
export const MAX_CANDIDATES = 50;
export const MAX_PROJECT_ISSUES = 1000;
// The issue panel looks at more than the newest page now: still fast, but it no longer
// misses a duplicate that is 80 issues old.
export const PANEL_WINDOW = 300;
export const PROJECT_PAGE_SIZE = 100;

export function toIssue(raw) {
  const f = (raw && raw.fields) || {};
  return {
    key: raw && raw.key,
    summary: f.summary || '',
    description: adfToText(f.description).slice(0, 4000),
    labels: f.labels || [],
    status: f.status && f.status.name ? f.status.name : '',
    created: f.created || null,
    links: (f.issuelinks || []).map((link) => {
      const other = link.outwardIssue || link.inwardIssue || {};
      return {
        typeName: (link.type && link.type.name) || '',
        key: other.key || null,
      };
    }),
  };
}

export function ageInDays(iso, now = Date.now()) {
  if (!iso) return null;
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return null;
  return Math.max(0, Math.round((now - then) / 86400000));
}

/**
 * Build the search path for candidate issues in the same project.
 * Jira Cloud removed /rest/api/3/search; the replacement is /rest/api/3/search/jql.
 */
export function candidateSearchPath(projectKey, issueKey, maxCandidates = MAX_CANDIDATES) {
  return candidatePagePath(projectKey, issueKey, { pageSize: maxCandidates });
}

/** One page of the panel's candidates, newest first, with Jira's token pagination. */
export function candidatePagePath(projectKey, issueKey, { pageSize = MAX_CANDIDATES, pageToken = null } = {}) {
  const jql = `project = "${projectKey}" AND key != "${issueKey}" ORDER BY created DESC`;
  const base =
    `/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}` +
    `&maxResults=${pageSize}&fields=${CANDIDATE_FIELDS}`;
  return pageToken ? `${base}&nextPageToken=${encodeURIComponent(pageToken)}` : base;
}

/** Read up to `maxCandidates` neighbours of one issue, page by page. */
async function readCandidates({ jiraGet, projectKey, issueKey, maxCandidates, pageSize = 100 }) {
  const candidates = [];
  let pageToken = null;
  let pages = 0;
  for (;;) {
    const remaining = maxCandidates - candidates.length;
    const page = await jiraGet(
      candidatePagePath(projectKey, issueKey, { pageSize: Math.min(pageSize, remaining), pageToken }),
    );
    pages += 1;
    for (const raw of page.issues || []) {
      if (candidates.length >= maxCandidates) break;
      candidates.push(toIssue(raw));
    }
    if (candidates.length >= maxCandidates) break;
    if (page.isLast === true || !page.nextPageToken) break;
    pageToken = page.nextPageToken;
    if (pages >= 20) break;
  }
  return { candidates, pages };
}

/**
 * Read the issue, read its neighbours, rank them.
 * `jiraGet` is injected so the whole flow can be tested without Jira.
 */
export async function scanIssue({
  jiraGet,
  issueKey,
  maxCandidates = PANEL_WINDOW,
  limit = 5,
  minScore = 0.05,
  now = Date.now(),
}) {
  if (!issueKey) return { error: 'This panel needs a Jira issue in context.' };

  const raw = await jiraGet(`/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=${ISSUE_FIELDS}`);
  const target = toIssue(raw);
  const projectKey = raw && raw.fields && raw.fields.project ? raw.fields.project.key : null;
  if (!projectKey) return { error: 'Could not read the project of this issue.' };

  const { candidates, pages } = await readCandidates({ jiraGet, projectKey, issueKey, maxCandidates });

  const matches = rankSimilar(target, candidates, { limit, minScore }).map((m) => ({
    key: m.key,
    summary: m.summary,
    status: m.status,
    score: Math.round(m.score * 100),
    sharedTerms: m.sharedTerms,
    onlyHere: m.onlyHere || [],
    onlyThere: m.onlyThere || [],
    alreadyLinked: (m.links || []).some(
      (l) => /duplicate/i.test(l.typeName) && String(l.key || '').toUpperCase() === String(issueKey).toUpperCase(),
    ),
    ageDays: ageInDays(m.created, now),
  }));

  return { issueKey, projectKey, scanned: candidates.length, pages, matches };
}

/**
 * One page of a project's issues, newest first.
 * Jira Cloud's /rest/api/3/search/jql paginates with nextPageToken; it accepts startAt
 * but ignores it (checked against the live API: startAt=2 returned the first page again),
 * so the token is what moves the window.
 */
export function projectSearchPath(projectKey, { pageSize = PROJECT_PAGE_SIZE, pageToken = null } = {}) {
  const jql = `project = "${projectKey}" ORDER BY created DESC`;
  const base =
    `/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}` +
    `&maxResults=${pageSize}&fields=${CANDIDATE_FIELDS}`;
  return pageToken ? `${base}&nextPageToken=${encodeURIComponent(pageToken)}` : base;
}

/**
 * Every issue of a project, page by page, up to `maxIssues`.
 * Reports what it actually read: `scanned`, whether the cap stopped it (`capped`),
 * how many requests it took (`pages`) and how long the reading took (`ms`).
 */
export async function scanProject({
  jiraGet,
  projectKey,
  maxIssues = MAX_PROJECT_ISSUES,
  pageSize = PROJECT_PAGE_SIZE,
  timeBudgetMs = 10000,
  now = Date.now(),
}) {
  if (!projectKey) return { error: 'This page needs a Jira project in context.' };
  const clock = typeof now === 'function' ? now : () => Date.now();
  const started = clock();
  const issues = [];
  let pageToken = null;
  let pages = 0;
  let capped = false;
  let stoppedBy = null;

  for (;;) {
    const page = await jiraGet(projectSearchPath(projectKey, { pageSize, pageToken }));
    pages += 1;
    const batch = (page.issues || []).map(toIssue);
    for (const issue of batch) {
      if (issues.length >= maxIssues) {
        capped = true;
        stoppedBy = 'cap';
        break;
      }
      issues.push(issue);
    }
    if (capped) break;
    if (page.isLast === true) break;
    if (issues.length >= maxIssues) {
      // The cap was reached exactly on this page: no need to ask for one more.
      capped = true;
      stoppedBy = 'cap';
      break;
    }
    const next = page.nextPageToken;
    if (!next || batch.length === 0) break;
    if (clock() - started > timeBudgetMs) {
      capped = true;
      stoppedBy = 'time';
      break;
    }
    pageToken = next;
  }

  return { projectKey, scanned: issues.length, capped, stoppedBy, pages, ms: clock() - started, issues };
}
