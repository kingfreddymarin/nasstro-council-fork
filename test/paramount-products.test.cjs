// STD-23: unit tests for the products command lane.
'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const ts = require('typescript');
const fs = require('node:fs');

function transpile(srcPath) {
  const src = fs.readFileSync(srcPath, 'utf8');
  const result = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  });
  const mod = { exports: {} };
  const fn = new Function('require', 'module', 'exports', '__filename', '__dirname', result.outputText);
  fn(require, mod, mod.exports, srcPath, path.dirname(srcPath));
  return mod.exports;
}

const { dispatchProducts, productLineForAgent } = transpile(path.join(__dirname, '../src/main/paramount-products.ts'));

function makeDeps(initial = {}) {
  let stored = { items: initial.items ?? [], assignments: initial.assignments ?? {} };
  return {
    productsPreference: () => ({ ...stored }),
    savePreference: (_key, value) => { stored = { ...stored, ...value }; },
    _stored: () => stored,
  };
}

const fail = (code, message) => ({ ok: false, code, message });
const mark = { called: false };
const markWrite = () => { mark.called = true; };

function resetMark() { mark.called = false; }

// ── 1. products.set creates a new product ─────────────────────────────────────
{
  const deps = makeDeps();
  resetMark();
  const r = dispatchProducts({ type: 'products.set', product: { id: 'prd-1', name: 'App' } }, deps, fail, markWrite);
  assert.equal(r, null, 'should return null on success');
  assert.equal(mark.called, true, 'should mark write');
  assert.equal(deps._stored().items.length, 1);
  assert.equal(deps._stored().items[0].name, 'App');
}

// ── 2. products.set updates an existing product ───────────────────────────────
{
  const deps = makeDeps({ items: [{ id: 'prd-1', name: 'Old Name' }] });
  dispatchProducts({ type: 'products.set', product: { id: 'prd-1', name: 'New Name' } }, deps, fail, markWrite);
  assert.equal(deps._stored().items.length, 1);
  assert.equal(deps._stored().items[0].name, 'New Name');
}

// ── 3. products.set rejects blank name ───────────────────────────────────────
{
  const deps = makeDeps();
  const r = dispatchProducts({ type: 'products.set', product: { id: 'prd-1', name: '   ' } }, deps, fail, () => {});
  assert.ok(r && r.code === 'INVALID_INPUT', 'blank name should fail');
}

// ── 4. products.set rejects exceeding cap ─────────────────────────────────────
{
  const items = Array.from({ length: 10 }, (_, i) => ({ id: `prd-${i}`, name: `P${i}` }));
  const deps = makeDeps({ items });
  const r = dispatchProducts({ type: 'products.set', product: { id: 'prd-new', name: 'Extra' } }, deps, fail, () => {});
  assert.ok(r && r.code === 'INVALID_INPUT', 'should reject over cap');
}

// ── 5. products.delete removes product and its assignments ───────────────────
{
  const deps = makeDeps({ items: [{ id: 'prd-1', name: 'App' }], assignments: { 'ag-1': 'prd-1', 'ag-2': 'other' } });
  dispatchProducts({ type: 'products.delete', productId: 'prd-1' }, deps, fail, markWrite);
  assert.equal(deps._stored().items.length, 0);
  assert.ok(!deps._stored().assignments['ag-1'], 'assignment should be removed');
  assert.equal(deps._stored().assignments['ag-2'], 'other', 'other assignment preserved');
}

// ── 6. products.assign updates assignments ────────────────────────────────────
{
  const deps = makeDeps({ items: [{ id: 'prd-1', name: 'App' }] });
  dispatchProducts({ type: 'products.assign', assignments: { 'ag-1': 'prd-1' } }, deps, fail, markWrite);
  assert.equal(deps._stored().assignments['ag-1'], 'prd-1');
}

// ── 7. products.assign null unassigns ─────────────────────────────────────────
{
  const deps = makeDeps({ items: [{ id: 'prd-1', name: 'App' }], assignments: { 'ag-1': 'prd-1' } });
  dispatchProducts({ type: 'products.assign', assignments: { 'ag-1': null } }, deps, fail, markWrite);
  assert.ok(!deps._stored().assignments['ag-1'], 'null should unassign');
}

// ── 8. products.assign rejects unknown product ────────────────────────────────
{
  const deps = makeDeps({ items: [] });
  const r = dispatchProducts({ type: 'products.assign', assignments: { 'ag-1': 'does-not-exist' } }, deps, fail, () => {});
  assert.ok(r && r.code === 'NOT_FOUND', 'unknown product should fail');
}

// ── productLineForAgent tests ──────────────────────────────────────────────
{
  // ── 9. returns empty string when agent is unassigned ──────────────────────
  {
    const r = productLineForAgent('ag-x', { products: { items: [{ id: 'prd-1', name: 'App' }], assignments: {} } });
    assert.equal(r, '', 'unassigned agent should produce empty string');
  }

  // ── 10. returns PRODUCT line with name only ────────────────────────────────
  {
    const r = productLineForAgent('ag-1', { products: { items: [{ id: 'prd-1', name: 'App' }], assignments: { 'ag-1': 'prd-1' } } });
    assert.equal(r, 'PRODUCT: App', 'name only');
  }

  // ── 11. includes repo and description ─────────────────────────────────────
  {
    const r = productLineForAgent('ag-1', {
      products: {
        items: [{ id: 'prd-1', name: 'App', repo: 'my-repo', description: 'The main app' }],
        assignments: { 'ag-1': 'prd-1' },
      },
    });
    assert.equal(r, 'PRODUCT: App (my-repo) — The main app');
  }

  // ── 12. omits empty repo/description ──────────────────────────────────────
  {
    const r = productLineForAgent('ag-1', {
      products: {
        items: [{ id: 'prd-1', name: 'App', repo: '', description: '' }],
        assignments: { 'ag-1': 'prd-1' },
      },
    });
    assert.equal(r, 'PRODUCT: App', 'empty repo/desc should be omitted');
  }

  // ── 13. returns empty string when prefs has no products key ───────────────
  {
    const r = productLineForAgent('ag-1', {});
    assert.equal(r, '', 'no products key should produce empty string');
  }

  console.log('productLineForAgent tests: 5/5 passed');
}

console.log('paramount-products.test: 8/8 + productLineForAgent: 5/5 — all 13 passed');
