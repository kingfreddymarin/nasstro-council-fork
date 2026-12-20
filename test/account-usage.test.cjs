const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const load = require('./load-ts.cjs');
const { readAccountUsage, getAccountUsageList, clearAccountUsageCache, readFileCachedForTest } = load('src/main/account-usage.ts');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'account-usage-test-'));
  t.after(() => { clearAccountUsageCache(); fs.rmSync(root, { recursive: true, force: true }); });
  return root;
}

function ts(offset = 0) {
  return new Date(Date.now() + offset).toISOString();
}

// ─── Claude transcript parsing ────────────────────────────────────────────────

test('readAccountUsage: returns zeros for missing projects dir', t => {
  const root = fixture(t);
  const result = readAccountUsage(root, 'claude');
  assert.equal(result.usage.today.input, 0);
  assert.equal(result.usage.today.output, 0);
  assert.equal(result.rateLimit, undefined);
});

test('readAccountUsage: parses claude transcript tokens', t => {
  const root = fixture(t);
  const proj = path.join(root, 'projects', 'abc');
  fs.mkdirSync(proj, { recursive: true });
  const file = path.join(proj, 'session.jsonl');
  const rec = { type: 'assistant', timestamp: ts(), message: { usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 20, cache_creation_input_tokens: 10 } } };
  fs.writeFileSync(file, JSON.stringify(rec) + '\n');
  const result = readAccountUsage(root, 'claude');
  assert.equal(result.usage.today.input, 100);
  assert.equal(result.usage.today.output, 50);
  assert.equal(result.usage.today.cacheRead, 20);
  assert.equal(result.usage.today.cacheWrite, 10);
  assert.equal(result.rateLimit, undefined);
});

test('readAccountUsage: parses codex session tokens and rate_limits', t => {
  const root = fixture(t);
  const now = Date.now();
  const d = new Date(now);
  const yyyy = String(d.getFullYear());
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const sessDir = path.join(root, 'sessions', yyyy, mm, dd);
  fs.mkdirSync(sessDir, { recursive: true });
  const file = path.join(sessDir, 'session.jsonl');
  const rec = {
    type: 'event_msg',
    timestamp: ts(),
    payload: {
      type: 'token_count',
      info: { last_token_usage: { input_tokens: 200, output_tokens: 80, cached_input_tokens: 30, cache_write_input_tokens: 5 } },
      rate_limits: { primary: { used_percent: 55.5, resets_at: 1234567890 } },
    },
  };
  fs.writeFileSync(file, JSON.stringify(rec) + '\n');
  const result = readAccountUsage(root, 'codex');
  assert.equal(result.usage.today.input, 200);
  assert.equal(result.usage.today.output, 80);
  assert.equal(result.rateLimit?.primaryUsedPct, 55.5);
  assert.equal(result.rateLimit?.primaryResetsAt, 1234567890);
});

test('readAccountUsage: excludes events before today window', t => {
  const root = fixture(t);
  const proj = path.join(root, 'projects', 'abc');
  fs.mkdirSync(proj, { recursive: true });
  const file = path.join(proj, 'session.jsonl');
  // Yesterday's record
  const yesterday = ts(-25 * 60 * 60 * 1000);
  const old = { type: 'assistant', timestamp: yesterday, message: { usage: { input_tokens: 999, output_tokens: 999, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } };
  // Today's record
  const today = { type: 'assistant', timestamp: ts(), message: { usage: { input_tokens: 7, output_tokens: 3, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } };
  fs.writeFileSync(file, JSON.stringify(old) + '\n' + JSON.stringify(today) + '\n');
  const result = readAccountUsage(root, 'claude');
  assert.equal(result.usage.today.input, 7, 'today should exclude yesterday events');
  assert.equal(result.usage.last7d.input, 7 + 999, 'last7d should include both');
});

// ─── getAccountUsageList ──────────────────────────────────────────────────────

test('getAccountUsageList: returns entry per profile with sign-in state', t => {
  const root = fixture(t);
  const profiles = [
    { id: 'dc', provider: 'claude', label: 'Main', home: root, email: 'x@example.com' },
  ];
  const statusFn = () => ({ state: 'signed-in' });
  const result = getAccountUsageList(profiles, statusFn);
  assert.equal(result.length, 1);
  assert.equal(result[0].signinState, 'signed-in');
  assert.equal(result[0].email, 'x@example.com');
});

test('getAccountUsageList: unknown provider gets unknown signinState and zero usage', t => {
  const root = fixture(t);
  const profiles = [{ id: 'xx', provider: 'unknown', label: 'X', home: root }];
  const result = getAccountUsageList(profiles, () => ({ state: 'unknown' }));
  assert.equal(result[0].signinState, 'unknown');
  assert.equal(result[0].usage.today.input, 0);
});

// ─── Incremental cache ────────────────────────────────────────────────────────

test('readFileCachedForTest: appended bytes accumulate without re-reading old lines', t => {
  const root = fixture(t);
  const file = path.join(root, 'test.jsonl');
  const events = [];
  const fakeParser = (text, entry) => {
    for (const line of text.split('\n')) {
      if (line.trim()) entry.events.push({ ts: Date.now(), input: 1, output: 0, cacheRead: 0, cacheWrite: 0 });
    }
  };

  // Write 2 lines
  fs.writeFileSync(file, 'line1\nline2\n');
  const entry1 = readFileCachedForTest(file, fakeParser);
  assert.equal(entry1.events.length, 2);

  // Append 1 more line
  fs.appendFileSync(file, 'line3\n');
  const entry2 = readFileCachedForTest(file, fakeParser);
  assert.equal(entry2.events.length, 3, 'should have accumulated all 3 events');
});
