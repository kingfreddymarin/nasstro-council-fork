import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/animate-ui/components/buttons/button';
import { Progress } from '@/components/animate-ui/components/radix/progress';
import { SlidingNumber } from '@/components/animate-ui/primitives/texts/sliding-number';
import { Tile } from '@/components/app/tile';
import { SeeAll } from '@/components/app/see-all';
import { AgentAvatar } from '@/components/app/agent-avatar';
import { clock, stamp } from '@/components/app/format';
import { stateDot } from '@/components/app/status';
import { LIVE_REFRESH_MS, useDispatch, useFloor, useLiveRefresh } from '@/data/store';
import { AskPreview, isOpenAsk } from '@/features/home/ask-preview';
import { CustomizeHome, resolveTiles, type HomeTileId } from '@/features/home/customize-home';
import { GatherStatusPanel } from '@/features/home/gather-status-panel';
import { ObjectivesEditor } from '@/features/home/objectives-editor';
import { ProductsEditor } from '@/features/products/products-editor';
import type { GatherCtx } from '@/features/home/gather-status';
import { AGENT_VIEW, agentViewParams, orchestratorOf } from '@/app/agent-view';
import { useRouter } from '@/app/router';
import { cn } from '@/lib/utils';
import type { ActivityKind, FloorProduct, HomeDensity, HomeLayout, TileSize } from '@/data/types';

const NO_PRODUCTS: FloorProduct[] = [];
const NO_PRODUCT_ASSIGNMENTS: Record<string, string> = {};
import { Screen } from '@/components/app/screen';

const healthBadge = { 'on-track': ['success', 'On track'], 'at-risk': ['warning', 'At risk'], blocked: ['danger', 'Blocked'] } as const;
const kindTone: Record<ActivityKind, string> = { message: 'text-sky-300', tool: 'text-muted-foreground', edit: 'text-violet-300', ticket: 'text-emerald-400', breaker: 'text-rose-400', question: 'text-amber-300', lifecycle: 'text-teal-300' };
// Live activity: re-read the core's snapshot (log tail included) this often while Home is visible.
const span: Record<TileSize, string> = {
  sm: 'max-h-64 lg:row-span-1',
  md: 'max-h-96 lg:row-span-2',
  lg: 'max-h-[min(65dvh,32rem)] lg:col-span-2 lg:row-span-2',
};
const density: Record<HomeDensity, string> = { compact: 'gap-2', comfortable: 'gap-3', spacious: 'gap-5' };
const ago = (ms: number, now: number) => { const s = Math.max(0, Math.round((now - ms) / 1000)); return s < 60 ? `${s}s ago` : `${Math.round(s / 60)}m ago`; };

function Stat({ label, value, decimals = 0, suffix }: { label: string; value: number | string; decimals?: number; suffix?: string }) {
  return (
    <div className="flex flex-col rounded-lg border px-3 py-1.5">
      <span className="text-muted-foreground text-[11px]">{label}</span>
      <span className="flex items-baseline gap-0.5 text-lg font-semibold">{typeof value === 'number' ? <SlidingNumber number={value} decimalPlaces={decimals} /> : value}{suffix}</span>
    </div>
  );
}

export function HomePage() {
  const objectives = useFloor((s) => s.objectives);
  const [editingObjectives, setEditingObjectives] = React.useState(false);
  const products = useFloor((s) => s.products ?? NO_PRODUCTS);
  const productAssignments = useFloor((s) => s.productAssignments ?? NO_PRODUCT_ASSIGNMENTS);
  const [editingProducts, setEditingProducts] = React.useState(false);
  const [gatherCtx, setGatherCtx] = React.useState<GatherCtx | null>(null);
  const cards = useFloor((s) => s.cards);
  const agents = useFloor((s) => s.agents);
  const chats = useFloor((s) => s.chats);
  const wins = useFloor((s) => s.wins);
  const messages = useFloor((s) => s.messages);
  const activity = useFloor((s) => s.activity);
  const services = useFloor((s) => s.services);
  const usageReported = useFloor((s) => s.usageReported !== false);
  const layout = useFloor((s) => s.homeLayout);
  const dispatch = useDispatch();
  const { go } = useRouter();
  const refreshedAt = useLiveRefresh(LIVE_REFRESH_MS);
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t); }, []);

  const agent = (id: string) => agents.find((a) => a.id === id);
  const who = (id: string) => agent(id)?.name ?? id;
  const openAgent = (id: string) => go(AGENT_VIEW, agentViewParams(id));
  const lead = orchestratorOf(agents);
  const asks = React.useMemo(() => messages.filter(isOpenAsk).sort((a, b) => b.at.localeCompare(a.at)), [messages]);
  const askers = [...new Set(asks.map((m) => who(m.from)))];
  const closed = React.useMemo(() => cards.filter((c) => c.status === 'done').sort((a, b) => b.updated.localeCompare(a.updated)), [cards]);
  const feed = React.useMemo(() => [...activity].sort((a, b) => b.at.localeCompare(a.at)), [activity]);
  const failing = services.filter((s) => s.state === 'fail').length;
  const degraded = services.filter((s) => s.state === 'warn').length;
  const healthState = failing ? 'fail' : degraded ? 'warn' : 'ok';
  const tokens = agents.reduce((n, a) => n + a.tokensUsed, 0);
  const hour = new Date(now).getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  // The Paramount's chat: the chat led by the agent with the paramount role, else the first pinned one.
  const tiles = resolveTiles(layout).filter((t) => !t.hidden);
  const space = density[layout?.density ?? 'comfortable'];
  const saveLayout = (next: HomeLayout) => void dispatch({ type: 'home.layout', layout: next });

  const tile = (id: HomeTileId, size: TileSize) => {
    const cls = span[size];
    switch (id) {
      case 'objectives':
        return (
          <Tile key={id} title="Main objectives" hint={objectives.length ? undefined : 'none set'} className={cls} scrollLabel="Main objectives"
            actions={!editingObjectives && <Button size="sm" variant="ghost" onClick={() => setEditingObjectives(true)}>{objectives.length ? 'Edit' : 'Set objectives'}</Button>}>
            {editingObjectives ? <ObjectivesEditor objectives={objectives} agents={agents} openCards={cards.filter((c) => c.status !== 'done')} onDone={() => setEditingObjectives(false)} /> : <div className="flex shrink-0 flex-col gap-2">
              {objectives.length === 0 && <span className="text-muted-foreground text-sm">No objectives for this floor yet.</span>}
              {objectives.map((o) => {
                const own = cards.filter((c) => o.cardKeys.includes(c.key));
                const steps = own.reduce((n, c) => n + c.plan.length, 0);
                const done = own.reduce((n, c) => n + c.plan.filter((p) => p.state === 'done').length, 0);
                const pct = steps ? Math.round((done / steps) * 100) : 0;
                const owner = agent(o.owner);
                const [variant, label] = healthBadge[o.health];
                return (
                  <div key={o.id} className="flex flex-col gap-1">
                    <button type="button"
                      onClick={() => go('board', { card: own[0]?.key ?? '' })}
                      onContextMenu={(e) => { e.preventDefault(); setGatherCtx({ kind: 'objective', id: o.id }); }}
                      title="Right-click to gather status"
                      className="hover:bg-accent flex flex-col gap-2 rounded-lg border p-3 text-left">
                      <span className="flex items-start gap-2">
                        {owner && <AgentAvatar agent={owner} size="sm" />}
                        <span className="flex-1 text-sm font-medium leading-snug">{o.title}</span>
                        <Badge variant={variant}>{label}</Badge>
                      </span>
                      <span className="text-muted-foreground line-clamp-2 text-xs">{o.why}</span>
                      <span className="flex items-center gap-2">
                        <Progress value={pct} className="h-1.5 flex-1" />
                        <span className="text-muted-foreground text-[11px]">{pct}% · {own.length} cards</span>
                      </span>
                    </button>
                    {own.length > 0 && (
                      <div className="flex flex-col gap-0.5 pl-1">
                        {own.slice(0, 5).map((c) => (
                          <button key={c.key} type="button"
                            onClick={(e) => { e.stopPropagation(); go('board', { card: c.key }); }}
                            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setGatherCtx({ kind: 'card', id: c.key }); }}
                            title="Right-click to gather status"
                            className="hover:bg-accent/60 flex items-center gap-1.5 rounded px-1 py-0.5 text-left text-xs">
                            <span className="font-mono text-muted-foreground">{c.key}</span>
                            <span className="flex-1 truncate text-muted-foreground">{c.title}</span>
                            <span className="shrink-0 text-[10px] text-muted-foreground">{c.status}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>}
          </Tile>
        );
      case 'asks':
        return (
          <Tile key={id} title="Ask me" className={cls} scrollLabel="Ask me"
            hint={asks.length ? <span title={askers.join(', ')}>{askers.slice(0, 3).join(', ')}{askers.length > 3 ? ` +${askers.length - 3}` : ''} · {asks.length} waiting</span> : 'nothing waiting'}
            actions={asks.length > 3 ? (
              <SeeAll title="Ask me" description="Everything an agent is waiting on you for" count={asks.length}>
                <AskPreview asks={asks} agents={agents} onOpenChat={(c) => go('chats', { c })} onOpenAgent={openAgent} />
              </SeeAll>
            ) : null}>
            <AskPreview asks={asks} agents={agents} limit={3} onOpenChat={(c) => go('chats', { c })} onOpenAgent={openAgent} />
          </Tile>
        );
      case 'activity':
        return (
          <Tile key={id} title="Agent activity" className={cls} scrollLabel="Agent activity"
            hint={<span className="flex items-center gap-1.5"><span className={cn('size-1.5 rounded-full', refreshedAt ? 'animate-pulse bg-emerald-400' : 'bg-muted-foreground')} />{refreshedAt ? `live · ${ago(refreshedAt, now)}` : 'waiting for the core'}</span>}
            actions={<SeeAll title="Agent activity" count={feed.length}>{feed.map((e) => <div key={e.id} className="flex gap-2 text-sm"><span className="text-muted-foreground w-11 shrink-0 font-mono text-xs">{clock(e.at)}</span><span className="flex-1"><span className={kindTone[e.kind]}>{who(e.agentId)}</span> · {e.text}</span></div>)}</SeeAll>}>
            <div className="flex shrink-0 flex-col gap-0.5">
              {feed.length === 0 && <span className="text-muted-foreground text-sm">No agent activity in the core's log yet.</span>}
              {feed.slice(0, 30).map((e) => {
                const a = agent(e.agentId);
                return (
                  <button key={e.id} type="button" onClick={() => openAgent(e.agentId)} className="hover:bg-accent flex items-center gap-2 rounded-md px-1 py-1 text-left">
                    {a && <AgentAvatar agent={a} size="sm" tooltip={false} />}
                    <span className="min-w-0 flex-1 truncate text-xs"><span className={kindTone[e.kind]}>{a?.name ?? e.agentId}</span> · {e.text}</span>
                    <span className="text-muted-foreground font-mono text-[11px]">{clock(e.at)}</span>
                  </button>
                );
              })}
            </div>
          </Tile>
        );
      case 'closed':
        return (
          <Tile key={id} title="Recently closed" className={cls} scrollLabel="Recently closed" actions={<SeeAll title="Closed cards" count={closed.length}>{closed.map((c) => <button key={c.key} type="button" onClick={() => go('board', { card: c.key })} className="hover:bg-accent flex gap-2 rounded-md p-2 text-left text-sm"><span className="text-muted-foreground font-mono text-xs">{c.key}</span><span className="flex-1">{c.title}</span></button>)}</SeeAll>}>
            <div className="flex shrink-0 flex-col gap-0.5">
              {closed.length === 0 && <span className="text-muted-foreground text-sm">No card is done yet.</span>}
              {closed.slice(0, 12).map((c) => {
                const a = agent(c.agentId);
                return (
                  <button key={c.key} type="button" onClick={() => go('board', { card: c.key })} className="hover:bg-accent flex items-center gap-2 rounded-md px-1 py-1 text-left">
                    {a && <AgentAvatar agent={a} size="sm" tooltip={false} />}
                    <span className="min-w-0 flex-1 truncate text-xs"><span className="text-muted-foreground font-mono">{c.key}</span> · {c.title}</span>
                    <span className="text-muted-foreground text-[11px]">{stamp(c.updated)}</span>
                  </button>
                );
              })}
            </div>
          </Tile>
        );
      case 'wins':
        return (
          <Tile key={id} title="What went well" className={cls} scrollLabel="What went well" actions={<SeeAll title="What went well" count={wins.length}>{wins.map((w) => <div key={w.id} className="flex flex-col gap-0.5 rounded-md border p-2.5"><span className="text-sm font-medium">{w.title}</span><span className="text-muted-foreground text-xs">{w.detail}</span></div>)}</SeeAll>}>
            <div className="flex shrink-0 flex-col gap-2">
              {wins.length === 0 && <span className="text-muted-foreground text-sm">Nothing recorded yet.</span>}
              {wins.slice(0, 8).map((w) => {
                const a = agent(w.agentId);
                return (
                  <div key={w.id} className="flex gap-2">
                    {a && <AgentAvatar agent={a} size="sm" tooltip={false} />}
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-xs font-medium">{w.title}</span>
                      <span className="text-muted-foreground line-clamp-1 text-[11px]">{w.detail}</span>
                    </span>
                  </div>
                );
              })}
            </div>
          </Tile>
        );
      case 'products': {
        const unassigned = agents.filter((a) => !productAssignments[a.id]);
        return (
          <Tile key={id} title="Products in progress" hint={products.length ? undefined : 'none defined'} className={cls} scrollLabel="Products in progress"
            actions={!editingProducts && <Button size="sm" variant="ghost" onClick={() => setEditingProducts(true)}>{products.length ? 'Edit' : 'Define products'}</Button>}>
            {editingProducts ? <ProductsEditor products={products} agents={agents} assignments={productAssignments} onDone={() => setEditingProducts(false)} /> : <div className="flex shrink-0 flex-col gap-2">
              {products.length === 0 && <span className="text-muted-foreground text-sm">No products defined for this floor yet.</span>}
              {products.map((p) => {
                const members = agents.filter((a) => productAssignments[a.id] === p.id);
                return (
                  <div key={p.id} className="flex flex-col gap-1 rounded-lg border p-2.5">
                    <span className="text-sm font-medium">{p.name}</span>
                    {p.repo && <span className="text-muted-foreground text-[11px]">{p.repo}</span>}
                    <div className="flex flex-wrap gap-1">
                      {members.map((a) => <AgentAvatar key={a.id} agent={a} size="sm" />)}
                      {members.length === 0 && <span className="text-muted-foreground text-xs">No agents assigned</span>}
                    </div>
                  </div>
                );
              })}
              {unassigned.length > 0 && (
                <div className="flex flex-col gap-1 rounded-lg border p-2.5">
                  <span className="text-muted-foreground text-xs">Unassigned</span>
                  <div className="flex flex-wrap gap-1">
                    {unassigned.map((a) => <AgentAvatar key={a.id} agent={a} size="sm" />)}
                  </div>
                </div>
              )}
            </div>}
          </Tile>
        );
      }
    }
  };

  return (
    <Screen className={space}>
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <div className="flex flex-col">
          <h1 className="text-xl font-semibold tracking-tight">{greeting}</h1>
          <span className="text-muted-foreground text-xs">{agents.filter((a) => a.status === 'working').length} of {agents.length} agents working · {asks.length} waiting on you</span>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Stat label="Tokens today" value={usageReported ? Number(tokens.toFixed(1)) : '—'} decimals={1} suffix={usageReported ? 'M' : undefined} />
          <Stat label="Done" value={closed.length} />
          <Stat label="Blocked" value={cards.filter((c) => c.status === 'blocked').length} />
          <Button variant="outline" onClick={() => go('health')} className="h-12 gap-2">
            <span className={cn('size-2.5 rounded-full', stateDot[healthState])} />
            <span className="flex flex-col items-start leading-tight">
              <span className="text-xs">Health</span>
              <span className="text-muted-foreground text-[11px]">{failing ? `${failing} failing` : degraded ? `${degraded} degraded` : 'all good'}</span>
            </span>
          </Button>
          <Button variant="outline" className="h-12" onClick={() => go('team', { import: '1' })} title="Import agents from Claude, Codex or Munder Difflin">Import agents</Button>
          <CustomizeHome layout={layout} onChange={saveLayout} />
          {lead && <Button className="h-12" onClick={() => openAgent(lead.id)}>Brief {lead.name}</Button>}
        </div>
      </div>

      {tiles.length === 0 && <span className="text-muted-foreground text-sm">Every tile is hidden. Use Customize to show some.</span>}
      <div className={cn('grid flex-1 grid-cols-1 items-stretch lg:min-h-0 lg:grid-flow-dense lg:auto-rows-[minmax(0,1fr)] lg:grid-cols-3', space)}>
        {tiles.map((t) => tile(t.id, t.size))}
      </div>
      <GatherStatusPanel ctx={gatherCtx} onClose={() => setGatherCtx(null)} />
    </Screen>
  );
}
