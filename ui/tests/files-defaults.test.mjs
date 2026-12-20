// NSC-268: Files page defaults to Paramount root; paths from anywhere in the app
// open inside Files; Show in Finder is wired to revealPath.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// Transpile file-viewer-utils.ts — no React, no DOM, pure helpers only.
const require = createRequire(new URL('../../package.json', import.meta.url));
const ts = require('typescript');
const src = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const js = ts.transpileModule(src('../src/features/files/file-viewer-utils.ts'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const mod = { exports: {} };
new Function('module', 'exports', 'require', js)(mod, mod.exports, require);

const { resolveInitialRoot, splitFilePath } = mod.exports;

// ── resolveInitialRoot ────────────────────────────────────────────────────────
// Priority: urlPath → harnessHome → null  (no localStorage)

test('resolveInitialRoot picks urlPath first', () => {
  assert.equal(resolveInitialRoot('/url/path', '/hive'), '/url/path');
});

test('resolveInitialRoot falls back to harnessHome when no urlPath', () => {
  assert.equal(resolveInitialRoot(null, '/hive'), '/hive');
  assert.equal(resolveInitialRoot(undefined, '/hive'), '/hive');
});

test('resolveInitialRoot returns null when both are null', () => {
  assert.equal(resolveInitialRoot(null, null), null);
  assert.equal(resolveInitialRoot(undefined, null), null);
});

test('resolveInitialRoot returns urlPath even when harnessHome is set', () => {
  assert.equal(resolveInitialRoot('/explicit/path', '/hive'), '/explicit/path');
});

test('resolveInitialRoot passes empty string through (callers must coerce before passing)', () => {
  // ?? only guards null/undefined, not ''. FilesPage does `get('path') || null`
  // so empty string never reaches resolveInitialRoot; the function does not second-guess its input.
  assert.equal(resolveInitialRoot('', '/hive'), '');
});

// ── splitFilePath ─────────────────────────────────────────────────────────────
// Used when a file path (not a directory) is navigated to in Files.

test('splitFilePath derives root and name from an absolute unix path', () => {
  const { root, name } = splitFilePath('/Users/x/hive/agents/jim/handoff.md');
  assert.equal(root, '/Users/x/hive/agents/jim');
  assert.equal(name, 'handoff.md');
});

test('splitFilePath returns "/" as root for a root-level file', () => {
  const { root, name } = splitFilePath('/LICENCE');
  assert.equal(root, '/');
  assert.equal(name, 'LICENCE');
});

test('splitFilePath returns "/" as root when path has no slash', () => {
  const { root, name } = splitFilePath('file.txt');
  assert.equal(root, '/');
  assert.equal(name, 'file.txt');
});

test('splitFilePath handles deeply nested paths', () => {
  const { root, name } = splitFilePath('/a/b/c/d/e.ts');
  assert.equal(root, '/a/b/c/d');
  assert.equal(name, 'e.ts');
});

// ── OpenWith local path guard ─────────────────────────────────────────────────
// The guard in external-link.tsx that decides whether OpenWith renders at all.
// This test validates the expected regex behaviour; it must stay in sync with
// the regex in external-link.tsx.

test('OpenWith local path guard matches absolute unix, Windows and UNC paths', () => {
  const LOCAL_PATH = /^(?:\/|[a-z]:[\\/]|\\\\)/i;
  assert.ok(LOCAL_PATH.test('/Users/x/hive'));
  assert.ok(LOCAL_PATH.test('/hive'));
  assert.ok(LOCAL_PATH.test('C:\\Users\\x'));
  assert.ok(LOCAL_PATH.test('c:/users/x'));
  assert.ok(LOCAL_PATH.test('\\\\server\\share'));
  assert.ok(!LOCAL_PATH.test('https://example.com'));
  assert.ok(!LOCAL_PATH.test('relative/path'));
  assert.ok(!LOCAL_PATH.test(''));
});
