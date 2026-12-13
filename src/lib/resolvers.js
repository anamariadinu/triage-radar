// The resolver bodies, with Jira injected, so the guards in front of the only write
// in the app can be tested without Forge and without a Jira site.
import { scanIssue, scanProject } from './scan.js';
import { clusterIssues, findPair, CLUSTER_THRESHOLD, STRONG_MERGE } from './clusters.js';
import { linkAsDuplicate, validateLinkRequest, writeDuplicateLink } from './link.js';
import { proposeConsolidation, consolidateDuplicate as runConsolidation } from './consolidate.js';
import { cacheKey } from './cache.js';

const contextKey = (req, kind) => {
  const extension = req && req.context && req.context.extension;
  const node = extension && extension[kind];
  return node && node.key ? node.key : null;
};

// The evidence the project page already has: the pair came out of a scan of the whole
// project, so the proposal is built from that instead of re-checking the panel's small
// recent window, which never looked at the older issues on the page.
const knownMatch = (found, projectKey) => {
  const member = (key) => ((found && found.members) || []).find((m) => m.key === key) || {};
  const onlyIn = (found && found.onlyIn) || {};
  return {
    score: found && typeof found.bestScore === 'number' ? found.bestScore : 0,
    summary: member(found && found.pair && found.pair.source).summary || '',
    projectKey,
    sharedTerms: (found && found.sharedTerms) || [],
    onlyHere: onlyIn.source || [],
    onlyThere: onlyIn.target || [],
  };
};

export function createResolvers({ jiraGet, jiraPost, jiraPut, cache = null }) {
  // One scan of a project, reused for a few minutes: the page and the confirm button
  // should not re-read a thousand issues each time.
  const scanAndCluster = async (projectKey) => {
    const key = cacheKey(projectKey);
    if (cache) {
      const hit = await cache.get(key);
      if (hit) return { ...hit, cached: true };
    }
    const scan = await scanProject({ jiraGet, projectKey });
    if (scan.error) return scan;
    const started = Date.now();
    const { clusters, pairs, threshold } = clusterIssues(scan.issues);
    const result = {
      projectKey: scan.projectKey,
      scanned: scan.scanned,
      capped: scan.capped,
      stoppedBy: scan.stoppedBy || null,
      pages: scan.pages,
      scanMs: scan.ms,
      matchMs: Date.now() - started,
      pairs,
      threshold: Math.round(threshold * 100),
      strongThreshold: Math.round(STRONG_MERGE * 100),
      clusters,
    };
    if (cache) await cache.set(key, result);
    return result;
  };

  return {
    // Jira issue panel. `threshold` lets the panel colour a match the same way the page does.
    getSimilar: async (req) => {
      const scan = await scanIssue({ jiraGet, issueKey: contextKey(req, 'issue') });
      if (scan && !scan.error) return { ...scan, threshold: Math.round(CLUSTER_THRESHOLD * 100) };
      return scan;
    },

    // The panel's write. `confirmed` has to be true, and the pair has to be one the
    // panel's own scan ranked.
    linkDuplicate: async (req) => {
      const payload = (req && req.payload) || {};
      if (payload.confirmed !== true) {
        return {
          status: 'needs_confirmation',
          wrote: false,
          text: 'Nothing is linked until you confirm in the panel.',
        };
      }
      return linkAsDuplicate({
        jiraGet,
        jiraPost,
        issueKey: contextKey(req, 'issue'),
        targetKey: payload.targetKey,
        confirmed: true,
      });
    },

    // Project page: the same engine across the whole project.
    getProjectClusters: async (req) => {
      const projectKey = contextKey(req, 'project');
      if (!projectKey) return { error: 'This page needs a Jira project in context.' };
      return scanAndCluster(projectKey);
    },

    // The project page's write. It re-runs the project-wide scan and links only a pair
    // that scan finds right now, in the project the page is on. The panel's small
    // window is not used here: the page looked at the whole project, so the check does too.
    linkDuplicateInProject: async (req) => {
      const payload = (req && req.payload) || {};
      if (payload.confirmed !== true) {
        return {
          status: 'needs_confirmation',
          wrote: false,
          text: 'Nothing is linked until you confirm on the page.',
        };
      }
      const projectKey = contextKey(req, 'project');
      if (!projectKey) return { status: 'error', wrote: false, text: 'This page needs a Jira project in context.' };

      const checked = validateLinkRequest({ issueKey: payload.sourceKey, targetKey: payload.targetKey });
      if (checked.error) return { status: 'error', wrote: false, error: checked.error, text: checked.error };

      const projectOf = (key) => key.slice(0, key.lastIndexOf('-'));
      const wanted = projectKey.toUpperCase();
      if (projectOf(checked.issueKey) !== wanted || projectOf(checked.targetKey) !== wanted) {
        const text = `Both issues have to be in ${projectKey}.`;
        return { status: 'error', wrote: false, error: text, text };
      }

      const scan = await scanAndCluster(projectKey);
      if (scan.error) return { status: 'error', wrote: false, error: scan.error, text: scan.error };
      const pair = findPair(scan.clusters, checked.issueKey, checked.targetKey);
      if (!pair) {
        const text =
          `${checked.targetKey} is not one of the groups Duplicate Radar finds in ${projectKey} right now, ` +
          'so nothing was linked. Press Rescan and look again.';
        return {
          status: 'not_a_match',
          wrote: false,
          issueKey: checked.issueKey,
          targetKey: checked.targetKey,
          text,
        };
      }

      const result = await writeDuplicateLink({
        jiraGet,
        jiraPost,
        issueKey: pair.pair.source,
        targetKey: pair.pair.target,
        score: pair.bestScore,
      });
      if (result.status === 'linked' && cache) await cache.del(cacheKey(projectKey));
      return result;
    },

    // "Mark as duplicate and close": the confirmation block's data, read-only.
    proposeConsolidate: async (req) => {
      const payload = (req && req.payload) || {};
      return proposeConsolidation({
        jiraGet,
        issueKey: contextKey(req, 'issue'),
        targetKey: payload.targetKey,
      });
    },

    // The panel's write. `confirmed` has to be true, and the pair has to be one the
    // panel's own scan ranked; proposeConsolidation re-checks that.
    consolidateDuplicate: async (req) => {
      const payload = (req && req.payload) || {};
      if (payload.confirmed !== true) {
        return {
          status: 'needs_confirmation',
          wrote: false,
          text: 'Nothing is closed until you confirm in the panel.',
        };
      }
      return runConsolidation({
        jiraGet,
        jiraPost,
        jiraPut,
        issueKey: contextKey(req, 'issue'),
        targetKey: payload.targetKey,
        confirmed: true,
      });
    },

    // Project page: the confirmation block for a pair the page found.
    proposeConsolidateInProject: async (req) => {
      const payload = (req && req.payload) || {};
      const projectKey = contextKey(req, 'project');
      if (!projectKey) return { status: 'error', wrote: false, text: 'This page needs a Jira project in context.' };
      const checked = validateLinkRequest({ issueKey: payload.sourceKey, targetKey: payload.targetKey });
      if (checked.error) return { status: 'error', wrote: false, error: checked.error, text: checked.error };
      const projectOf = (key) => key.slice(0, key.lastIndexOf('-'));
      if (projectOf(checked.issueKey) !== projectKey.toUpperCase() || projectOf(checked.targetKey) !== projectKey.toUpperCase()) {
        const text = `Both issues have to be in ${projectKey}.`;
        return { status: 'error', wrote: false, error: text, text };
      }
      const scan = await scanAndCluster(projectKey);
      if (scan.error) return { status: 'error', wrote: false, error: scan.error, text: scan.error };
      const found = findPair(scan.clusters, checked.issueKey, checked.targetKey);
      if (!found) {
        const text =
          `${checked.targetKey} is not one of the groups Duplicate Radar finds in ${projectKey} right now, ` +
          'so nothing will be closed. Press Rescan and look again.';
        return { status: 'not_a_match', wrote: false, issueKey: checked.issueKey, targetKey: checked.targetKey, text };
      }
      return proposeConsolidation({
        jiraGet,
        issueKey: checked.issueKey,
        targetKey: checked.targetKey,
        known: knownMatch(found, projectKey),
      });
    },

    // The project page's write, with the same project-wide check the link uses.
    consolidateInProject: async (req) => {
      const payload = (req && req.payload) || {};
      const projectKey = contextKey(req, 'project');
      if (!projectKey) return { status: 'error', wrote: false, text: 'This page needs a Jira project in context.' };
      const checked = validateLinkRequest({ issueKey: payload.sourceKey, targetKey: payload.targetKey });
      if (checked.error) return { status: 'error', wrote: false, error: checked.error, text: checked.error };
      const projectOf = (key) => key.slice(0, key.lastIndexOf('-'));
      const wanted = projectKey.toUpperCase();
      if (projectOf(checked.issueKey) !== wanted || projectOf(checked.targetKey) !== wanted) {
        const text = `Both issues have to be in ${projectKey}.`;
        return { status: 'error', wrote: false, error: text, text };
      }
      if (payload.confirmed !== true) {
        return {
          status: 'needs_confirmation',
          wrote: false,
          text: 'Nothing is closed until you confirm on the page.',
        };
      }
      const scan = await scanAndCluster(projectKey);
      if (scan.error) return { status: 'error', wrote: false, error: scan.error, text: scan.error };
      const pair = findPair(scan.clusters, checked.issueKey, checked.targetKey);
      if (!pair) {
        const text =
          `${checked.targetKey} is not one of the groups Duplicate Radar finds in ${projectKey} right now, ` +
          'so nothing was closed. Press Rescan and look again.';
        return { status: 'not_a_match', wrote: false, issueKey: checked.issueKey, targetKey: checked.targetKey, text };
      }
      const result = await runConsolidation({
        jiraGet,
        jiraPost,
        jiraPut,
        issueKey: pair.pair.source,
        targetKey: pair.pair.target,
        confirmed: true,
        known: knownMatch(pair, projectKey),
      });
      if (result.status === 'consolidated' && cache) await cache.del(cacheKey(projectKey));
      return result;
    },
  };
}
