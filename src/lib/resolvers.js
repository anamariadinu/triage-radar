// The resolver bodies, with Jira injected, so the guards in front of the only write
// in the app can be tested without Forge and without a Jira site.
import { scanIssue, scanProject } from './scan.js';
import { clusterIssues, findPair } from './clusters.js';
import { linkAsDuplicate, validateLinkRequest, writeDuplicateLink } from './link.js';

const contextKey = (req, kind) => {
  const extension = req && req.context && req.context.extension;
  const node = extension && extension[kind];
  return node && node.key ? node.key : null;
};

export function createResolvers({ jiraGet, jiraPost }) {
  return {
    // Jira issue panel.
    getSimilar: async (req) => scanIssue({ jiraGet, issueKey: contextKey(req, 'issue') }),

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
      const scan = await scanProject({ jiraGet, projectKey });
      if (scan.error) return scan;
      const started = Date.now();
      const { clusters, pairs, threshold } = clusterIssues(scan.issues);
      return {
        projectKey: scan.projectKey,
        scanned: scan.scanned,
        capped: scan.capped,
        stoppedBy: scan.stoppedBy || null,
        pages: scan.pages,
        scanMs: scan.ms,
        matchMs: Date.now() - started,
        pairs,
        threshold: Math.round(threshold * 100),
        clusters,
      };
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

      const scan = await scanProject({ jiraGet, projectKey });
      if (scan.error) return { status: 'error', wrote: false, error: scan.error, text: scan.error };
      const { clusters } = clusterIssues(scan.issues);
      const pair = findPair(clusters, checked.issueKey, checked.targetKey);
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

      return writeDuplicateLink({
        jiraGet,
        jiraPost,
        issueKey: pair.pair.source,
        targetKey: pair.pair.target,
        score: pair.bestScore,
      });
    },
  };
}
