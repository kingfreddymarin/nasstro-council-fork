/** Account-level token-usage reader. Main-process only.
 *
 *  Scans transcript JSONL files for each discovered account and returns
 *  time-windowed token totals (today, last 5 h, last 7 d).
 *
 *  Performance contract: incremental byte-offset caching means steady-state
 *  calls are stat + partial-read only; never blocks the 4-second snapshot. */
import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import path from 'node:path';
import type { AccountRateLimit, AccountTokens, AccountUsageEntry, AccountUsageWindows } from '../shared/accountUsage';
export type { AccountRateLimit, AccountTokens, AccountUsageEntry, AccountUsageWindows } from '../shared/accountUsage';

// ─── Token-event record (one per assistant message / Codex turn) ──────────────

interface TokenEvent {
  ts: number;    // Date.parse(timestamp) in ms
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

// ─── Per-file incremental cache ───────────────────────────────────────────────

interface FileCacheEntry {
  offset: number;
  size: number;
  mtimeMs: number;
  events: TokenEvent[];
  latestRateLimit?: AccountRateLimit;
}

const fileCache = new Map<string, FileCacheEntry>();
const CACHE_MAX = 4096;

export function clearAccountUsageCache(): void {
  fileCache.clear();
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function zeroTokens(): AccountTokens {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
}

function num(v: unknown): number {
  return typeof v === 'number' && isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

// ─── JSONL parsers (append-only; called on each new slice) ───────────────────

function parseClaudeLines(text: string, entry: FileCacheEntry): void {
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    let rec: { type?: unknown; timestamp?: unknown; message?: { usage?: Record<string, unknown> } };
    try { rec = JSON.parse(t); } catch { continue; }
    if (rec.type !== 'assistant') continue;
    const u = rec.message?.usage;
    if (!u) continue;
    const ts = typeof rec.timestamp === 'string' ? Date.parse(rec.timestamp) : NaN;
    if (!isFinite(ts)) continue;
    entry.events.push({
      ts,
      input: num(u.input_tokens),
      output: num(u.output_tokens),
      cacheRead: num(u.cache_read_input_tokens),
      cacheWrite: num(u.cache_creation_input_tokens),
    });
  }
}

function parseCodexLines(text: string, entry: FileCacheEntry): void {
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    let rec: {
      type?: unknown; timestamp?: unknown;
      payload?: {
        type?: unknown;
        info?: { last_token_usage?: Record<string, unknown> };
        rate_limits?: {
          primary?: { used_percent?: unknown; resets_at?: unknown };
          secondary?: { used_percent?: unknown; resets_at?: unknown };
        };
      };
    };
    try { rec = JSON.parse(t); } catch { continue; }
    if (rec.type !== 'event_msg') continue;
    const p = rec.payload;
    if (!p || p.type !== 'token_count') continue;
    const ts = typeof rec.timestamp === 'string' ? Date.parse(rec.timestamp) : NaN;
    if (!isFinite(ts)) continue;
    const u = p.info?.last_token_usage;
    if (u) {
      entry.events.push({
        ts,
        input: num(u.input_tokens),
        output: num(u.output_tokens),
        cacheRead: num(u.cached_input_tokens),
        cacheWrite: num(u.cache_write_input_tokens),
      });
    }
    // Track the latest rate-limit snapshot from this file
    const rl = p.rate_limits;
    if (rl?.primary) {
      entry.latestRateLimit = {
        primaryUsedPct: typeof rl.primary.used_percent === 'number' ? rl.primary.used_percent : 0,
        primaryResetsAt: typeof rl.primary.resets_at === 'number' ? rl.primary.resets_at : 0,
        ...(rl.secondary ? {
          secondaryUsedPct: typeof rl.secondary.used_percent === 'number' ? rl.secondary.used_percent : undefined,
          secondaryResetsAt: typeof rl.secondary.resets_at === 'number' ? rl.secondary.resets_at : undefined,
        } : {}),
      };
    }
  }
}

// ─── Incremental file reader ──────────────────────────────────────────────────

type LineParser = (text: string, entry: FileCacheEntry) => void;

export function readFileCachedForTest(
  filePath: string,
  parser: LineParser,
): FileCacheEntry | null {
  return readFileCached(filePath, parser);
}

function readFileCached(filePath: string, parser: LineParser): FileCacheEntry | null {
  let st: { size: number; mtimeMs: number };
  try { st = statSync(filePath); } catch { fileCache.delete(filePath); return null; }
  const cached = fileCache.get(filePath);
  if (cached && cached.size === st.size && cached.mtimeMs === st.mtimeMs) return cached;
  const fromScratch = !cached || st.size < cached.offset;
  const entry: FileCacheEntry = fromScratch
    ? { size: st.size, mtimeMs: st.mtimeMs, offset: 0, events: [], latestRateLimit: undefined }
    : {
        size: st.size, mtimeMs: st.mtimeMs, offset: cached!.offset,
        events: [...cached!.events],
        latestRateLimit: cached!.latestRateLimit,
      };
  try {
    const fd = openSync(filePath, 'r');
    try {
      const len = st.size - entry.offset;
      if (len > 0) {
        const buf = Buffer.alloc(len);
        const read = readSync(fd, buf, 0, len, entry.offset);
        const text = buf.subarray(0, read).toString('utf8');
        // Only commit up to the last complete newline so a torn trailing line
        // is re-read on the next call once the writer finishes it.
        const lastNl = text.lastIndexOf('\n');
        if (lastNl !== -1) {
          const complete = text.slice(0, lastNl + 1);
          parser(complete, entry);
          entry.offset += Buffer.byteLength(complete, 'utf8');
        }
      }
    } finally { closeSync(fd); }
  } catch { /* keep whatever we accumulated */ }
  entry.size = st.size;
  entry.mtimeMs = st.mtimeMs;
  fileCache.set(filePath, entry);
  if (fileCache.size > CACHE_MAX) {
    let drop = fileCache.size - Math.floor(CACHE_MAX / 2);
    for (const k of fileCache.keys()) { if (drop-- <= 0) break; fileCache.delete(k); }
  }
  return entry;
}

// ─── Directory scanner ────────────────────────────────────────────────────────

function scanJsonlFiles(dir: string, maxDepth: number, maxFiles: number): string[] {
  const results: string[] = [];
  const visit = (d: string, depth: number): void => {
    if (depth > maxDepth || results.length >= maxFiles) return;
    try {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        if (results.length >= maxFiles) return;
        if (e.isDirectory()) {
          if (depth < maxDepth) visit(path.join(d, e.name), depth + 1);
        } else if (e.isFile() && e.name.endsWith('.jsonl')) {
          results.push(path.join(d, e.name));
        }
      }
    } catch { /* skip unreadable dirs */ }
  };
  visit(dir, 0);
  return results;
}

// ─── Window arithmetic ────────────────────────────────────────────────────────

function todayStart(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0); // the owner's local day, not UTC
  return d.getTime();
}

function windowTokens(events: TokenEvent[], since: number): AccountTokens {
  const acc = zeroTokens();
  for (const e of events) {
    if (e.ts >= since) {
      acc.input += e.input;
      acc.output += e.output;
      acc.cacheRead += e.cacheRead;
      acc.cacheWrite += e.cacheWrite;
    }
  }
  return acc;
}

// ─── Public read function ─────────────────────────────────────────────────────

/** Scan one account's transcript directory and return time-windowed totals.
 *  Exported for testing; callers normally use `getAccountUsageList`. */
export function readAccountUsage(
  home: string,
  provider: 'claude' | 'codex',
  now = Date.now(),
): { usage: AccountUsageWindows; rateLimit?: AccountRateLimit } {
  const subdir = provider === 'codex' ? 'sessions' : 'projects';
  const dir = path.join(home, subdir);
  const empty = { usage: { today: zeroTokens(), last5h: zeroTokens(), last7d: zeroTokens() } };
  if (!existsSync(dir)) return empty;
  // Codex sessions nest as YYYY/MM/DD/*.jsonl (depth 4); Claude is project-key/*.jsonl (depth 2)
  const maxDepth = provider === 'codex' ? 4 : 2;
  const files = scanJsonlFiles(dir, maxDepth, 500);
  const parser = provider === 'codex' ? parseCodexLines : parseClaudeLines;
  const allEvents: TokenEvent[] = [];
  let latestRateLimit: AccountRateLimit | undefined;
  let latestRateLimitTs = -Infinity;
  for (const f of files) {
    const entry = readFileCached(f, parser);
    if (!entry) continue;
    for (const ev of entry.events) allEvents.push(ev);
    if (entry.latestRateLimit) {
      const lastTs = entry.events.length > 0 ? entry.events[entry.events.length - 1].ts : -Infinity;
      if (lastTs > latestRateLimitTs) { latestRateLimitTs = lastTs; latestRateLimit = entry.latestRateLimit; }
    }
  }
  const t7d = now - 7 * 24 * 60 * 60 * 1000;
  const t5h = now - 5 * 60 * 60 * 1000;
  const tToday = todayStart(now);
  return {
    usage: {
      today: windowTokens(allEvents, tToday),
      last5h: windowTokens(allEvents, t5h),
      last7d: windowTokens(allEvents, t7d),
    },
    ...(provider === 'codex' && latestRateLimit ? { rateLimit: latestRateLimit } : {}),
  };
}

// ─── Account list builder ─────────────────────────────────────────────────────

export type AccountSignInStatusFn = (
  engine: 'claude' | 'codex',
  account: { id: string; label: string; home: string; fingerprint?: string; bin?: string },
) => { state: 'signed-in' | 'signed-out' | 'expired' | 'unknown' };

/** Build the full account usage list from discovered profiles and sign-in state.
 *  Called from the IPC handler; `statusFn` is `engineSignIn.status` from main. */
export function getAccountUsageList(
  profiles: ReadonlyArray<{ id: string; provider: string; label: string; home: string; email?: string; fingerprint?: string; bin?: string }>,
  statusFn: AccountSignInStatusFn,
  now = Date.now(),
): AccountUsageEntry[] {
  return profiles.map((p): AccountUsageEntry => {
    if (p.provider !== 'claude' && p.provider !== 'codex') {
      return {
        id: p.id, label: p.label, ...(p.email ? { email: p.email } : {}), provider: p.provider, home: p.home,
        signinState: 'unknown',
        usage: { today: zeroTokens(), last5h: zeroTokens(), last7d: zeroTokens() },
        updatedAt: now,
      };
    }
    const provider = p.provider as 'claude' | 'codex';
    const { usage, rateLimit } = readAccountUsage(p.home, provider, now);
    const status = statusFn(provider, { id: p.id, label: p.label, home: p.home, fingerprint: p.fingerprint, bin: p.bin });
    return {
      id: p.id, label: p.label, ...(p.email ? { email: p.email } : {}), provider, home: p.home,
      signinState: status.state,
      usage,
      ...(rateLimit ? { rateLimit } : {}),
      updatedAt: now,
    };
  });
}
