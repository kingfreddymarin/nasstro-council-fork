// STD-23: unit tests for productsOf / productAssignmentsOf / MAX_PRODUCTS.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(new URL('../../package.json', import.meta.url));
const ts = require('typescript');

function transpile(relPath) {
  const src = readFileSync(new URL(`../src/${relPath}`, import.meta.url), 'utf8');
  return ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true, paths: {} },
  }).outputText;
}

function loadModule(relPath) {
  const code = transpile(relPath);
  const mod = { exports: {} };
  const fn = new Function('require', 'module', 'exports', code);
  fn(require, mod, mod.exports);
  return mod.exports;
}

const { productsOf, productAssignmentsOf, MAX_PRODUCTS } = loadModule('data/products.ts');

// ── 1. productsOf returns empty array for undefined ───────────────────────────
{
  assert.deepEqual(productsOf(undefined), []);
  assert.deepEqual(productsOf(null), []);
  assert.deepEqual(productsOf({}), []);
}

// ── 2. productsOf parses valid items ──────────────────────────────────────────
{
  const raw = { items: [{ id: 'prd-1', name: 'App', repo: 'my-repo' }, { id: 'prd-2', name: 'Site' }] };
  const result = productsOf(raw);
  assert.equal(result.length, 2);
  assert.equal(result[0].name, 'App');
  assert.equal(result[0].repo, 'my-repo');
  assert.equal(result[1].id, 'prd-2');
}

// ── 3. productsOf drops malformed entries silently ────────────────────────────
{
  const raw = { items: [null, { id: '', name: 'No id' }, { id: 'prd-1', name: '' }, { id: 'prd-2', name: 'Valid' }] };
  const result = productsOf(raw);
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 'prd-2');
}

// ── 4. productsOf caps at MAX_PRODUCTS ────────────────────────────────────────
{
  const items = Array.from({ length: MAX_PRODUCTS + 5 }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));
  assert.equal(productsOf({ items }).length, MAX_PRODUCTS);
}

// ── 5. productAssignmentsOf parses valid assignments ─────────────────────────
{
  const raw = { assignments: { 'ag-1': 'prd-1', 'ag-2': 'prd-2' } };
  const result = productAssignmentsOf(raw);
  assert.equal(result['ag-1'], 'prd-1');
  assert.equal(result['ag-2'], 'prd-2');
}

// ── 6. productAssignmentsOf drops empty string values ────────────────────────
{
  const raw = { assignments: { 'ag-1': 'prd-1', 'ag-2': '' } };
  const result = productAssignmentsOf(raw);
  assert.ok(!result['ag-2'], 'empty string should be dropped');
}

// ── 7. productAssignmentsOf returns empty on missing ─────────────────────────
{
  assert.deepEqual(productAssignmentsOf(undefined), {});
  assert.deepEqual(productAssignmentsOf({}), {});
}

console.log('products.test: 7/7 passed');
