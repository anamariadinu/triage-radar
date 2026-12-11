import { scanIssue } from './scan.js';
import { proposeLink } from './link.js';

/**
 * Shape the scan result as an MCP tool result.
 * Agents read `text` first; the structured fields are there for clients that want them.
 */
export function buildToolResult(result) {
  if (!result || result.error) {
    return { error: (result && result.error) || 'Unknown error', matches: [] };
  }

  const { issueKey, projectKey, scanned, matches } = result;
  const lines = [];

  if (!matches.length) {
    lines.push(
      `No likely duplicate found for ${issueKey} in the ${scanned} most recent issues of ${projectKey}.`,
    );
  } else {
    lines.push(
      `${matches.length} likely duplicate${matches.length === 1 ? '' : 's'} of ${issueKey}, ` +
        `out of the ${scanned} most recent issues in ${projectKey}:`,
    );
    for (const m of matches) {
      const bits = [`${m.score}% match`];
      if (m.status) bits.push(m.status);
      if (m.ageDays !== null && m.ageDays !== undefined) bits.push(`open ${m.ageDays}d`);
      const shared = m.sharedTerms && m.sharedTerms.length ? ` [shared: ${m.sharedTerms.join(', ')}]` : '';
      const here = m.onlyHere && m.onlyHere.length ? ` [only in ${issueKey}: ${m.onlyHere.join(', ')}]` : '';
      const there = m.onlyThere && m.onlyThere.length ? ` [only in ${m.key}: ${m.onlyThere.join(', ')}]` : '';
      lines.push(`- ${m.key} (${bits.join(', ')}): ${m.summary}${shared}${here}${there}`);
    }
    lines.push('Similarity is computed from the issue text; scores are relative within this project.');
  }

  return { issueKey, projectKey, scanned, matches, text: lines.join('\n') };
}

/**
 * Run the tool from an MCP payload. Never throws: an agent gets a readable error instead.
 */
export async function runTool({ jiraGet, payload }) {
  const input = payload || {};
  const issueKey = typeof input.issueKey === 'string' ? input.issueKey.trim() : '';
  if (!issueKey) {
    return buildToolResult({ error: 'issueKey is required, for example PAY-42.' });
  }

  let limit = Number(input.limit);
  if (!Number.isFinite(limit)) limit = 5;
  limit = Math.min(10, Math.max(1, Math.trunc(limit)));

  try {
    const result = await scanIssue({ jiraGet, issueKey, limit });
    return buildToolResult(result);
  } catch (err) {
    const message = err && err.message ? err.message : String(err);
    return buildToolResult({ error: `Could not scan ${issueKey}: ${message}` });
  }
}

/**
 * Shape the link proposal as an MCP tool result. This tool never writes: the
 * result always carries wrote: false and tells the agent where a person confirms.
 */
export function buildLinkToolResult(proposal) {
  const p = proposal || {};
  const result = {
    status: p.status || 'error',
    wrote: false,
    issueKey: p.issueKey || null,
    targetKey: p.targetKey || null,
    score: typeof p.score === 'number' ? p.score : null,
    sharedTerms: p.sharedTerms || [],
    confirmInPanel: p.confirmInPanel || null,
    text: p.text || 'Nothing to do.',
  };
  if (p.error) result.error = p.error;
  return result;
}

/**
 * Run the link tool from an MCP payload. Never throws and never writes.
 */
export async function runLinkTool({ jiraGet, payload }) {
  const input = payload || {};
  const issueKey = typeof input.issueKey === 'string' ? input.issueKey : '';
  const targetKey = typeof input.targetKey === 'string' ? input.targetKey : '';
  try {
    const proposal = await proposeLink({ jiraGet, issueKey, targetKey });
    return buildLinkToolResult(proposal);
  } catch (err) {
    const message = err && err.message ? err.message : String(err);
    return buildLinkToolResult({ status: 'error', error: message, text: `Could not check the pair: ${message}` });
  }
}
