import ResolverModule from '@forge/resolver';
import apiModule from '@forge/api';
import { scanIssue } from './lib/scan.js';
import { runTool } from './lib/tool.js';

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

export const handler = resolver.getDefinitions();

// MCP tool exposed through the rovo:mcp module. The payload holds the declared inputs.
export async function findDuplicateIssues(payload) {
  return runTool({ jiraGet, payload });
}
