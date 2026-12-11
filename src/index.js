import ResolverModule from '@forge/resolver';
import apiModule from '@forge/api';
import { scanIssue, scanProject } from './lib/scan.js';
import { clusterIssues } from './lib/clusters.js';
import { runTool, runLinkTool } from './lib/tool.js';
import { linkAsDuplicate } from './lib/link.js';

// Forge bundles these packages as CommonJS. Depending on how the bundle is
// produced, the default import can arrive as the constructor itself or as a
// namespace object wrapping it. Handle both, so the app never dies at load time
// with "out_namespaceObject is not a constructor".
const Resolver = ResolverModule && ResolverModule.default ? ResolverModule.default : ResolverModule;
const api = apiModule && apiModule.default ? apiModule.default : apiModule;
// Forge requires requestJira/requestConfluence to receive a Route built by the
// `route` export, not a plain string ("You must create your route using the
// 'route' export from '@forge/api'"). route() rejects path strings that contain
// '/', '?' or '#', and our paths always do, so bridge through routeFromAbsolute,
// which accepts a full URL and returns the Route for its path + query.
const routeFromAbsolute =
  (api && api.routeFromAbsolute) || (apiModule && apiModule.routeFromAbsolute) || null;

function toRoute(path) {
  if (!routeFromAbsolute) {
    throw new Error("@forge/api did not expose routeFromAbsolute; cannot build a Forge route.");
  }
  return routeFromAbsolute(`https://forge.local${path}`);
}

const resolver = new Resolver();

async function jiraPost(path, body) {
  const res = await api.asApp().requestJira(toRoute(path), {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Jira request failed (${res.status}): ${text.slice(0, 300)}`);
  }
  return res;
}

async function jiraGet(path) {
  const res = await api.asApp().requestJira(toRoute(path), { headers: { Accept: 'application/json' } });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Jira request failed (${res.status}): ${body.slice(0, 300)}`);
  }
  return res.json();
}

// Jira issue panel.
resolver.define('getSimilar', async (req) => {
  const issueKey =
    req && req.context && req.context.extension && req.context.extension.issue
      ? req.context.extension.issue.key
      : null;
  return scanIssue({ jiraGet, issueKey });
});

// The only write path in the app: a person pressed the confirm button in the panel.
// `confirmed` has to be true, and the pair has to be one the scan ranked.
resolver.define('linkDuplicate', async (req) => {
  const issueKey =
    req && req.context && req.context.extension && req.context.extension.issue
      ? req.context.extension.issue.key
      : null;
  const payload = (req && req.payload) || {};
  if (payload.confirmed !== true) {
    return { status: 'needs_confirmation', wrote: false, text: 'Nothing is linked until you confirm in the panel.' };
  }
  return linkAsDuplicate({
    jiraGet,
    jiraPost,
    issueKey,
    targetKey: payload.targetKey,
    confirmed: true,
  });
});

// Project page: the same engine, run across the whole project instead of one issue.
resolver.define('getProjectClusters', async (req) => {
  const projectKey =
    req && req.context && req.context.extension && req.context.extension.project
      ? req.context.extension.project.key
      : null;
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
});

// The project page writes through the same guarded path as the panel.
resolver.define('linkDuplicateInProject', async (req) => {
  const payload = (req && req.payload) || {};
  if (payload.confirmed !== true) {
    return { status: 'needs_confirmation', wrote: false, text: 'Nothing is linked until you confirm on the page.' };
  }
  return linkAsDuplicate({
    jiraGet,
    jiraPost,
    issueKey: payload.sourceKey,
    targetKey: payload.targetKey,
    confirmed: true,
  });
});

export const handler = resolver.getDefinitions();

// MCP tool exposed through the rovo:mcp module. The payload holds the declared inputs.
export async function findDuplicateIssues(payload) {
  return runTool({ jiraGet, payload });
}

// MCP tool: proposes the link and stops. The write happens in the panel.
export async function linkDuplicateIssues(payload) {
  return runLinkTool({ jiraGet, payload });
}
