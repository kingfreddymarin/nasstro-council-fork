/** Shared types for account-level token usage (NSC-270). Main and renderer both import from here. */

export interface AccountTokens {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface AccountRateLimit {
  primaryUsedPct: number;
  primaryResetsAt: number;
  secondaryUsedPct?: number;
  secondaryResetsAt?: number;
}

export interface AccountUsageWindows {
  today: AccountTokens;
  last5h: AccountTokens;
  last7d: AccountTokens;
}

export interface AccountUsageEntry {
  id: string;
  label: string;
  email?: string;
  provider: string;
  home: string;
  signinState: 'signed-in' | 'signed-out' | 'expired' | 'unknown';
  usage: AccountUsageWindows;
  rateLimit?: AccountRateLimit;
  updatedAt: number;
}
