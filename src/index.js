import ResolverModule from '@forge/resolver';
import apiModule from '@forge/api';
import { runTool, runLinkTool } from './lib/tool.js';
import { createResolvers } from './lib/resolvers.js';
import { withTimeout } from './lib/timeout.js';
import { CACHE_TTL_MS } from './lib/cache.js';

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
  const res = await withTimeout(
    api.asApp().requestJira(toRoute(path), { headers: { Accept: 'application/json' } }),
  );
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Jira request failed (${res.status}): ${body.slice(0, 300)}`);
  }
  return res.json();
}

async function jiraPost(path, body) {
  const res = await withTimeout(
    api.asUser().requestJira(toRoute(path), {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Jira request failed (${res.status}): ${text.slice(0, 300)}`);
  }
  return res;
}

// A PUT is only used for the one fallback after closing: setting the resolution on a
// workflow whose transition screen does not carry it.
async function jiraPut(path, body) {
  const res = await withTimeout(
    api.asUser().requestJira(toRoute(path), {
      method: 'PUT',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Jira request failed (${res.status}): ${text.slice(0, 300)}`);
  }
  return res;
}

// The cache lives in Forge storage, so two function instances share it.
const storage = (apiModule && apiModule.storage) || (api && api.storage) || null;
const cache = storage
  ? {
      async get(key) {
        const hit = await storage.get(key);
        if (!hit || !hit.at) return null;
        if (Date.now() - hit.at > CACHE_TTL_MS) return null;
        return hit.value;
      },
      async set(key, value) {
        await storage.set(key, { at: Date.now(), value });
      },
      async del(key) {
        await storage.delete(key);
      },
    }
  : null;

const resolvers = createResolvers({ jiraGet, jiraPost, jiraPut, cache });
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
