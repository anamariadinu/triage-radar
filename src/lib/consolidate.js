// "Mark as duplicate and close": one action that does three things, and says exactly
// what it will do before it does them.
//
// The rules the rest of the app already follows still hold here:
//  - nothing is written unless a person confirmed it (the panel passes confirmed: true
//    only after the confirmation block was shown and accepted),
//  - the pair has to be one the scan itself ranked,
//  - nothing but the link, one comment and the closing transition is touched. Fields,
//    other comments, attachments and subtasks stay as they are.
import { scanIssue } from './scan.js';
import {
  validateLinkRequest,
  findMatch,
  findExistingLink,
  pickDuplicateLinkType,
  buildLinkBody,
  LINK_TYPE_PATH,
  LINK_PATH,
} from './link.js';

const KEY_PATTERN = /^[A-Z][A-Z0-9_]*-\d+$/;

function message(err) {
  return err && err.message ? err.message : String(err);
}

export const transitionsPath = (key) =>
  `/rest/api/3/issue/${encodeURIComponent(key)}/transitions?expand=transitions.fields`;
export const commentPath = (key) => `/rest/api/3/issue/${encodeURIComponent(key)}/comment`;
export const issuePath = (key, fields = 'summary,status') =>
  `/rest/api/3/issue/${encodeURIComponent(key)}?fields=${fields}`;

/** The comment posted on the issue that gets closed. Same words the confirmation shows. */
export function buildCommentText({ issueKey, targetKey, score }) {
  return (
    `Closed as a duplicate of ${targetKey} (${score}% text match). ` +
    `The duplicate link was created by Triage Radar, from the Triage Radar panel, after a person confirmed it. ` +
    `If this is wrong: remove the duplicate link and reopen ${issueKey}.`
  );
}

/** Jira Cloud takes comments as Atlassian Document Format, not as a string. */
export function buildCommentBody(text) {
  return {
    body: {
      type: 'doc',
      version: 1,
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    },
  };
}

/**
 * Pick the transition that closes the issue. A transition counts when its target status
 * sits in the "done" status category; a transition that also puts the resolution field on
 * screen is preferred, because then the resolution can be set in the same call.
 */
export function pickDoneTransition(payload) {
  const list = (payload && payload.transitions) || [];
  const done = list.filter(
    (t) => t && t.to && t.to.statusCategory && t.to.statusCategory.key === 'done',
  );
  if (!done.length) return null;
  const withResolution = done.find((t) => t.fields && t.fields.resolution);
  const chosen = withResolution || done[0];
  return {
    id: chosen.id,
    name: chosen.name,
    toStatus: (chosen.to && chosen.to.name) || '',
    resolutionOnScreen: Boolean(withResolution),
    resolutionField: (withResolution && withResolution.fields && withResolution.fields.resolution) || null,
  };
}

/** The site's own "Duplicate" resolution, if it offers one. */
export function pickDuplicateResolution(field) {
  const allowed = (field && field.allowedValues) || [];
  const found = allowed.find((v) => v && /duplicate/i.test(v.name || ''));
  if (found) return { id: found.id, name: found.name };
  return { id: null, name: 'Duplicate' };
}

/**
 * Read-only: everything the confirmation block shows, worked out from Jira before
 * anything is written. No writes here at all.
 */
export async function proposeConsolidation({ jiraGet, issueKey, targetKey, known = null }) {
  const checked = validateLinkRequest({ issueKey, targetKey });
  if (checked.error) return { status: 'error', wrote: false, error: checked.error, text: checked.error };

  let scan;
  let match;
  if (known) {
    // The project page ranked this pair against the whole project, so that scan is the
    // evidence here. The panel's small recent window is not: an old pair the page found
    // would be refused by a window that never looked that far back.
    let source = null;
    try {
      source = await jiraGet(issuePath(checked.issueKey, 'summary,status'));
    } catch (err) {
      const error = `Could not read ${checked.issueKey}: ${message(err)}`;
      return { status: 'error', wrote: false, error, text: error };
    }
    const fields = (source && source.fields) || {};
    scan = {
      summary: fields.summary || '',
      status: (fields.status && fields.status.name) || '',
      projectKey: known.projectKey || '',
    };
    match = {
      key: checked.targetKey,
      score: typeof known.score === 'number' ? known.score : 0,
      summary: known.summary || '',
      sharedTerms: known.sharedTerms || [],
      onlyHere: known.onlyHere || [],
      onlyThere: known.onlyThere || [],
    };
  } else {
    try {
      scan = await scanIssue({ jiraGet, issueKey: checked.issueKey, limit: 10 });
    } catch (err) {
      const error = `Could not scan ${checked.issueKey}: ${message(err)}`;
      return { status: 'error', wrote: false, error, text: error };
    }
    if (scan.error) return { status: 'error', wrote: false, error: scan.error, text: scan.error };

    match = findMatch(scan, checked.targetKey);
    if (!match) {
      const text =
        `${checked.targetKey} is not among the issues Triage Radar ranks as similar to ${checked.issueKey}, ` +
        'so nothing will be closed.';
      return {
        status: 'not_a_match',
        wrote: false,
        issueKey: checked.issueKey,
        targetKey: checked.targetKey,
        text,
      };
    }
  }

  let existing = { linked: false };
  try {
    existing = await findExistingLink({ jiraGet, issueKey: checked.issueKey, targetKey: checked.targetKey });
  } catch (err) {
    // A failed check is not a reason to refuse: Jira answers the link call itself.
  }
  // Already linked is not the same as already closed. If the link is there but the issue
  // is still open (a close that failed halfway, or a link someone made by hand), the
  // action should be able to finish the job instead of refusing.
  if (existing.linked) {
    let current = null;
    try {
      current = await jiraGet(issuePath(checked.issueKey, 'status,resolution'));
    } catch (err) {
      current = null;
    }
    const category = current && current.fields && current.fields.status && current.fields.status.statusCategory;
    const closed = category && category.key === 'done';
    if (closed) {
      return {
        status: 'already_linked',
        wrote: false,
        issueKey: checked.issueKey,
        targetKey: checked.targetKey,
        score: match.score,
        text: `${checked.issueKey} is already linked to ${checked.targetKey} as a duplicate and already closed. Nothing was written.`,
      };
    }
  }

  let target = null;
  try {
    target = await jiraGet(issuePath(checked.targetKey, 'summary,status'));
  } catch (err) {
    const error = `Could not read ${checked.targetKey}: ${message(err)}`;
    return { status: 'error', wrote: false, error, text: error };
  }

  let transitions = null;
  try {
    transitions = await jiraGet(transitionsPath(checked.issueKey));
  } catch (err) {
    const error = `Could not read the transitions of ${checked.issueKey}: ${message(err)}`;
    return { status: 'error', wrote: false, error, text: error };
  }
  const transition = pickDoneTransition(transitions);
  if (!transition) {
    const text =
      `Jira offers no transition to a done status for ${checked.issueKey}, so it cannot be closed from here. ` +
      'The link and the comment would still work, but a half-done close is worse than none. Nothing was changed.';
    return {
      status: 'cannot_close',
      wrote: false,
      issueKey: checked.issueKey,
      targetKey: checked.targetKey,
      score: match.score,
      text,
    };
  }

  let linkType = pickDuplicateLinkType(null);
  try {
    linkType = pickDuplicateLinkType(await jiraGet(LINK_TYPE_PATH));
  } catch (err) {
    // The standard name is the fallback.
  }

  const comment = buildCommentText({
    issueKey: checked.issueKey,
    targetKey: checked.targetKey,
    score: match.score,
  });
  const resolution = pickDuplicateResolution(transition.resolutionField);

  const plan = {
    closes: {
      key: checked.issueKey,
      summary: scan.summary || '',
      status: (scan.status || '').toString(),
      toStatus: transition.toStatus,
    },
    duplicateOf: {
      key: checked.targetKey,
      summary: (target && target.fields && target.fields.summary) || match.summary || '',
      status: (target && target.fields && target.fields.status && target.fields.status.name) || '',
    },
    link: {
      type: linkType.name,
      direction: `${checked.issueKey} duplicates ${checked.targetKey}`,
      exists: Boolean(existing.linked),
    },
    comment,
    resolution,
    transition: {
      id: transition.id,
      name: transition.name,
      toStatus: transition.toStatus,
      resolutionOnScreen: transition.resolutionOnScreen,
    },
    untouched: [
      'fields (assignee, priority, labels, dates) are not copied from the target',
      'the target issue is not changed at all',
      'other comments and attachments stay as they are',
      'subtasks stay where they are',
    ],
  };

  const text =
    `Ready to close ${checked.issueKey} as a duplicate of ${checked.targetKey}: link "${linkType.name}", ` +
    `one comment, then the "${transition.name}" transition to ${transition.toStatus} with resolution "${resolution.name}". ` +
    'Nothing is written until you confirm.';

  return {
    status: 'needs_confirmation',
    wrote: false,
    issueKey: checked.issueKey,
    targetKey: checked.targetKey,
    projectKey: scan.projectKey,
    score: match.score,
    sharedTerms: match.sharedTerms || [],
    onlyHere: match.onlyHere || [],
    onlyThere: match.onlyThere || [],
    plan,
    text,
  };
}

/**
 * Do it, in order: link, comment, close. Each step is reported, and a step that fails
 * stops the ones after it, so the result always says exactly how far it got.
 */
export async function consolidateDuplicate({ jiraGet, jiraPost, jiraPut, issueKey, targetKey, confirmed, known = null }) {
  const proposal = await proposeConsolidation({ jiraGet, issueKey, targetKey, known });
  if (proposal.status !== 'needs_confirmation') return proposal;
  if (confirmed !== true) return proposal;

  const { plan } = proposal;
  const steps = [];
  const base = {
    issueKey: proposal.issueKey,
    targetKey: proposal.targetKey,
    score: proposal.score,
    plan,
  };

  // 1. the duplicate link
  try {
    if (plan.link.exists) {
      steps.push({ step: 'link', ok: true, text: 'The duplicate link was already there; kept as it was.' });
    } else {
      await jiraPost(LINK_PATH, buildLinkBody({ issueKey: proposal.issueKey, targetKey: proposal.targetKey, typeName: plan.link.type }));
      steps.push({ step: 'link', ok: true, text: `${proposal.issueKey} now duplicates ${proposal.targetKey} (type "${plan.link.type}").` });
    }
  } catch (err) {
    const raw = message(err);
    if (/already exist|already linked/i.test(raw)) {
      steps.push({ step: 'link', ok: true, text: 'The duplicate link already existed; kept as it was.' });
    } else {
      steps.push({ step: 'link', ok: false, text: `Jira refused the link: ${raw}` });
      return {
        ...base,
        status: 'failed',
        wrote: false,
        steps,
        error: `Jira refused the link: ${raw}`,
        text: `Stopped at the link: Jira refused it (${raw}). Nothing else was changed.`,
      };
    }
  }

  // 2. the comment
  try {
    await jiraPost(commentPath(proposal.issueKey), buildCommentBody(plan.comment));
    steps.push({ step: 'comment', ok: true, text: 'Comment added on the issue that gets closed.' });
  } catch (err) {
    const raw = message(err);
    steps.push({ step: 'comment', ok: false, text: `Jira refused the comment: ${raw}` });
    return {
      ...base,
      status: 'failed',
      wrote: true,
      steps,
      error: `Jira refused the comment: ${raw}`,
      text:
        `The duplicate link was created, but the comment failed (${raw}), so the issue was NOT closed. ` +
        'The link can be removed by hand if you want it gone.',
    };
  }

  // 3. the transition that closes it. Many workflows keep the resolution off the
  // transition screen; then Jira rejects a resolution in the transition body, so the
  // issue is moved first and the resolution is set right after.
  const transitionUrl = transitionsPath(proposal.issueKey).replace('?expand=transitions.fields', '');
  const resolutionValue = plan.resolution.id ? { id: plan.resolution.id } : { name: plan.resolution.name };
  try {
    if (plan.transition.resolutionOnScreen) {
      await jiraPost(transitionUrl, { transition: { id: plan.transition.id }, fields: { resolution: resolutionValue } });
      steps.push({ step: 'close', ok: true, text: `Closed through "${plan.transition.name}" with resolution "${plan.resolution.name}".` });
    } else {
      await jiraPost(transitionUrl, { transition: { id: plan.transition.id } });
      steps.push({ step: 'close', ok: true, text: `Closed through "${plan.transition.name}".` });
      if (jiraPut) {
        try {
          await jiraPut(`/rest/api/3/issue/${encodeURIComponent(proposal.issueKey)}`, { fields: { resolution: resolutionValue } });
          steps.push({ step: 'resolution', ok: true, text: `Resolution set to "${plan.resolution.name}".` });
        } catch (err) {
          steps.push({ step: 'resolution', ok: false, text: `Closed, but the resolution could not be set: ${message(err)}` });
          return {
            ...base,
            status: 'consolidated_no_resolution',
            wrote: true,
            steps,
            text:
              `${proposal.issueKey} is linked, commented and closed, but the resolution could not be set ` +
              `(${message(err)}). Set it by hand, or fix the workflow.`,
          };
        }
      }
    }
  } catch (err) {
    const raw = message(err);
    steps.push({ step: 'close', ok: false, text: `Jira refused the transition: ${raw}` });
    return {
      ...base,
      status: 'failed',
      wrote: true,
      steps,
      error: `Jira refused the transition: ${raw}`,
      text:
        `The link and the comment are in place, but the issue was NOT closed (${raw}). ` +
        'Close it by hand, or fix the workflow and press again; the link will not be duplicated.',
    };
  }

  return {
    ...base,
    status: 'consolidated',
    wrote: true,
    steps,
    text:
      `${proposal.issueKey} is linked to ${proposal.targetKey} as a duplicate, the comment is on it, ` +
      `and it is closed with resolution "${plan.resolution.name}".`,
  };
}
