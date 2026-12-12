import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AGENT_KEY, AGENT_NAME, buildAgentRequest } from '../src/lib/rovo.js';

const manifest = readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8');

test('the request opens a Forge agent from this app, with the issue in the prompt', () => {
  const request = buildAgentRequest('DESIGN-8');
  assert.equal(request.type, 'forge');
  assert.equal(request.agentKey, AGENT_KEY);
  assert.equal(request.agentName, AGENT_NAME);
  assert.match(request.prompt, /DESIGN-8/);
});

test('with no issue key the prompt still makes sense', () => {
  const request = buildAgentRequest(null);
  assert.match(request.prompt, /the issue I am looking at/);
  assert.doesNotMatch(request.prompt, /undefined|null/);
});

test('the manifest declares that agent, under that key and name, with our two actions', () => {
  assert.match(manifest, new RegExp(`^\\s*- key: ${AGENT_KEY}$`, 'm'));
  assert.match(manifest, new RegExp(`^\\s*name: ${AGENT_NAME}$`, 'm'));
  const agentBlock = manifest.slice(manifest.indexOf('rovo:agent:'), manifest.indexOf('rovo:mcp:'));
  assert.match(agentBlock, /actions:\s*\n\s*- find-duplicate-issues\s*\n\s*- link-duplicate-issues/);
  assert.match(agentBlock, /prompt:/);
});

test('the agent name stays inside the 30-character manifest limit', () => {
  assert.ok(AGENT_NAME.length <= 30, `${AGENT_NAME} is ${AGENT_NAME.length} characters`);
});

test('app.rovo metadata is still declared, which the January 2027 rule requires', () => {
  assert.match(manifest, /^\s{2}rovo:\s*$/m);
  assert.match(manifest, /^\s{4}tag:\s*\S+/m);
  assert.match(manifest, /^\s{4}description:\s*\S+/m);
  assert.match(manifest, /^\s{4}keywords:\s*\n/m);
});
