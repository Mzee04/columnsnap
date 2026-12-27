import type { Block, EngineMode, Gutter, PageInput, PageLayout } from './types';
import { analyzePage, documentGutter, headKeys } from './layoutEngine';

const heads = new WeakMap<PageInput, string[]>();
const cache = new WeakMap<PageInput, Map<string, PageLayout>>();

function cached(page: PageInput, engine: EngineMode, hint: Gutter | null, repeated: string[]): PageLayout {
  const key = `${engine}:${hint ? hint.center.toFixed(2) : ''}:${repeated.join('|')}`;
  let byKey = cache.get(page);
  if (!byKey) cache.set(page, (byKey = new Map()));
  let layout = byKey.get(key);
  if (!layout) byKey.set(key, (layout = analyzePage(page, { engine, gutterHint: hint, repeated: new Set(repeated) })));
  return layout;
}

/** Analyses every page, then revisits pages with no gutter of their own using the document's gutter. */
export function analyzeDocument(pages: PageInput[], engine: EngineMode): PageLayout[] {
  // A header or footer counts as repeated once the same wording appears on two pages.
  const counts = new Map<string, number>();
  const keys = pages.map((p) => {
    let k = heads.get(p);
    if (!k) heads.set(p, (k = [...new Set(headKeys(p))]));
    k.forEach((key) => counts.set(key, (counts.get(key) ?? 0) + 1));
    return k;
  });
  const repeated = keys.map((k) => k.filter((key) => counts.get(key)! >= 2));
  const first = pages.map((p, i) => cached(p, 'v2', null, repeated[i]));
  const hint = documentGutter(first);
  return pages.map((p, i) => cached(p, engine, first[i].gutter || !hint ? null : hint, repeated[i]));
}

/** The reader's changes to one page. */
export interface PageEdit {
  order?: string[];
  included: Record<string, boolean>;
}

export const isIncluded = (b: Block, edit?: PageEdit): boolean => edit?.included[b.id] ?? b.includedByDefault;

export function orderBlocks(blocks: Block[], edit?: PageEdit): Block[] {
  if (!edit?.order) return blocks;
  const byId = new Map(blocks.map((b) => [b.id, b]));
  return edit.order.flatMap((id) => byId.get(id) ?? []);
}

export const finalBlocks = (layout: PageLayout, edit?: PageEdit): Block[] =>
  orderBlocks(layout.blocks, edit).filter((b) => isIncluded(b, edit));

export function moveBlock(blocks: Block[], id: string, by: -1 | 1): string[] {
  const order = blocks.map((b) => b.id);
  const i = order.indexOf(id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= order.length) return order;
  [order[i], order[j]] = [order[j], order[i]];
  return order;
}
