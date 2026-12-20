import * as React from 'react';
import { Check, Pencil, RefreshCw, X } from 'lucide-react';
import { Button } from '@/components/animate-ui/components/buttons/button';
import {
  Dialog, DialogBody, DialogContent, DialogDescription,
  DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/animate-ui/components/radix/dialog';
import { findBridge } from '@/data/bridge';
import type { AccountUsageEntry, AccountTokens } from '../../../../src/shared/accountUsage';

// ─── Token formatting helpers ─────────────────────────────────────────────────

function fmtK(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
  return String(n);
}

function totalTokens(t: AccountTokens): number {
  return t.input + t.output + t.cacheRead + t.cacheWrite;
}

function fmtTokens(t: AccountTokens): string {
  const total = totalTokens(t);
  if (total === 0) return '—';
  return fmtK(total);
}

function fmtTokensDetail(t: AccountTokens): string {
  const parts: string[] = [];
  if (t.input > 0) parts.push(`in ${fmtK(t.input)}`);
  if (t.output > 0) parts.push(`out ${fmtK(t.output)}`);
  if (t.cacheRead > 0) parts.push(`cache_r ${fmtK(t.cacheRead)}`);
  if (t.cacheWrite > 0) parts.push(`cache_w ${fmtK(t.cacheWrite)}`);
  return parts.join('  ') || '—';
}

function fmtRateLimit(pct: number): string {
  return `${pct.toFixed(1)}%`;
}

function fmtResetsAt(ts: number): string {
  if (!ts) return '';
  const d = new Date(ts * 1000);
  const h = d.getHours().toString().padStart(2, '0');
  const m = d.getMinutes().toString().padStart(2, '0');
  return `resets ${d.getMonth() + 1}/${d.getDate()} ${h}:${m}`;
}

// ─── Sign-in state badge ──────────────────────────────────────────────────────

function StateBadge({ state }: { state: AccountUsageEntry['signinState'] }) {
  const styles: Record<typeof state, string> = {
    'signed-in': 'bg-green-500/15 text-green-700 dark:text-green-400',
    'signed-out': 'bg-yellow-500/15 text-yellow-700 dark:text-yellow-400',
    'expired': 'bg-red-500/15 text-red-700 dark:text-red-400',
    'unknown': 'bg-muted text-muted-foreground',
  };
  const labels: Record<typeof state, string> = {
    'signed-in': 'signed in',
    'signed-out': 'signed out',
    'expired': 'expired',
    'unknown': 'unknown',
  };
  return (
    <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-medium leading-none ${styles[state]}`}>
      {labels[state]}
    </span>
  );
}

// ─── Single account row ───────────────────────────────────────────────────────

type RenameFn = (id: string, name: string) => Promise<{ ok: boolean; name?: string; error?: string }>;

function AccountRow({ entry, onRename }: { entry: AccountUsageEntry; onRename?: RenameFn }) {
  const { label, email, provider, signinState, usage, rateLimit } = entry;

  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState('');
  const [renameError, setRenameError] = React.useState<string | null>(null);
  const [renaming, setRenaming] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const startEdit = () => {
    setDraft(label);
    setRenameError(null);
    setEditing(true);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  };

  const cancelEdit = () => {
    setEditing(false);
    setRenameError(null);
  };

  const commitEdit = async () => {
    const trimmed = draft.trim();
    if (!trimmed || !onRename || renaming) return;
    if (trimmed === label) { cancelEdit(); return; }
    setRenameError(null);
    setRenaming(true);
    const result = await onRename(entry.id, trimmed);
    setRenaming(false);
    if (result.ok) {
      setEditing(false);
      setRenameError(null);
    } else {
      setRenameError(result.error ?? 'Rename failed.');
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void commitEdit();
    }
  };

  // Option A: Claude shows local totals; Codex shows live from session files
  const sourceLabel = provider === 'claude' ? 'local' : 'live';

  return (
    <div className="border-b last:border-b-0 py-3">
      <div className="flex items-center gap-2">
        {editing ? (
          <div className="flex items-center gap-1 flex-1 min-w-0">
            <input
              ref={inputRef}
              className="flex-1 min-w-0 text-sm border rounded px-1.5 py-0.5 bg-background focus:outline-none focus:ring-1 focus:ring-ring"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
              disabled={renaming}
              maxLength={80}
              aria-label="New launcher name"
            />
            <button
              onClick={() => void commitEdit()}
              disabled={renaming || !draft.trim()}
              className="shrink-0 text-green-600 hover:text-green-700 disabled:opacity-40"
              aria-label="Save name"
            >
              <Check size={14} />
            </button>
            <button
              onClick={cancelEdit}
              disabled={renaming}
              className="shrink-0 text-muted-foreground hover:text-foreground disabled:opacity-40"
              aria-label="Cancel rename"
            >
              <X size={14} />
            </button>
          </div>
        ) : (
          <span className="text-sm font-medium min-w-0 flex-1 truncate">{label}</span>
        )}
        {!editing && onRename && (
          <button
            onClick={startEdit}
            className="shrink-0 text-muted-foreground hover:text-foreground"
            aria-label={`Rename ${label}`}
            title="Rename launcher"
          >
            <Pencil size={12} />
          </button>
        )}
        <span className="text-xs text-muted-foreground capitalize shrink-0">{provider}</span>
        <span className="text-[10px] text-muted-foreground shrink-0">{sourceLabel}</span>
        <StateBadge state={signinState} />
      </div>
      <div className="mt-0.5 break-all text-xs text-muted-foreground">
        {email ?? 'Email unavailable'}
      </div>
      {renameError && (
        <div role="alert" className="mt-0.5 text-[11px] text-destructive">{renameError}</div>
      )}
      <div className="mt-1.5 grid grid-cols-3 gap-x-4 text-xs text-muted-foreground">
        <div>
          <div className="font-medium text-foreground">{fmtTokens(usage.today)}</div>
          <div>today</div>
          {totalTokens(usage.today) > 0 && (
            <div className="mt-0.5 text-[10px]">{fmtTokensDetail(usage.today)}</div>
          )}
        </div>
        <div>
          <div className="font-medium text-foreground">{fmtTokens(usage.last5h)}</div>
          <div>last 5 h</div>
        </div>
        <div>
          <div className="font-medium text-foreground">{fmtTokens(usage.last7d)}</div>
          <div>last 7 d</div>
        </div>
      </div>
      {rateLimit && (
        <div className="mt-1.5 text-[10px] text-muted-foreground">
          Rate limit: {fmtRateLimit(rateLimit.primaryUsedPct)} used
          {rateLimit.primaryResetsAt ? ` · ${fmtResetsAt(rateLimit.primaryResetsAt)}` : ''}
          {rateLimit.secondaryUsedPct !== undefined && (
            <span> · weekly {fmtRateLimit(rateLimit.secondaryUsedPct)} used{rateLimit.secondaryResetsAt ? ` · ${fmtResetsAt(rateLimit.secondaryResetsAt)}` : ''}</span>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Modal state model ────────────────────────────────────────────────────────

export function useAccountUsageModel() {
  const [entries, setEntries] = React.useState<AccountUsageEntry[] | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = React.useState<number | null>(null);

  // A mutable snapshot: in React re-renders properties track current state via
  // the setX calls; in test harnesses (no re-render) load() mutates it directly.
  const model = { entries, loading, error, updatedAt } as {
    entries: AccountUsageEntry[] | null;
    loading: boolean;
    error: string | null;
    updatedAt: number | null;
    load: () => Promise<void>;
    rename: RenameFn;
  };

  const load = React.useCallback(async () => {
    const bridge = findBridge();
    if (!bridge?.accountUsage) {
      model.error = 'Account usage requires the desktop app.';
      setError(model.error);
      return;
    }
    model.loading = true; setLoading(true);
    model.error = null; setError(null);
    try {
      const result = await bridge.accountUsage();
      model.entries = result; setEntries(result);
      model.updatedAt = Date.now(); setUpdatedAt(model.updatedAt);
    } catch (e) {
      model.error = e instanceof Error ? e.message : 'Could not load account usage.';
      setError(model.error);
    } finally {
      model.loading = false; setLoading(false);
    }
  }, []);

  const rename = React.useCallback(async (id: string, name: string) => {
    const bridge = findBridge();
    if (!bridge?.renameLauncher) {
      return { ok: false as const, error: 'Rename requires the desktop app.' };
    }
    try {
      const result = await bridge.renameLauncher(id, name);
      const persistedName = result.name;
      if (result.ok && persistedName) {
        setEntries(prev => prev?.map(entry => entry.id === id ? { ...entry, label: persistedName } : entry) ?? null);
      }
      return result;
    } catch {
      return { ok: false, error: 'Could not rename launcher.' };
    }
  }, []);

  model.load = load;
  model.rename = rename;
  return model;
}

// ─── Modal component ──────────────────────────────────────────────────────────

export function AccountUsageModal() {
  const [open, setOpen] = React.useState(false);
  const { entries, loading, error, updatedAt, load, rename } = useAccountUsageModel();
  const onRename = !loading && findBridge()?.renameLauncher ? rename : undefined;

  React.useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const fmtUpdatedAt = updatedAt
    ? new Date(updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" aria-label="Account usage" title="Token usage by account">
          Usage
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Account usage</DialogTitle>
          <DialogDescription>
            Token usage per studio account. Claude shows local totals from transcripts; Codex shows live usage from session files.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {error && (
            <p role="alert" className="text-sm text-destructive">{error}</p>
          )}
          {!error && !entries && !loading && (
            <p className="text-sm text-muted-foreground">Loading…</p>
          )}
          {loading && entries === null && (
            <p className="text-sm text-muted-foreground">Loading…</p>
          )}
          {entries !== null && entries.length === 0 && (
            <p className="text-sm text-muted-foreground">No accounts found. Check launcher discovery in Settings.</p>
          )}
          {entries !== null && entries.length > 0 && (
            <div>
              {entries.map((e) => <AccountRow key={e.id} entry={e} onRename={onRename} />)}
            </div>
          )}
        </DialogBody>
        <div className="flex shrink-0 items-center justify-between pt-2 border-t">
          <span className="text-xs text-muted-foreground">
            {fmtUpdatedAt ? `Updated ${fmtUpdatedAt}` : ''}
          </span>
          <Button
            variant="ghost"
            size="sm"
            disabled={loading}
            onClick={() => void load()}
            aria-label="Refresh usage"
          >
            <RefreshCw aria-hidden="true" className={loading ? 'animate-spin' : ''} />
            Refresh
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
