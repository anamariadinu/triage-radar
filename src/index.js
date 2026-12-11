import ResolverModule from '@forge/resolver';
import apiModule from '@forge/api';
import { runTool, runLinkTool } from './lib/tool.js';
import { createResolvers } from './lib/resolvers.js';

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

// Reads run as the app: it has to see the whole project, not only what the person
// browsed. The one write runs as the person who pressed the button, so Jira records
// who linked it and the person's own permission is the one that counts.
async function jiraGet(path) {
  const res = await api.asApp().requestJira(toRoute(path), { headers: { Accept: 'application/json' } });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Jira request failed (${res.status}): ${body.slice(0, 300)}`);
  }
  return res.json();
}

async function jiraPost(path, body) {
  const res = await api.asUser().requestJira(toRoute(path), {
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

const resolvers = createResolvers({ jiraGet, jiraPost });
for (const [name, fn] of Object.entries(resolvers)) resolver.define(name, fn);

export const handler = resolver.getDefinitions();

// MCP tool exposed through the rovo:mcp module. The payload holds the declared inputs.
export async function findDuplicateIssues(payload) {
  return runTool({ jiraGet, payload });
}

// MCP tool: proposes the link and stops. The write happens in the panel or on the page.
export async function linkDuplicateIssues(payload) {
  return runLinkTool({ jiraGet, payload });
}
