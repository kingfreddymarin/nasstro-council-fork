// NSC-266: Gather status — read-only summary from store data + hive files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../package.json', import.meta.url));
const ts = require('typescript');
const src = readFileSync(new URL('../src/features/home/gather-status.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const mod = { exports: {} };
new Function('module', 'exports', 'require', js)(mod, mod.exports, require);

const { formatPlanProgress, extractBoardMentions, buildSections } = mod.exports;

// ── helpers ───────────────────────────────────────────────────────────────────

const agent = (id, extra = {}) => ({ id, name: id, initials: id[0].toUpperCase(), role: 'worker', status: 'idle', doing: '', engine: '', model: '', level: 0, color: '', step: 0, steps: 0, tokensUsed: 0, tokensCap: 100, tokensIn: 0, tokensOut: 0, tokensCached: 0, contextPct: null, bundle: '', skills: [], mcps: [], rules: [], ...extra });
const card = (key, agentId, status = 'todo', extra = {}) => ({ key, title: `Title ${key}`, status, priority: '', agentId, created: '', createdBy: '', updated: '', description: '', plan: [], doneMeans: [], tags: [], refs: [], tokens: 0, origin: '', people: [], ...extra });
const objective = (id, owner, cardKeys = [], extra = {}) => ({ id, title: `Obj ${id}`, why: 'Because', owner, cardKeys, health: 'on-track', ...extra });

// ── formatPlanProgress ────────────────────────────────────────────────────────

test('formatPlanProgress returns "No plan steps." for empty array', () => {
  assert.equal(formatPlanProgress([]), 'No plan steps.');
});

test('formatPlanProgress returns all-zero when no steps are done', () => {
  const result = formatPlanProgress([{ state: 'todo' }, { state: 'doing' }]);
  assert.match(result, /^0 \/ 2/);
  assert.match(result, /0%/);
});

test('formatPlanProgress counts done steps correctly', () => {
  const plan = [{ state: 'done' }, { state: 'done' }, { state: 'todo' }, { state: 'blocked' }];
  const result = formatPlanProgress(plan);
  assert.match(result, /^2 \/ 4/);
  assert.match(result, /50%/);
});

test('formatPlanProgress returns 100% when all done', () => {
  const result = formatPlanProgress([{ state: 'done' }, { state: 'done' }]);
  assert.match(result, /^2 \/ 2/);
  assert.match(result, /100%/);
});

// ── extractBoardMentions ──────────────────────────────────────────────────────

test('extractBoardMentions returns "" when board is empty', () => {
  assert.equal(extractBoardMentions('', ['NSC-1']), '');
});

test('extractBoardMentions returns "" when no terms match', () => {
  assert.equal(extractBoardMentions('some line\nanother line', ['zzznomatch']), '');
});

test('extractBoardMentions matches case-insensitively', () => {
  const result = extractBoardMentions('NSC-1 is blocked\nAll good', ['nsc-1']);
  assert.equal(result, 'NSC-1 is blocked');
});

test('extractBoardMentions returns at most 10 lines', () => {
  const board = Array.from({ length: 15 }, (_, i) => `NSC-1 mention ${i}`).join('\n');
  const lines = extractBoardMentions(board, ['NSC-1']).split('\n');
  assert.equal(lines.length, 10);
});

test('extractBoardMentions matches any of multiple terms', () => {
  const board = 'alpha line\nbeta line\ngamma line';
  const result = extractBoardMentions(board, ['alpha', 'gamma']);
  assert.match(result, /alpha/);
  assert.match(result, /gamma/);
  assert.ok(!result.includes('beta'));
});

// ── buildSections (objective) ─────────────────────────────────────────────────

test('buildSections objective: returns error section when objective not found', () => {
  const sections = buildSections({ kind: 'objective', id: 'unknown' }, [], [], []);
  assert.equal(sections.length, 1);
  assert.match(sections[0].body, /not found/i);
});

test('buildSections objective: includes title, health, owner in first section', () => {
  const a = agent('ann', { name: 'Ann' });
  const o = objective('o1', 'ann', []);
  const sections = buildSections({ kind: 'objective', id: 'o1' }, [o], [], [a]);
  const first = sections[0];
  assert.match(first.body, /Obj o1/);
  assert.match(first.body, /on-track/);
  assert.match(first.body, /Ann/);
});

test('buildSections objective: progress section shows card and plan counts', () => {
  const a = agent('ann');
  const c1 = card('C-1', 'ann', 'done', { plan: [{ state: 'done' }, { state: 'done' }] });
  const c2 = card('C-2', 'ann', 'blocked', { plan: [{ state: 'doing' }] });
  const o = objective('o1', 'ann', ['C-1', 'C-2']);
  const sections = buildSections({ kind: 'objective', id: 'o1' }, [o], [c1, c2], [a]);
  const prog = sections.find((s) => s.title === 'Progress');
  assert.ok(prog, 'Progress section missing');
  assert.match(prog.body, /2 total/);
  assert.match(prog.body, /1 done/);
  assert.match(prog.body, /1 blocked/);
  assert.match(prog.body, /2 \/ 3/); // 2 done out of 3 total steps
});

test('buildSections objective: board section absent when boardMd undefined', () => {
  const a = agent('ann');
  const o = objective('o1', 'ann', []);
  const sections = buildSections({ kind: 'objective', id: 'o1' }, [o], [], [a]);
  assert.ok(!sections.some((s) => s.title === 'Board mentions'));
});

test('buildSections objective: board section present when boardMd provided', () => {
  const a = agent('ann');
  const o = objective('o1', 'ann', []);
  const sections = buildSections({ kind: 'objective', id: 'o1' }, [o], [], [a], { boardMd: 'Obj o1 is on track', handoffMd: null, memoryMd: null });
  const board = sections.find((s) => s.title === 'Board mentions');
  assert.ok(board, 'Board mentions section missing');
  assert.match(board.body, /Obj o1/);
});

// ── buildSections (card) ──────────────────────────────────────────────────────

test('buildSections card: returns error section when card not found', () => {
  const sections = buildSections({ kind: 'card', id: 'MISSING-1' }, [], [], []);
  assert.equal(sections.length, 1);
  assert.match(sections[0].body, /not found/i);
});

test('buildSections card: first section has key, title, status, assignee', () => {
  const a = agent('ann', { name: 'Ann' });
  const c = card('NSC-1', 'ann', 'blocked', { title: 'Fix the bug', priority: 'P1' });
  const sections = buildSections({ kind: 'card', id: 'NSC-1' }, [], [c], [a]);
  const first = sections[0];
  assert.match(first.title, /NSC-1/); // key is in the section title
  assert.match(first.body, /Fix the bug/);
  assert.match(first.body, /blocked/);
  assert.match(first.body, /Ann/);
  assert.match(first.body, /P1/);
});

test('buildSections card: handoff section shows "Not found." when handoffMd is null', () => {
  const c = card('NSC-2', 'ann', 'todo');
  const sections = buildSections({ kind: 'card', id: 'NSC-2' }, [], [c], [], { handoffMd: null });
  const handoff = sections.find((s) => s.title.includes('handoff'));
  assert.ok(handoff, 'handoff section missing');
  assert.match(handoff.body, /Not found/);
});
