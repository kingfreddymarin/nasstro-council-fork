// STD-23: products.set / products.delete / products.assign command lane.
// Stored in paramount-preferences.json["products"] as { items, assignments }.
import type { ParamountErrorCode, ParamountResult } from '../preload/paramount';

export interface ProductsDeps {
  savePreference(key: 'products', value: Record<string, unknown>): void;
  productsPreference(): Record<string, unknown>;
}

type Fail = (code: ParamountErrorCode, message: string, cause?: unknown) => ParamountResult;

export const PRODUCTS_COMMANDS = ['products.set', 'products.delete', 'products.assign'] as const;
export type ParamountProductsCommand =
  | { type: 'products.set'; product: Record<string, unknown> }
  | { type: 'products.delete'; productId: string }
  | { type: 'products.assign'; assignments: Record<string, string | null> };

const MAX_PRODUCTS = 10;
const isId = (v: unknown): v is string => typeof v === 'string' && /^[\w\-.]{1,64}$/.test(v);

function readItems(raw: Record<string, unknown>): Record<string, unknown>[] {
  return Array.isArray(raw.items) ? raw.items.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : [];
}

function readAssignments(raw: Record<string, unknown>): Record<string, string> {
  const src = raw.assignments && typeof raw.assignments === 'object' && !Array.isArray(raw.assignments) ? (raw.assignments as Record<string, unknown>) : {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(src)) if (typeof v === 'string' && v) out[k] = v;
  return out;
}

/** Pure helper: derive the PRODUCT context line an agent should see at spawn.
 *  Returns '' when unassigned or when the preference structure is absent/malformed. */
export function productLineForAgent(agentId: string, prefs: Record<string, unknown>): string {
  const products = prefs.products;
  if (!products || typeof products !== 'object' || Array.isArray(products)) return '';
  const p = products as Record<string, unknown>;
  const assignments = p.assignments;
  const items = p.items;
  if (!assignments || typeof assignments !== 'object' || !Array.isArray(items)) return '';
  const assignedId = (assignments as Record<string, string>)[agentId];
  if (!assignedId) return '';
  const found = items.find((it: unknown) => it && typeof it === 'object' && (it as Record<string, unknown>).id === assignedId) as Record<string, unknown> | undefined;
  if (!found || typeof found.name !== 'string' || !found.name) return '';
  const repo = typeof found.repo === 'string' && found.repo ? ` (${found.repo})` : '';
  const desc = typeof found.description === 'string' && found.description ? ` — ${found.description}` : '';
  return `PRODUCT: ${found.name}${repo}${desc}`;
}

export function dispatchProducts(command: ParamountProductsCommand, deps: ProductsDeps, fail: Fail, markWrite: () => void): ParamountResult | null {
  const current = deps.productsPreference();
  switch (command.type) {
    case 'products.set': {
      const p = command.product;
      if (!isId(p.id)) return fail('INVALID_INPUT', 'product.id must be a 1–64 character identifier');
      if (typeof p.name !== 'string' || !p.name.trim() || p.name.length > 100) return fail('INVALID_INPUT', 'product.name is required and must be at most 100 characters');
      if (p.color !== undefined && typeof p.color !== 'string') return fail('INVALID_INPUT', 'color must be a string');
      if (p.repo !== undefined && typeof p.repo !== 'string') return fail('INVALID_INPUT', 'repo must be a string');
      if (p.description !== undefined && (typeof p.description !== 'string' || p.description.length > 300)) return fail('INVALID_INPUT', 'description must be text of at most 300 characters');
      const extra = Object.keys(p).filter((k) => !['id', 'name', 'color', 'repo', 'description'].includes(k));
      if (extra.length) return fail('INVALID_INPUT', `Unknown fields: ${extra.join(', ')}`);
      const existing = readItems(current);
      const idx = existing.findIndex((x) => x.id === p.id);
      let items: Record<string, unknown>[];
      if (idx >= 0) {
        items = existing.map((x, i) => i === idx ? { id: p.id, name: (p.name as string).trim(), ...(p.color ? { color: p.color } : {}), ...(p.repo ? { repo: p.repo } : {}), ...(p.description ? { description: p.description } : {}) } : x);
      } else {
        if (existing.length >= MAX_PRODUCTS) return fail('INVALID_INPUT', `Floor can have at most ${MAX_PRODUCTS} products`);
        items = [...existing, { id: p.id, name: (p.name as string).trim(), ...(p.color ? { color: p.color } : {}), ...(p.repo ? { repo: p.repo } : {}), ...(p.description ? { description: p.description } : {}) }];
      }
      markWrite();
      deps.savePreference('products', { items, assignments: readAssignments(current) });
      return null;
    }
    case 'products.delete': {
      if (!isId(command.productId)) return fail('INVALID_INPUT', 'productId must be a valid identifier');
      const items = readItems(current).filter((x) => x.id !== command.productId);
      const assignments: Record<string, string> = {};
      for (const [k, v] of Object.entries(readAssignments(current))) {
        if (v !== command.productId) assignments[k] = v;
      }
      markWrite();
      deps.savePreference('products', { items, assignments });
      return null;
    }
    case 'products.assign': {
      const incoming = command.assignments;
      if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return fail('INVALID_INPUT', 'assignments must be an object');
      const knownProducts = new Set(readItems(current).map((x) => x.id as string));
      for (const [agentId, productId] of Object.entries(incoming)) {
        if (!isId(agentId)) return fail('INVALID_INPUT', `Agent id "${agentId}" is not a valid identifier`);
        if (productId !== null && !knownProducts.has(productId as string)) return fail('NOT_FOUND', `Product "${productId}" does not exist`);
      }
      const assignments = { ...readAssignments(current) };
      for (const [agentId, productId] of Object.entries(incoming)) {
        if (productId === null) delete assignments[agentId];
        else assignments[agentId] = productId as string;
      }
      markWrite();
      deps.savePreference('products', { items: readItems(current), assignments });
      return null;
    }
  }
}
