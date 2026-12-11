import { scanIssue } from './scan.js';

/**
 * Linking two issues as duplicates.
 *
 * Two rules shape this module:
 *  - nothing is written unless a person confirmed it (the panel is the only
 *    caller that passes confirmed: true), and
 *  - the pair must be one the scan itself ranked, so an agent cannot use this
 *    to link arbitrary issues.
 */

export const LINK_TYPE_FALLBACK = 'Duplicate';
export const LINK_TYPE_PATH = '/rest/api/3/issueLinkType';
export const LINK_PATH = '/rest/api/3/issueLink';

const KEY_PATTERN = /^[A-Z][A-Z0-9_]*-\d+$/;

function message(err) {
  return err && err.message ? err.message : String(err);
}

export function normalizeKey(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

function projectOf(key) {
  return key.slice(0, key.lastIndexOf('-'));
}

/**
 * Jira sites name their duplicate link type differently ("Duplicate", "Duplicates",
 * "duplicates"), so read the site's own list and fall back to the standard name.
 */
export function pickDuplicateLinkType(payload) {
  const types = (payload && payload.issueLinkTypes) || [];
  const found = types.find((t) => t && typeof t.name === 'string' && /duplicate/i.test(t.name));
  if (found) {
    return { id: found.id, name: found.name, inward: found.inward, outward: found.outward };
  }
  return { id: null, name: LINK_TYPE_FALLBACK, inward: 'is duplicated by', outward: 'duplicates' };
}

/**
 * The issue you are looking at is the duplicate; the issue it resembles is the original.
 * In Jira's vocabulary the outward issue "duplicates" the inward one.
 */
export function buildLinkBody({ issueKey, targetKey, typeName = LINK_TYPE_FALLBACK }) {
  return {
    type: { name: typeName },
    inwardIssue: { key: targetKey },
    outwardIssue: { key: issueKey },
  };
}

export function validateLinkRequest({ issueKey, targetKey }) {
  const source = normalizeKey(issueKey);
  const target = normalizeKey(targetKey);
  if (!source) return { error: 'issueKey is required, for example PAY-42.' };
  if (!target) return { error: 'targetKey is required, for example PAY-43.' };
  if (!KEY_PATTERN.test(source)) return { error: `Not a Jira issue key: ${source}.` };
  if (!KEY_PATTERN.test(target)) return { error: `Not a Jira issue key: ${target}.` };
  if (source === target) return { error: 'An issue cannot be linked as a duplicate of itself.' };
  if (projectOf(source) !== projectOf(target)) {
    return {
      error: `${source} and ${target} are in different projects; duplicates are linked inside one project.`,
    };
  }
  return { issueKey: source, targetKey: target };
}

export function findMatch(scan, targetKey) {
  const matches = (scan && scan.matches) || [];
  return matches.find((m) => m.key === targetKey) || null;
}

/**
 * Check a pair and describe what linking it would do. Reads only.
 */
export async function proposeLink({ jiraGet, issueKey, targetKey }) {
  const checked = validateLinkRequest({ issueKey, targetKey });
  if (checked.error) return { status: 'error', wrote: false, error: checked.error, text: checked.error };

  let scan;
  try {
    scan = await scanIssue({ jiraGet, issueKey: checked.issueKey, limit: 10 });
  } catch (err) {
    const error = `Could not scan ${checked.issueKey}: ${message(err)}`;
    return { status: 'error', wrote: false, error, text: error };
  }
  if (scan.error) return { status: 'error', wrote: false, error: scan.error, text: scan.error };

  const match = findMatch(scan, checked.targetKey);
  if (!match) {
    const text =
      `${checked.targetKey} is not among the ${scan.matches.length} issues Triage Radar ranks as ` +
      `similar to ${checked.issueKey}, so nothing will be linked.`;
    return { status: 'not_a_match', wrote: false, issueKey: checked.issueKey, targetKey: checked.targetKey, text };
  }

  const shared = match.sharedTerms && match.sharedTerms.length ? ` Shared words: ${match.sharedTerms.join(', ')}.` : '';
  const text =
    `${checked.issueKey} and ${checked.targetKey} match at ${match.score}%.${shared} ` +
    `Linking is a write, so it waits for a person: open ${checked.issueKey} in Jira and press ` +
    `"Link as duplicate" next to ${checked.targetKey} in the Triage Radar panel. Nothing has been changed.`;

  return {
    status: 'needs_confirmation',
    wrote: false,
    issueKey: checked.issueKey,
    targetKey: checked.targetKey,
    projectKey: scan.projectKey,
    score: match.score,
    sharedTerms: match.sharedTerms || [],
    summary: match.summary,
    confirmInPanel: `Open ${checked.issueKey} in Jira and press "Link as duplicate" next to ${checked.targetKey} in the Triage Radar panel.`,
    text,
  };
}

/**
 * Perform the link. `confirmed` must be true; the panel sets it only after a
 * person pressed the confirm button.
 */
export async function linkAsDuplicate({ jiraGet, jiraPost, issueKey, targetKey, confirmed }) {
  const proposal = await proposeLink({ jiraGet, issueKey, targetKey });
  if (proposal.status !== 'needs_confirmation') return proposal;
  if (confirmed !== true) return proposal;

  return writeDuplicateLink({
    jiraGet,
    jiraPost,
    issueKey: proposal.issueKey,
    targetKey: proposal.targetKey,
    score: proposal.score,
    extra: proposal,
  });
}

/**
 * Is this pair already linked as a duplicate? One read, before any write, so pressing
 * the button twice gives an answer instead of a raw 400 from Jira.
 */
export async function findExistingLink({ jiraGet, issueKey, targetKey }) {
  const issue = await jiraGet(`/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=issuelinks`);
  const links = (issue && issue.fields && issue.fields.issuelinks) || [];
  const wanted = String(targetKey || '').toUpperCase();
  for (const link of links) {
    const typeName = (link && link.type && link.type.name) || '';
    if (!/duplicate/i.test(typeName)) continue;
    const outward = link.outwardIssue && link.outwardIssue.key;
    const inward = link.inwardIssue && link.inwardIssue.key;
    if ((outward && outward.toUpperCase() === wanted) || (inward && inward.toUpperCase() === wanted)) {
      return { linked: true, typeName };
    }
  }
  return { linked: false };
}

/**
 * The write itself. Callers must have checked the pair first: the panel through
 * proposeLink, the project page through its own project-wide scan.
 */
export async function writeDuplicateLink({ jiraGet, jiraPost, issueKey, targetKey, score, extra }) {
  try {
    const existing = await findExistingLink({ jiraGet, issueKey, targetKey });
    if (existing.linked) {
      return {
        ...(extra || {}),
        status: 'already_linked',
        wrote: false,
        issueKey,
        targetKey,
        score,
        linkType: existing.typeName,
        text: `${issueKey} is already linked to ${targetKey} as a duplicate. Nothing was written.`,
      };
    }
  } catch (err) {
    // The check is a courtesy; if it fails, let Jira answer the POST itself.
  }

  let typeName = LINK_TYPE_FALLBACK;
  try {
    const types = await jiraGet(LINK_TYPE_PATH);
    typeName = pickDuplicateLinkType(types).name;
  } catch (err) {
    // The site's link types are nice to have; the standard name is the fallback.
    typeName = LINK_TYPE_FALLBACK;
  }

  const body = buildLinkBody({ issueKey, targetKey, typeName });
  try {
    await jiraPost(LINK_PATH, body);
  } catch (err) {
    const raw = message(err);
    if (/already exist|already linked/i.test(raw)) {
      return {
        ...(extra || {}),
        status: 'already_linked',
        wrote: false,
        issueKey,
        targetKey,
        score,
        text: `${issueKey} and ${targetKey} are already linked. Nothing was written.`,
      };
    }
    const error = `Jira refused the link: ${raw}`;
    return { ...(extra || {}), status: 'error', wrote: false, issueKey, targetKey, error, text: error };
  }

  return {
    ...(extra || {}),
    status: 'linked',
    wrote: true,
    issueKey,
    targetKey,
    score,
    linkType: typeName,
    text: `${issueKey} is now linked as a duplicate of ${targetKey} (${score}% match, type "${typeName}").`,
  };
}
