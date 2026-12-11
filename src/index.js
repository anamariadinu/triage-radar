import Resolver from '@forge/resolver';
import api from '@forge/api';
import { scanIssue } from './lib/scan';
import { runTool } from './lib/tool';

const resolver = new Resolver();

async function jiraGet(path) {
  const res = await api.asApp().requestJira(path, { headers: { Accept: 'application/json' } });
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
