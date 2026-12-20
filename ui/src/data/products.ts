// STD-23: floor product/project tracking.
// Products are defined by the owner, stored in paramount-preferences.json["products"],
// and read by this module. Agents see their product assignment from that preferences file.
import type { FloorProduct } from './types';

export const MAX_PRODUCTS = 10;

const text = (v: unknown) => (typeof v === 'string' ? v : '');

/** Reads `preferences.products`; malformed entries are dropped silently. */
export function productsOf(raw: unknown): FloorProduct[] {
  const root = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const items = Array.isArray(root.items) ? (root.items as unknown[]) : [];
  const out: FloorProduct[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    const id = text(p.id);
    const name = text(p.name).trim();
    if (!id || !name) continue;
    out.push({ id, name, ...(text(p.color) ? { color: text(p.color) } : {}), ...(text(p.repo) ? { repo: text(p.repo) } : {}), ...(text(p.description) ? { description: text(p.description) } : {}) });
  }
  return out.slice(0, MAX_PRODUCTS);
}

/** Reads `preferences.products.assignments`; unknown agent ids are ignored at read time. */
export function productAssignmentsOf(raw: unknown): Record<string, string> {
  const root = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const src = root.assignments && typeof root.assignments === 'object' && !Array.isArray(root.assignments) ? (root.assignments as Record<string, unknown>) : {};
  const out: Record<string, string> = {};
  for (const [agentId, productId] of Object.entries(src)) {
    if (typeof productId === 'string' && productId) out[agentId] = productId;
  }
  return out;
}

export type ProductInput = Pick<FloorProduct, 'id' | 'name'> & Partial<Pick<FloorProduct, 'color' | 'repo' | 'description'>>;

export function newProduct(existing: { id: string }[], now = Date.now()): ProductInput {
  let id = `prd-${now.toString(36)}`;
  for (let n = 2; existing.some((p) => p.id === id); n++) id = `prd-${now.toString(36)}-${n}`;
  return { id, name: '' };
}
