// NSC-269: team graph size selection (S/M/L/XL) and node position locking.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../package.json', import.meta.url));
const ts = require('typescript');
const src = readFileSync(new URL('../src/features/team/graph-model.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;

// Stub localStorage so the module initialises cleanly in Node.
let store = {};
global.localStorage = {
  getItem: (k) => Object.hasOwn(store, k) ? store[k] : null,
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
};
function clearStore() { store = {}; }

const mod = { exports: {} };
new Function('module', 'exports', 'require', js)(mod, mod.exports, require);

const {
  GRAPH_SIZE_OPTIONS,
  DEFAULT_GRAPH_SIZE,
  readGraphSize,
  readLocks,
  serializeLocks,
} = mod.exports;

// ── GRAPH_SIZE_OPTIONS ────────────────────────────────────────────────────────

test('GRAPH_SIZE_OPTIONS has four entries: S M L XL', () => {
  assert.equal(GRAPH_SIZE_OPTIONS.length, 4);
  assert.deepEqual(GRAPH_SIZE_OPTIONS.map((o) => o.key), ['sm', 'md', 'lg', 'xl']);
  assert.deepEqual(GRAPH_SIZE_OPTIONS.map((o) => o.label), ['S', 'M', 'L', 'XL']);
});

test('sizes are strictly ascending in width', () => {
  for (let i = 1; i < GRAPH_SIZE_OPTIONS.length; i++) {
    assert.ok(GRAPH_SIZE_OPTIONS[i].width > GRAPH_SIZE_OPTIONS[i - 1].width,
      `${GRAPH_SIZE_OPTIONS[i].key} width should be greater than ${GRAPH_SIZE_OPTIONS[i - 1].key}`);
  }
});

test('DEFAULT_GRAPH_SIZE is one of the option keys', () => {
  assert.ok(GRAPH_SIZE_OPTIONS.some((o) => o.key === DEFAULT_GRAPH_SIZE));
});

// ── readGraphSize ─────────────────────────────────────────────────────────────

test('readGraphSize returns DEFAULT_GRAPH_SIZE when localStorage is empty', () => {
  clearStore();
  assert.equal(readGraphSize('floor:a'), DEFAULT_GRAPH_SIZE);
});

test('readGraphSize returns the saved key when it matches a valid option', () => {
  clearStore();
  store['floor:a:size'] = 'xl';
  assert.equal(readGraphSize('floor:a'), 'xl');
});

test('readGraphSize returns DEFAULT_GRAPH_SIZE for an unrecognised saved value', () => {
  clearStore();
  store['floor:a:size'] = 'gigantic';
  assert.equal(readGraphSize('floor:a'), DEFAULT_GRAPH_SIZE);
});

test('readGraphSize is scoped by storageKey (different floors are independent)', () => {
  clearStore();
  store['floor:a:size'] = 'lg';
  store['floor:b:size'] = 'sm';
  assert.equal(readGraphSize('floor:a'), 'lg');
  assert.equal(readGraphSize('floor:b'), 'sm');
});

// ── serializeLocks ────────────────────────────────────────────────────────────

test('serializeLocks produces valid JSON array', () => {
  const json = serializeLocks(new Set(['agent:b', 'agent:a']));
  assert.doesNotThrow(() => JSON.parse(json));
  assert.ok(Array.isArray(JSON.parse(json)));
});

test('serializeLocks sorts the ids for stable output', () => {
  const a = serializeLocks(new Set(['agent:b', 'agent:a', 'card:x']));
  const b = serializeLocks(new Set(['card:x', 'agent:a', 'agent:b']));
  assert.equal(a, b);
  assert.deepEqual(JSON.parse(a), ['agent:a', 'agent:b', 'card:x']);
});

test('serializeLocks produces "[]" for an empty set', () => {
  assert.equal(serializeLocks(new Set()), '[]');
});

// ── readLocks ─────────────────────────────────────────────────────────────────

test('readLocks returns empty Set when localStorage is empty', () => {
  clearStore();
  const s = readLocks('floor:a');
  assert.ok(s instanceof Set);
  assert.equal(s.size, 0);
});

test('readLocks restores saved ids as a Set', () => {
  clearStore();
  store['floor:a:locked'] = JSON.stringify(['agent:a', 'card:x']);
  const s = readLocks('floor:a');
  assert.ok(s.has('agent:a'));
  assert.ok(s.has('card:x'));
  assert.equal(s.size, 2);
});

test('readLocks returns empty Set for malformed JSON', () => {
  clearStore();
  store['floor:a:locked'] = 'not-json{{{';
  assert.equal(readLocks('floor:a').size, 0);
});

test('readLocks returns empty Set when stored value is not an array', () => {
  clearStore();
  store['floor:a:locked'] = JSON.stringify({ id: 'agent:a' });
  assert.equal(readLocks('floor:a').size, 0);
});

test('readLocks round-trips through serializeLocks', () => {
  clearStore();
  const original = new Set(['agent:a', 'automation:t1', 'card:NSC-1']);
  store['floor:a:locked'] = serializeLocks(original);
  const restored = readLocks('floor:a');
  assert.deepEqual([...restored].sort(), [...original].sort());
});
