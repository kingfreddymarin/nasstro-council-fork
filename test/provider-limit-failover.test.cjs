'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const loadTs = require('./load-ts.cjs');
const { ProviderLimitFailoverCoordinator, eligibleProviderLaunchers } = loadTs('src/main/provider-limit-failover.ts');

const fp = (value) => value.repeat(64);
const choice = (id, provider = 'claude', unrestricted = false, fingerprint = fp(id[0])) => ({
  id, provider, unrestricted, fingerprint, label: id,
});

test('eligible launchers are deterministic and exclude current, wrong-provider and unrestricted choices', () => {
  const current = { id: 'dcm', fingerprint: fp('m') };
  const result = eligibleProviderLaunchers({
    provider: 'claude', current,
    choices: [choice('dcxm', 'claude', true, fp('x')), choice('codex-a', 'codex', false, fp('c')), choice('dcm', 'claude', false, fp('m')), choice('dcx', 'claude', false, fp('z')), choice('dc', 'claude', false, fp('a'))],
  });
  assert.deepEqual(result.map((entry) => entry.id), ['dcx', 'dc']);
});

test('one provider-limit episode switches once, suppresses duplicates, and rearms only after clear', async () => {
  const events = [];
  const switches = [];
  const coordinator = new ProviderLimitFailoverCoordinator((event) => events.push(event));
  const input = { agentId: 'jim', provider: 'claude', reason: 'usage', current: { id: 'dcm', fingerprint: fp('m') }, choices: [choice('dcm', 'claude', false, fp('m')), choice('dcx', 'claude', false, fp('z')), choice('dc', 'claude', false, fp('a'))] };
  const deps = {
    signedIn: async () => true,
    switchTo: async (launcher) => { switches.push(launcher); return { ok: true }; },
  };
  assert.equal((await coordinator.observe(input, deps)).outcome, 'switched');
  assert.deepEqual(switches.map((entry) => entry.id), ['dcx']);
  assert.equal((await coordinator.observe(input, deps)).outcome, 'duplicate');
  assert.equal(switches.length, 1);
  assert.equal(coordinator.clear('jim'), true);
  const nextInput = { ...input, current: { id: 'dcx', fingerprint: fp('z') } };
  assert.equal((await coordinator.observe(nextInput, deps)).outcome, 'switched');
  assert.deepEqual(switches.map((entry) => entry.id), ['dcx', 'dc'], 'the previously exhausted launcher is not reused');
  assert.equal(coordinator.clear('jim'), true);
  const exhaustedInput = { ...input, current: { id: 'dc', fingerprint: fp('a') } };
  assert.equal((await coordinator.observe(exhaustedInput, deps)).outcome, 'no-candidate');
  assert.equal(switches.length, 2);
  assert.deepEqual(events.map((entry) => entry.outcome), ['switched', 'cleared', 'switched', 'cleared', 'no-candidate']);
});

test('no signed-in candidate fails closed and stays latched', async () => {
  const events = [];
  let switches = 0;
  const coordinator = new ProviderLimitFailoverCoordinator((event) => events.push(event));
  const input = { agentId: 'pam', provider: 'claude', reason: 'monthly-spend', current: null, choices: [choice('dc')] };
  const deps = { signedIn: async () => false, switchTo: async () => { switches++; return { ok: true }; } };
  assert.equal((await coordinator.observe(input, deps)).outcome, 'no-candidate');
  assert.equal((await coordinator.observe(input, deps)).outcome, 'duplicate');
  assert.equal(switches, 0);
  assert.equal(events.length, 1);
  assert.deepEqual(Object.keys(events[0]).sort(), ['agentId', 'kind', 'outcome', 'provider', 'reason']);
});

test('failed transition is attempted once and telemetry contains no fingerprint or error body', async () => {
  const events = [];
  let switches = 0;
  const coordinator = new ProviderLimitFailoverCoordinator((event) => events.push(event));
  const input = { agentId: 'kevin', provider: 'claude', reason: 'usage', current: null, choices: [choice('dc')] };
  const deps = { signedIn: async () => true, switchTo: async () => { switches++; return { ok: false, error: 'secret provider detail' }; } };
  assert.equal((await coordinator.observe(input, deps)).outcome, 'failed');
  assert.equal((await coordinator.observe(input, deps)).outcome, 'duplicate');
  assert.equal(switches, 1);
  assert.equal(events[0].launcherId, 'dc');
  assert.ok(!JSON.stringify(events).includes(fp('d')));
  assert.ok(!JSON.stringify(events).includes('secret provider detail'));
});

test('main process wires the classifier and coordinator to a main-owned lifecycle beat', () => {
  const source = fs.readFileSync('src/main/index.ts', 'utf8');
  assert.match(source, /async function runProviderLimitFailoverBeat\(\)/);
  assert.match(source, /classifyProviderLimit\(tail, idleMs\)/);
  assert.match(source, /providerFailover\.observe\(/);
  assert.match(source, /team\.switchAgent\?\.\(agentId/);
  assert.match(source, /providerFailoverTimer = setInterval\(/);
});
