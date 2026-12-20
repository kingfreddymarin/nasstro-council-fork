// STD-23: edit floor products and agent assignments. Modelled on ObjectivesEditor.
import * as React from 'react';
import { Button } from '@/components/animate-ui/components/buttons/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useDispatch } from '@/data/store';
import { MAX_PRODUCTS, newProduct, type ProductInput } from '@/data/products';
import type { Agent, FloorProduct } from '@/data/types';

const select = 'border-input bg-background h-8 rounded-md border px-2 text-sm';

export function ProductsEditor({ products, agents, assignments, onDone }: {
  products: FloorProduct[];
  agents: Pick<Agent, 'id' | 'name'>[];
  assignments: Record<string, string>;
  onDone: () => void;
}) {
  const dispatch = useDispatch();
  const [rows, setRows] = React.useState<ProductInput[]>(() => products.map(({ id, name, color, repo, description }) => ({ id, name, ...(color ? { color } : {}), ...(repo ? { repo } : {}), ...(description ? { description } : {}) })));
  const [localAssign, setLocalAssign] = React.useState<Record<string, string>>(() => ({ ...assignments }));
  const [saving, setSaving] = React.useState(false);

  const edit = (id: string, patch: Partial<ProductInput>) => setRows((rs) => rs.map((r) => r.id === id ? { ...r, ...patch } : r));

  const save = async () => {
    setSaving(true);
    // Upsert each product, delete removed ones, then apply assignments.
    const removed = products.filter((p) => !rows.some((r) => r.id === p.id));
    for (const p of removed) await dispatch({ type: 'products.delete', productId: p.id });
    for (const r of rows.filter((r) => r.name.trim())) await dispatch({ type: 'products.set', product: { ...r, name: r.name.trim() } });
    // Build assignment diff: null = unassign, string = assign.
    const diff: Record<string, string | null> = {};
    for (const a of agents) {
      const before = assignments[a.id] ?? null;
      const after = localAssign[a.id] ?? null;
      if (before !== after) diff[a.id] = after;
    }
    if (Object.keys(diff).length) await dispatch({ type: 'products.assign', assignments: diff });
    setSaving(false);
    onDone();
  };

  const knownIds = new Set(rows.map((r) => r.id));

  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      {rows.map((r, i) => (
        <fieldset key={r.id} className="flex flex-col gap-1.5 rounded-lg border p-2.5">
          <Label htmlFor={`prod-name-${r.id}`}>Product {i + 1}</Label>
          <Input id={`prod-name-${r.id}`} placeholder="Product name" maxLength={100} value={r.name} onChange={(e) => edit(r.id, { name: e.target.value })} />
          <Input id={`prod-repo-${r.id}`} aria-label="Repository / workspace (optional)" placeholder="repo path or URL (display only)" maxLength={200} value={r.repo ?? ''} onChange={(e) => edit(r.id, { repo: e.target.value || undefined })} />
          <span className="flex items-center gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))}>Remove</Button>
          </span>
        </fieldset>
      ))}
      {rows.length === 0 && <span className="text-muted-foreground text-sm">No products. Add one, or save to clear the list.</span>}

      {agents.length > 0 && rows.some((r) => r.name.trim()) && (
        <fieldset className="flex flex-col gap-1.5 rounded-lg border p-2.5">
          <legend className="px-1 text-sm font-medium">Agent assignments</legend>
          {agents.map((a) => (
            <span key={a.id} className="flex items-center gap-2 text-sm">
              <span className="w-28 truncate">{a.name}</span>
              <select
                aria-label={`Product for ${a.name}`}
                className={select}
                value={localAssign[a.id] ?? ''}
                onChange={(e) => setLocalAssign((prev) => { const next = { ...prev }; if (e.target.value) next[a.id] = e.target.value; else delete next[a.id]; return next; })}
              >
                <option value="">Unassigned</option>
                {rows.filter((r) => r.name.trim()).map((r) => <option key={r.id} value={r.id}>{r.name.trim()}</option>)}
              </select>
            </span>
          ))}
        </fieldset>
      )}

      <span className="flex items-center gap-2">
        <Button type="button" size="sm" variant="outline" disabled={rows.length >= MAX_PRODUCTS} onClick={() => setRows((rs) => [...rs, newProduct(rs)])}>Add product</Button>
        <span className="ml-auto flex gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={onDone}>Cancel</Button>
          <Button type="submit" size="sm" disabled={saving}>Save</Button>
        </span>
      </span>
    </form>
  );
}
