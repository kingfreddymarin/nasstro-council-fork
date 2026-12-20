import * as React from 'react';
import { Loader2 } from 'lucide-react';
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@/components/animate-ui/components/radix/dialog';
import { findBridge } from '@/data/bridge';
import { useFloor } from '@/data/store';
import { buildSections, type GatherCtx, type GatherSection } from './gather-status';

function SectionBlock({ section }: { section: GatherSection }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{section.title}</h3>
      <pre className="whitespace-pre-wrap break-words rounded bg-muted px-2 py-1.5 font-mono text-[11px] leading-relaxed">{section.body}</pre>
    </div>
  );
}

export function GatherStatusPanel({ ctx, onClose }: { ctx: GatherCtx | null; onClose: () => void }) {
  const objectives = useFloor((s) => s.objectives);
  const cards = useFloor((s) => s.cards);
  const agents = useFloor((s) => s.agents);
  const harnessHome = useFloor((s) => s.floorSetup?.harnessHome ?? null);

  const [boardMd, setBoardMd] = React.useState<string | null | undefined>(undefined);
  const [handoffMd, setHandoffMd] = React.useState<string | null | undefined>(undefined);
  const [memoryMd, setMemoryMd] = React.useState<string | null | undefined>(undefined);
  const [loading, setLoading] = React.useState(false);

  // Reset and reload file content whenever ctx changes.
  React.useEffect(() => {
    if (!ctx) return;
    setBoardMd(undefined);
    setHandoffMd(undefined);
    setMemoryMd(undefined);
    setLoading(true);

    const bridge = findBridge();
    if (!bridge || !harnessHome) {
      setBoardMd(null);
      setHandoffMd(null);
      setMemoryMd(null);
      setLoading(false);
      return;
    }

    // Determine the agent whose files to read.
    const agentId = (() => {
      if (ctx.kind === 'objective') {
        return objectives.find((o) => o.id === ctx.id)?.owner ?? null;
      }
      return cards.find((c) => c.key === ctx.id)?.agentId ?? null;
    })();

    let alive = true;

    const reads: Promise<void>[] = [
      // board.md
      (bridge.readFile
        ? bridge.readFile(harnessHome, 'board.md').then((r) => { if (alive) setBoardMd(r.ok ? r.content : null); })
        : Promise.resolve().then(() => { if (alive) setBoardMd(null); })
      ).catch(() => { if (alive) setBoardMd(null); }),

      // assignee/owner handoff
      (agentId && bridge.readFile
        ? bridge.readFile(harnessHome, `agents/${agentId}/handoff.md`).then((r) => { if (alive) setHandoffMd(r.ok ? r.content : null); })
        : Promise.resolve().then(() => { if (alive) setHandoffMd(null); })
      ).catch(() => { if (alive) setHandoffMd(null); }),

      // assignee/owner memory
      (agentId && bridge.hiveMemory
        ? bridge.hiveMemory(agentId).then((text) => { if (alive) setMemoryMd(text || null); })
        : Promise.resolve().then(() => { if (alive) setMemoryMd(null); })
      ).catch(() => { if (alive) setMemoryMd(null); }),
    ];

    void Promise.all(reads).finally(() => { if (alive) setLoading(false); });

    return () => { alive = false; };
  }, [ctx?.kind, ctx?.id, harnessHome]); // eslint-disable-line react-hooks/exhaustive-deps

  const sections: GatherSection[] = ctx
    ? buildSections(ctx, objectives, cards, agents, { boardMd, handoffMd, memoryMd })
    : [];

  const title = ctx
    ? ctx.kind === 'objective'
      ? `Status: ${objectives.find((o) => o.id === ctx.id)?.title ?? ctx.id}`
      : `Status: ${ctx.id}`
    : 'Gather status';

  return (
    <Dialog open={!!ctx} onOpenChange={(open: boolean) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[80dvh] max-w-xl overflow-hidden">
        <DialogHeader>
          <DialogTitle className="truncate">{title}</DialogTitle>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-3 overflow-y-auto">
          {loading && (
            <span className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-3 animate-spin" /> Reading hive files…
            </span>
          )}
          {sections.map((s, i) => <SectionBlock key={i} section={s} />)}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
