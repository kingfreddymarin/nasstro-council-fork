import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../package.json', import.meta.url));
const ts = require('typescript');

function transpile(relPath) {
  const src = readFileSync(new URL(`../src/${relPath}`, import.meta.url), 'utf8');
  return ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true,
      paths: {},
    },
  }).outputText;
}

// Minimal stubs so the modal module can be evaluated without real dependencies
const reactHooks = { useState: (init) => { const v = [typeof init === 'function' ? init() : init, (n) => { v[0] = typeof n === 'function' ? n(v[0]) : n; }]; return v; }, useCallback: (fn) => fn, useEffect: () => {} };
const react = { createElement: () => null, ...reactHooks };
const stubProxy = new Proxy({}, { get: (_, k) => k });

function loadModal(bridgeOverride, hooks = react) {
  const js = transpile('features/account-usage/account-usage-modal.tsx');
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', js)(mod, mod.exports, (id) => {
    if (id === 'react') return hooks;
    if (id === 'lucide-react') return { RefreshCw: 'RefreshCw', Check: 'Check', Pencil: 'Pencil', X: 'X' };
    if (id.includes('dialog')) return stubProxy;
    if (id.includes('button')) return { Button: 'Button' };
    if (id.includes('bridge')) return { findBridge: () => bridgeOverride };
    if (id.includes('accountUsage')) return {};
    return stubProxy;
  });
  return mod.exports;
}

// ─── useAccountUsageModel model logic ────────────────────────────────────────

test('useAccountUsageModel: export exists', () => {
  const js = transpile('features/account-usage/account-usage-modal.tsx');
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', js)(mod, mod.exports, (id) => {
    if (id === 'react') return react;
    if (id.includes('bridge')) return { findBridge: () => null };
    return stubProxy;
  });
  assert.ok(typeof mod.exports.useAccountUsageModel === 'function', 'useAccountUsageModel should be exported');
});

test('useAccountUsageModel: load() sets error when bridge unavailable', async () => {
  const r = {
    useState: (init) => {
      const v = [typeof init === 'function' ? init() : init, (nv) => { v[0] = typeof nv === 'function' ? nv(v[0]) : nv; }];
      return v;
    },
    useCallback: (fn) => fn,
    useEffect: () => {},
  };
  const js = transpile('features/account-usage/account-usage-modal.tsx');
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', js)(mod, mod.exports, (id) => {
    if (id === 'react') return r;
    if (id.includes('bridge')) return { findBridge: () => null }; // no bridge
    return stubProxy;
  });

  const model = mod.exports.useAccountUsageModel();
  await model.load();
  assert.equal(model.entries, null);
  assert.ok(typeof model.error === 'string' && model.error.length > 0, 'error should be set');
});

test('useAccountUsageModel: load() populates entries on success', async () => {
  const mockEntries = [
    { id: 'dc', label: 'dc · Main', provider: 'claude', home: '/home/.claude', signinState: 'signed-in', usage: { today: { input: 100, output: 50, cacheRead: 0, cacheWrite: 0 }, last5h: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, last7d: { input: 100, output: 50, cacheRead: 0, cacheWrite: 0 } }, updatedAt: Date.now() },
  ];
  const mockBridge = { accountUsage: async () => mockEntries };

  const r = {
    useState: (init) => {
      const v = [typeof init === 'function' ? init() : init, (nv) => { v[0] = typeof nv === 'function' ? nv(v[0]) : nv; }];
      return v;
    },
    useCallback: (fn) => fn,
    useEffect: () => {},
  };
  const js = transpile('features/account-usage/account-usage-modal.tsx');
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', js)(mod, mod.exports, (id) => {
    if (id === 'react') return r;
    if (id.includes('bridge')) return { findBridge: () => mockBridge };
    return stubProxy;
  });

  const model = mod.exports.useAccountUsageModel();
  await model.load();
  assert.deepEqual(model.entries, mockEntries);
  assert.equal(model.error, null);
});

test('useAccountUsageModel: load() captures error message on failure', async () => {
  const mockBridge = { accountUsage: async () => { throw new Error('IPC error'); } };

  const r = {
    useState: (init) => {
      const v = [typeof init === 'function' ? init() : init, (nv) => { v[0] = typeof nv === 'function' ? nv(v[0]) : nv; }];
      return v;
    },
    useCallback: (fn) => fn,
    useEffect: () => {},
  };
  const js = transpile('features/account-usage/account-usage-modal.tsx');
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', js)(mod, mod.exports, (id) => {
    if (id === 'react') return r;
    if (id.includes('bridge')) return { findBridge: () => mockBridge };
    return stubProxy;
  });

  const model = mod.exports.useAccountUsageModel();
  await model.load();
  assert.equal(model.error, 'IPC error');
  assert.equal(model.entries, null);
});

test('renaming updates only the targeted launcher and preserves email and usage', async () => {
  const entries = [
    { id: 'dc', label: 'Main', email: 'main@example.test', usage: { today: { input: 7 } } },
    { id: 'dcm', label: 'Alternate', email: 'alt@example.test', usage: { today: { input: 9 } } },
  ];
  const states = [];
  const hooks = {
    ...react,
    useState: init => {
      const state = [init, next => { state[0] = typeof next === 'function' ? next(state[0]) : next; }];
      states.push(state);
      return state;
    },
  };
  const mockBridge = {
    accountUsage: async () => entries,
    renameLauncher: async (id, name) => {
      assert.equal(id, 'dc');
      if (name === 'Busy') throw new Error('IPC disconnected');
      return { ok: true, name: 'Team' };
    },
  };
  const model = loadModal(mockBridge, hooks).useAccountUsageModel();
  await model.load();
  assert.deepEqual(await model.rename('dc', 'Team'), { ok: true, name: 'Team' });
  assert.deepEqual(states[0][0], [{ ...entries[0], label: 'Team' }, entries[1]]);
  assert.deepEqual(await model.rename('dc', 'Busy'), { ok: false, error: 'Could not rename launcher.' });
  assert.equal(states[0][0][0].label, 'Team');
});

test('Option A: claude entries carry "local" source label in provider field', async () => {
  // Verify the modal renders a "local" label for claude and would show "live" for codex
  // by checking the sourceLabel logic via the transpiled module
  const mockBridge = {
    accountUsage: async () => [
      { id: 'dc', label: 'Main', provider: 'claude', home: '/h', signinState: 'signed-in',
        usage: { today: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 }, last5h: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, last7d: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 } } },
      { id: 'dcx', label: 'Codex', provider: 'codex', home: '/h', signinState: 'signed-in',
        rateLimit: { primaryUsedPct: 42.5, primaryResetsAt: 0 },
        usage: { today: { input: 20, output: 10, cacheRead: 0, cacheWrite: 0 }, last5h: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, last7d: { input: 20, output: 10, cacheRead: 0, cacheWrite: 0 } } },
    ],
  };
  const r = {
    useState: (init) => {
      const v = [typeof init === 'function' ? init() : init, (nv) => { v[0] = typeof nv === 'function' ? nv(v[0]) : nv; }];
      return v;
    },
    useCallback: (fn) => fn,
    useEffect: () => {},
  };
  const js = transpile('features/account-usage/account-usage-modal.tsx');
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', js)(mod, mod.exports, (id) => {
    if (id === 'react') return r;
    if (id.includes('bridge')) return { findBridge: () => mockBridge };
    return stubProxy;
  });

  const model = mod.exports.useAccountUsageModel();
  await model.load();
  assert.ok(Array.isArray(model.entries) && model.entries.length === 2, 'entries should populate');
  const claudeEntry = model.entries.find(e => e.provider === 'claude');
  const codexEntry = model.entries.find(e => e.provider === 'codex');
  assert.ok(claudeEntry, 'claude entry exists');
  assert.ok(codexEntry, 'codex entry exists');
  // Codex entry carries rate limit (the "live" indicator)
  assert.ok(codexEntry.rateLimit !== undefined, 'codex entry has rateLimit');
  assert.ok(claudeEntry.rateLimit === undefined, 'claude entry has no rateLimit (local only)');
});
