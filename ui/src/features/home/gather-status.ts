// NSC-266: read-only "Gather status" summary assembled from store data + hive files.
// This module is pure (no React, no DOM, no bridge calls) so it can be unit-tested in Node.
import type { Agent, Card, Objective } from '@/data/types';

export interface GatherSection {
  title: string;
  body: string;
}

export type GatherCtx =
  | { kind: 'objective'; id: string }
  | { kind: 'card'; id: string };

/** Build a human-readable plan-progress string from a card's plan steps. */
export function formatPlanProgress(plan: { state: string }[]): string {
  if (!plan.length) return 'No plan steps.';
  const done = plan.filter((s) => s.state === 'done').length;
  const pct = Math.round((done / plan.length) * 100);
  return `${done} / ${plan.length} steps done (${pct}%)`;
}

/**
 * Return lines from boardMd that contain any of the query terms (case-insensitive),
 * up to 10 lines. Returns '' when nothing matches.
 */
export function extractBoardMentions(boardMd: string, terms: string[]): string {
  if (!boardMd || !terms.length) return '';
  const lower = terms.filter(Boolean).map((t) => t.toLowerCase());
  const lines = boardMd
    .split('\n')
    .filter((l) => lower.some((t) => l.toLowerCase().includes(t)));
  return lines.slice(0, 10).join('\n');
}

/**
 * Assemble GatherSections from store data and optionally pre-fetched file content.
 * Pass undefined (not null) to signal "not fetched yet" — those sections are omitted.
 * Pass null to signal "fetch failed / not found".
 */
export function buildSections(
  ctx: GatherCtx,
  objectives: Objective[],
  cards: Card[],
  agents: Agent[],
  fetched: {
    boardMd?: string | null;
    handoffMd?: string | null;
    memoryMd?: string | null;
  } = {},
): GatherSection[] {
  const { boardMd, handoffMd, memoryMd } = fetched;
  const sections: GatherSection[] = [];

  if (ctx.kind === 'objective') {
    const o = objectives.find((x) => x.id === ctx.id);
    if (!o) return [{ title: 'Error', body: 'Objective not found.' }];
    const owner = agents.find((a) => a.id === o.owner);
    const ownCards = cards.filter((c) => o.cardKeys.includes(c.key));
    const doneCount = ownCards.filter((c) => c.status === 'done').length;
    const blockedCount = ownCards.filter((c) => c.status === 'blocked').length;
    const steps = ownCards.flatMap((c) => c.plan);

    sections.push({
      title: 'Objective',
      body: [
        `Title: ${o.title}`,
        `Health: ${o.health}`,
        o.why ? `Why: ${o.why}` : null,
        `Owner: ${owner?.name ?? o.owner}`,
        o.due ? `Due: ${o.due}` : null,
      ].filter(Boolean).join('\n'),
    });

    sections.push({
      title: 'Progress',
      body: [
        `Cards: ${ownCards.length} total · ${doneCount} done · ${ownCards.length - doneCount} open · ${blockedCount} blocked`,
        `Plan: ${formatPlanProgress(steps)}`,
      ].join('\n'),
    });

    if (owner) {
      sections.push({
        title: `Owner: ${owner.name}`,
        body: [
          `Status: ${owner.status}`,
          owner.doing ? `Doing: ${owner.doing}` : null,
          owner.teamNames?.length ? `Teams: ${owner.teamNames.join(', ')}` : null,
        ].filter(Boolean).join('\n'),
      });
    }

    if (boardMd !== undefined) {
      const mentions = extractBoardMentions(boardMd ?? '', [o.title, ...o.cardKeys]);
      sections.push({ title: 'Board mentions', body: mentions || 'None found.' });
    }

    if (handoffMd !== undefined) {
      sections.push({ title: "Owner's handoff", body: handoffMd ? handoffMd.slice(0, 2000) : 'Not found.' });
    }

    if (memoryMd !== undefined) {
      sections.push({ title: "Owner's memory", body: memoryMd ? memoryMd.slice(0, 1500) : 'Not found.' });
    }
  } else {
    const card = cards.find((c) => c.key === ctx.id);
    if (!card) return [{ title: 'Error', body: 'Card not found.' }];
    const assignee = agents.find((a) => a.id === card.agentId);

    sections.push({
      title: `Card: ${card.key}`,
      body: [
        `Title: ${card.title}`,
        `Status: ${card.status}`,
        card.priority ? `Priority: ${card.priority}` : null,
        `Assignee: ${(assignee?.name ?? card.agentId) || 'Unassigned'}`,
        card.description ? `Description: ${card.description.slice(0, 300)}` : null,
      ].filter(Boolean).join('\n'),
    });

    sections.push({
      title: 'Progress',
      body: [
        formatPlanProgress(card.plan),
        card.blockItems?.length ? `Unblock items: ${card.blockItems.join(' · ')}` : null,
        card.doneMeans.length ? `Done when: ${card.doneMeans.slice(0, 3).join('; ')}` : null,
      ].filter(Boolean).join('\n'),
    });

    if (assignee) {
      sections.push({
        title: `Assignee: ${assignee.name}`,
        body: [
          `Status: ${assignee.status}`,
          assignee.doing ? `Doing: ${assignee.doing}` : null,
          assignee.teamNames?.length ? `Teams: ${assignee.teamNames.join(', ')}` : null,
        ].filter(Boolean).join('\n'),
      });
    }

    if (boardMd !== undefined) {
      const keyWords = card.title.split(/\s+/).slice(0, 3).join(' ');
      const mentions = extractBoardMentions(boardMd ?? '', [card.key, keyWords]);
      sections.push({ title: 'Board mentions', body: mentions || 'None found.' });
    }

    if (handoffMd !== undefined) {
      sections.push({ title: "Assignee's handoff", body: handoffMd ? handoffMd.slice(0, 2000) : 'Not found.' });
    }

    if (memoryMd !== undefined) {
      sections.push({ title: "Assignee's memory", body: memoryMd ? memoryMd.slice(0, 1500) : 'Not found.' });
    }
  }

  return sections;
}
