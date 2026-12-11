import { rankSimilar } from './similarity.js';
import { adfToText } from './adf.js';

export const ISSUE_FIELDS = 'summary,description,labels,status,project,created';
export const CANDIDATE_FIELDS = 'summary,description,labels,status,created';
export const MAX_CANDIDATES = 50;

export function toIssue(raw) {
  const f = (raw && raw.fields) || {};
  return {
    key: raw && raw.key,
    summary: f.summary || '',
    description: adfToText(f.description).slice(0, 4000),
    labels: f.labels || [],
    status: f.status && f.status.name ? f.status.name : '',
    created: f.created || null,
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
  const jql = `project = "${projectKey}" AND key != "${issueKey}" ORDER BY created DESC`;
  return (
    `/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}` +
    `&maxResults=${maxCandidates}&fields=${CANDIDATE_FIELDS}`
  );
}

/**
 * Read the issue, read its neighbours, rank them.
 * `jiraGet` is injected so the whole flow can be tested without Jira.
 */
export async function scanIssue({ jiraGet, issueKey, maxCandidates = MAX_CANDIDATES, limit = 5, minScore = 0.05, now = Date.now() }) {
  if (!issueKey) return { error: 'This panel needs a Jira issue in context.' };

  const raw = await jiraGet(`/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=${ISSUE_FIELDS}`);
  const target = toIssue(raw);
  const projectKey = raw && raw.fields && raw.fields.project ? raw.fields.project.key : null;
  if (!projectKey) return { error: 'Could not read the project of this issue.' };

  const search = await jiraGet(candidateSearchPath(projectKey, issueKey, maxCandidates));
  const candidates = (search.issues || []).map(toIssue);

  const matches = rankSimilar(target, candidates, { limit, minScore }).map((m) => ({
    key: m.key,
    summary: m.summary,
    status: m.status,
    score: Math.round(m.score * 100),
    sharedTerms: m.sharedTerms,
    ageDays: ageInDays(m.created, now),
  }));

  return { issueKey, projectKey, scanned: candidates.length, matches };
}

/** The 50 most recent issues of a project, for the project page. */
export function projectSearchPath(projectKey, maxCandidates = MAX_CANDIDATES) {
  const jql = `project = "${projectKey}" ORDER BY created DESC`;
  return (
    `/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}` +
    `&maxResults=${maxCandidates}&fields=${CANDIDATE_FIELDS}`
  );
}

export async function scanProject({ jiraGet, projectKey, maxCandidates = MAX_CANDIDATES }) {
  if (!projectKey) return { error: 'This page needs a Jira project in context.' };
  const search = await jiraGet(projectSearchPath(projectKey, maxCandidates));
  const issues = (search.issues || []).map(toIssue);
  return { projectKey, scanned: issues.length, issues };
}
