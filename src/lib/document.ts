import type { Block, EngineMode, Gutter, PageInput, PageLayout } from './types';
import { analyzePage, documentGutter, headKeys } from './layoutEngine';
import { buildVocabulary, joinWrapped } from './text';

const heads = new WeakMap<PageInput, string[]>();
const cache = new WeakMap<PageInput, Map<string, PageLayout>>();

function cached(page: PageInput, engine: EngineMode, hint: Gutter | null, repeated: string[], vocabulary?: ReadonlySet<string>): PageLayout {
  const key = `${engine}:${hint ? hint.center.toFixed(2) : ''}:${repeated.join('|')}:${vocabulary?.size ?? ''}`;
  let byKey = cache.get(page);
  if (!byKey) cache.set(page, (byKey = new Map()));
  let layout = byKey.get(key);
  if (!layout) byKey.set(key, (layout = analyzePage(page, { engine, gutterHint: hint, repeated: new Set(repeated), vocabulary })));
  return layout;
}

/** Words seen intact anywhere in the document. The "-" marks a block's first word as possibly the end of one broken before it. */
export const documentVocabulary = (layouts: PageLayout[]): Set<string> => buildVocabulary(layouts.flatMap((l) => l.blocks.flatMap((b) => ['-', ...b.lines])));

/** Analyses every page, then revisits pages with no gutter of their own using the document's gutter. Pauses after each page. */
function* analysis(pages: PageInput[], engine: EngineMode, complete: boolean): Generator<void, PageLayout[]> {
  // A header or footer counts as repeated once the same wording appears on two pages.
  const counts = new Map<string, number>();
  const keys = pages.map((p) => {
    let k = heads.get(p);
    if (!k) heads.set(p, (k = [...new Set(headKeys(p))]));
    k.forEach((key) => counts.set(key, (counts.get(key) ?? 0) + 1));
    return k;
  });
  const repeated = keys.map((k) => k.filter((key) => counts.get(key)! >= 2));
  const first: PageLayout[] = [];
  for (const [i, p] of pages.entries()) {
    first.push(cached(p, 'v2', null, repeated[i]));
    yield;
  }
  const hint = documentGutter(first);
  // Only once every page is in, or each new page would mean reading all the others again.
  const vocabulary = complete && pages.length > 1 ? documentVocabulary(first) : undefined;
  const layouts: PageLayout[] = [];
  for (const [i, p] of pages.entries()) {
    layouts.push(cached(p, engine, first[i].gutter || !hint ? null : hint, repeated[i], vocabulary));
    yield;
  }
  return layouts;
}

export function analyzeDocument(pages: PageInput[], engine: EngineMode, complete = true): PageLayout[] {
  const steps = analysis(pages, engine, complete);
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}

/** Does the same work in short slices, so the page stays responsive. Results are cached: analyzeDocument is then immediate. */
export async function prepareDocument(pages: PageInput[], engine: EngineMode, slice = 12): Promise<void> {
  const steps = analysis(pages, engine, true);
  let started = performance.now();
  while (!steps.next().done) {
    if (performance.now() - started < slice) continue;
    await new Promise((resolve) => setTimeout(resolve));
    started = performance.now();
  }
}

/** The reader's changes to one page. */
export interface PageEdit {
  order?: string[];
  included: Record<string, boolean>;
  /** Corrected text, by block. */
  text?: Record<string, string>;
  /** Corrected table cells, by block. */
  rows?: Record<string, string[][]>;
}

export const isIncluded = (b: Block, edit?: PageEdit): boolean => edit?.included[b.id] ?? b.includedByDefault;

export function orderBlocks(blocks: Block[], edit?: PageEdit): Block[] {
  if (!edit?.order) return blocks;
  const byId = new Map(blocks.map((b) => [b.id, b]));
  return edit.order.flatMap((id) => byId.get(id) ?? []);
}

/** A block with the reader's corrections applied. */
export function correctBlock(b: Block, edit?: PageEdit): Block {
  const text = edit?.text?.[b.id];
  const rows = edit?.rows?.[b.id];
  if (text === undefined && rows === undefined) return b;
  return { ...b, text: text ?? b.text, rows: rows ?? b.rows };
}

export const isCorrected = (b: Block, edit?: PageEdit): boolean => edit?.text?.[b.id] !== undefined || edit?.rows?.[b.id] !== undefined;

export const finalBlocks = (layout: PageLayout, edit?: PageEdit): Block[] =>
  orderBlocks(layout.blocks, edit).filter((b) => isIncluded(b, edit)).map((b) => correctBlock(b, edit)).filter((b) => b.rows || b.text.trim());

/** Every change to one document, by engine and page. */
export type DocumentEdits = Record<string, PageEdit>;
export const editKey = (engine: EngineMode, page: number): string => `${engine}-${page}`;

export const documentBlocks = (layouts: PageLayout[], edits: DocumentEdits): Block[] =>
  layouts.flatMap((l) => finalBlocks(l, edits[editKey(l.engine, l.pageNumber)]));

/** Moves the text of row `i` into the row above, for a cell whose text wrapped onto a second line. */
export function mergeRowUp(rows: string[][], i: number): string[][] {
  if (i < 1 || i >= rows.length) return rows;
  const merged = rows[i - 1].map((c, k) => joinWrapped(c.trim(), (rows[i][k] ?? '').trim()).text);
  return [...rows.slice(0, i - 1), merged, ...rows.slice(i + 1)];
}

export function moveBlock(blocks: Block[], id: string, by: -1 | 1): string[] {
  const order = blocks.map((b) => b.id);
  const i = order.indexOf(id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= order.length) return order;
  [order[i], order[j]] = [order[j], order[i]];
  return order;
}
