import type { LauncherChoice, LauncherPick } from './council-account-launchers';
import type { ProviderLimitReason } from './provider-limit';

export interface ProviderFailoverObservation {
  agentId: string;
  provider: string;
  reason: ProviderLimitReason;
  current: LauncherPick | null;
  choices: LauncherChoice[];
}

interface ProviderFailoverEpisode {
  provider: string;
  reason: ProviderLimitReason;
  exhaustedKey?: string;
  switched: boolean;
}

export interface ProviderFailoverDeps {
  signedIn(choice: LauncherChoice): Promise<boolean>;
  switchTo(pick: LauncherPick): Promise<{ ok: boolean; error?: string }>;
}

export type ProviderFailoverOutcome = 'duplicate' | 'no-candidate' | 'switched' | 'failed';
export interface ProviderFailoverResult { outcome: ProviderFailoverOutcome; launcherId?: string }

export interface ProviderFailoverEvent {
  [key: string]: unknown;
  kind: 'paramount-provider-failover';
  agentId: string;
  provider: string;
  reason: ProviderLimitReason;
  outcome: Exclude<ProviderFailoverOutcome, 'duplicate'> | 'cleared';
  launcherId?: string;
}

/** Deterministic, safe automatic candidates. Unrestricted launchers stay manual-only. */
export function eligibleProviderLaunchers(input: Pick<ProviderFailoverObservation, 'provider' | 'current' | 'choices'> & { excluded?: ReadonlySet<string> }): LauncherChoice[] {
  const ordered = input.choices
    .filter((choice) => choice.provider === input.provider && !choice.unrestricted)
    .sort((a, b) => a.id.localeCompare(b.id) || a.fingerprint.localeCompare(b.fingerprint));
  const currentIndex = input.current ? ordered.findIndex((choice) => choice.id === input.current?.id && choice.fingerprint === input.current?.fingerprint) : -1;
  const rotated = currentIndex < 0 ? ordered : [...ordered.slice(currentIndex + 1), ...ordered.slice(0, currentIndex)];
  return rotated.filter((choice) => !input.excluded?.has(`${choice.provider}:${choice.id}:${choice.fingerprint}`));
}

/** One decision per continuous provider-limit episode. A failed or unavailable
 *  target remains latched until the terminal clears, preventing retry loops. */
export class ProviderLimitFailoverCoordinator {
  private readonly active = new Map<string, ProviderFailoverEpisode>();
  private readonly exhausted = new Map<string, Set<string>>();

  constructor(private readonly log: (event: ProviderFailoverEvent) => void) {}

  clear(agentId: string): boolean {
    const episode = this.active.get(agentId);
    if (!episode) return false;
    this.active.delete(agentId);
    if (!episode.switched && episode.exhaustedKey) this.exhausted.get(agentId)?.delete(episode.exhaustedKey);
    this.log({ kind: 'paramount-provider-failover', agentId, provider: episode.provider, reason: episode.reason, outcome: 'cleared' });
    return true;
  }

  async observe(input: ProviderFailoverObservation, deps: ProviderFailoverDeps): Promise<ProviderFailoverResult> {
    if (this.active.has(input.agentId)) return { outcome: 'duplicate' };
    const exhausted = this.exhausted.get(input.agentId) ?? new Set<string>();
    this.exhausted.set(input.agentId, exhausted);
    const exhaustedKey = input.current ? `${input.provider}:${input.current.id}:${input.current.fingerprint}` : undefined;
    if (exhaustedKey) exhausted.add(exhaustedKey);
    const episode: ProviderFailoverEpisode = { provider: input.provider, reason: input.reason, exhaustedKey, switched: false };
    this.active.set(input.agentId, episode);
    let selected: LauncherChoice | undefined;
    for (const choice of eligibleProviderLaunchers({ ...input, excluded: exhausted })) {
      try {
        if (await deps.signedIn(choice)) { selected = choice; break; }
      } catch { /* unavailable accounts are not automatic candidates */ }
    }
    if (!selected) {
      this.log({ kind: 'paramount-provider-failover', agentId: input.agentId, provider: input.provider, reason: input.reason, outcome: 'no-candidate' });
      return { outcome: 'no-candidate' };
    }
    const pick: LauncherPick = { id: selected.id, fingerprint: selected.fingerprint };
    let ok = false;
    try { ok = (await deps.switchTo(pick)).ok; } catch { /* lifecycle boundary logs its own cause */ }
    const outcome = ok ? 'switched' : 'failed';
    episode.switched = ok;
    this.log({ kind: 'paramount-provider-failover', agentId: input.agentId, provider: input.provider, reason: input.reason, outcome, launcherId: selected.id });
    return { outcome, launcherId: selected.id };
  }
}
