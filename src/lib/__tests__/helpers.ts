import type { PageInput, TextItem } from '../types';

export const W = 612;
export const H = 792;
/** Rough average glyph width, enough to give synthetic runs believable extents. */
export const CHAR = 0.46;

export const run = (str: string, x: number, y: number, size = 10, extra: Partial<TextItem> = {}): TextItem => ({
  str, x, y, width: extra.width ?? str.length * size * CHAR, height: size, hasEOL: false, ...extra,
});

export const page = (items: TextItem[], extra: Partial<PageInput> = {}): PageInput => ({
  pageNumber: 1, width: W, height: H, items, hasImages: false, ...extra,
});

const FILL = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda sigma omega rho tau phi chi psi upsilon '.repeat(8);

/** A line of filler that starts with a unique tag and is as wide as the column. */
export const line = (tag: string, x: number, y: number, width: number, size = 10, extra: Partial<TextItem> = {}): TextItem => {
  const chars = Math.floor(width / (size * CHAR));
  const text = `${tag} ${FILL}`.slice(0, chars).trimEnd();
  return run(text, x, y, size, { width: width - 1, ...extra });
};

export interface Columns {
  left: [x: number, width: number];
  right: [x: number, width: number];
}

export const SYMMETRIC: Columns = { left: [54, 241], right: [317, 241] };
/** 38 / 62 split of the text area. */
export const ASYMMETRIC: Columns = { left: [48, 188], right: [256, 308] };

/** Rows written left, right, left, right: the stream order that scrambles copy-paste. */
export function interleaved(cols: Columns, rows: number, top = 200, step = 12, rightOffset = 0): TextItem[] {
  const items: TextItem[] = [];
  for (let i = 0; i < rows; i++) {
    const y = top + i * step;
    items.push(line(`L${i}`, cols.left[0], y, cols.left[1]));
    items.push(line(`R${i}`, cols.right[0], y + rightOffset, cols.right[1], 10, { hasEOL: true }));
  }
  return items;
}

/** Splits every run into single words with proportional positions, as LaTeX output often arrives. */
export function intoWords(items: TextItem[]): TextItem[] {
  return items.flatMap((it) => {
    const per = it.width / it.str.length;
    return [...it.str.matchAll(/\S+/g)].map((m) => ({ ...it, str: m[0], x: it.x + m.index * per, width: m[0].length * per }));
  });
}

/** Order in which tags such as L0 and R3 appear in some text. */
export const tags = (text: string): string[] => text.match(/\b[LR]\d+\b/g) ?? [];
export const expectedOrder = (rows: number): string[] => [
  ...Array.from({ length: rows }, (_, i) => `L${i}`),
  ...Array.from({ length: rows }, (_, i) => `R${i}`),
];
