import type { SideAgentAction, SideAgentModelList, SideAgentProvider, SideAgentResult, SideAgentState } from '../../../src/shared/sideAgent';
import type { FloorOverview } from '../../../src/shared/floor-overview';
import type { HarnessConfig } from '../../../src/preload/index';
import type { ParamountPreloadAPI } from './paramount-api';
import type { AccountUsageEntry } from '../../../src/shared/accountUsage';

export type * from './paramount-api';

/** The preload surface Paramount uses. The optional calls exist on the fork's preload but are not in the shared
 *  contract; each caller checks for them and says what it cannot do when one is missing. */
export type ElectronBridge = ParamountPreloadAPI & {
  /** Token usage for every discovered studio account across today, last 5 h, and last 7 d, plus sign-in state and Codex rate-limit info. */
  accountUsage?(): Promise<AccountUsageEntry[]>;
  /** Rename a discovered launcher's display name. */
  renameLauncher?(id: string, name: string): Promise<{ ok: boolean; name?: string; error?: string }>;
  sideAgentState?(): Promise<SideAgentState>;
  sideAgentAct?(action: SideAgentAction, provider?: SideAgentProvider): Promise<SideAgentResult>;
  /** Models the provider CLI lists; discovered in main with a timeout, cached for the session. */
  sideAgentModels?(provider: SideAgentProvider, refresh?: boolean): Promise<SideAgentModelList>;
  onSideAgentChanged?(cb: (disposedPtyId?: string) => void): () => void;
  listFloorViews?(): Promise<FloorOverview[]>;
  focusFloorView?(id: string): Promise<boolean>;
  onFloorViewControls?(callback: () => void): () => void;
  resizePty?(id: string, cols: number, rows: number): Promise<{ ok: boolean; error?: string }>;
  killPty?(id: string): Promise<{ ok: boolean; error?: string }>;
  // Terminal (lane e-terminal): the same calls Munder's own terminal uses.
  /** Asks the TUI for a fresh frame at its current size; output from before we subscribed is otherwise never shown. */
  redrawPty?(id: string): Promise<{ ok: boolean; error?: string }>;
  onPtyRelaunch?(id: string, cb: () => void): () => void;
  copyToClipboard?(text: string): Promise<{ ok: boolean; error?: string }>;
  // Quit confirmation (Munder's QuitWarningModal): main defers a quit while agents run and asks the window.
  onCloseRequested?(cb: (info: { ptyCount: number; sideAgentCount?: number }) => void): () => void;
  confirmClose?(): Promise<void>;
  cancelClose?(): Promise<void>;
  getConfig?(): Promise<HarnessConfig>;
  updateConfig?(patch: Partial<HarnessConfig>): Promise<HarnessConfig>;
  onConfigChanged?(cb: (config: HarnessConfig) => void): () => void;
  readClipboard?(): Promise<string>;
  /** Native folder dialog (openDirectory + createDirectory). error 'cancelled' when the human cancels. */
  chooseFolder?(): Promise<{ ok: true; path: string } | { ok: false; error: string }>;
  readClipboardSync?(): string;
  /** https only; the main process re-checks. */
  openExternal?(url: string): Promise<{ ok: boolean; error?: string }>;
  /** Shows a file in Finder, or opens a directory. Never opens a file with its default app. */
  revealPath?(path: string): Promise<{ ok: boolean; error?: string }>;
  /** Main's config:changeHome: stops agents, honours .floor-lock, relaunches on success (never returns then). */
  changeHome?(newHome: string, mode: 'move' | 'fresh'): Promise<{ ok: boolean; error?: string }>;
  pathForFile?(file: File): string;
  statAbs?(path: string): Promise<{ exists: boolean; isFile: boolean; path: string }>;
  providerKeyHas?(backend: string): Promise<boolean>;
  providerKeySet?(request: { backend: string; key: string }): Promise<{ ok: boolean; error?: string }>;
  providerKeyClear?(backend: string): Promise<{ ok: boolean; error?: string }>;
  hiveMemory?(id: string): Promise<string>;
  hiveSetArchived?(id: string, archived: boolean): Promise<{ ok: boolean; error?: string }>;
  hiveSetAgentHold?(id: string, hold: boolean): Promise<{ ok: boolean; onHold?: boolean; error?: string }>;
  hiveRenameAgent?(id: string, name: string): Promise<{ ok: boolean; name?: string; error?: string }>;
  attachFiles?(): Promise<{ ok: true; files: Array<{ path: string; name: string }> } | { ok: false; error: string }>;
  saveClipboardImage?(): Promise<{ ok: true; file: { path: string; name: string } } | { ok: false; error: string }>;
  freeflowTranscribe?(arg: { audio: ArrayBuffer | Uint8Array; mimeType?: string; filename?: string }): Promise<{ ok: boolean; text?: string; error?: string }>;
  textSearch?(query: string): Promise<{ ok: boolean; results: Array<{ source: string; excerpt: string }> }>;
  searchMemory?(query: string, wing?: string): Promise<{ ok: boolean; output: string; error?: string }>;
  // ─── Filesystem viewer/editor (NSC-247) ──────────────────────────────────
  listDir?(root: string, rel: string): Promise<{ ok: true; entries: DirEntry[]; path: string } | { ok: false; error: string }>;
  readFile?(root: string, rel: string): Promise<{ ok: true; content: string; path: string; size: number } | { ok: false; error: string }>;
  writeFile?(root: string, rel: string, content: string): Promise<{ ok: true; path: string } | { ok: false; error: string }>;
};

export interface DirEntry {
  name: string;
  isDir: boolean;
  size: number;
  mtime: number;
}

declare global {
  interface Window {
    /** The Paramount preload name. */
    paramount?: ElectronBridge;
    /** The name the Munder Difflin fork's preload uses today (`contextBridge.exposeInMainWorld('cth', …)`). */
    cth?: ElectronBridge;
  }
}
