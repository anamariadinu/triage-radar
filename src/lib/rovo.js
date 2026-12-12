// Opening our own Rovo agent from the issue panel.
//
// The bridge call only accepts agents defined in this same app, so the key and the name
// below have to match the `rovo:agent` module in manifest.yml. The test next to this file
// reads the manifest and fails if they drift apart.

export const AGENT_KEY = 'triage-radar-agent';
export const AGENT_NAME = 'Triage Radar Finder';

export function buildAgentRequest(issueKey) {
  const prompt = issueKey
    ? `Find duplicates for ${issueKey} in its project, with the score and the shared words for each match.`
    : 'Find duplicates for the issue I am looking at, with the score and the shared words for each match.';
  return { type: 'forge', agentKey: AGENT_KEY, agentName: AGENT_NAME, prompt };
}
