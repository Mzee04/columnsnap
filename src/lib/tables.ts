import type { TextItem } from './types';
import { median, type Line } from './geometry';

export const TABLE_CAPTION = /^table\s*(?:\d|[IVX]+\b)/i;
const NUMBER = /^[-+\u2212\u00B1(]?\d[\d.,:\u00D7]*[%)*]?$/;

const anchors = (l: Line) => l.segments.map((s) => [s.x0, (s.x0 + s.x1) / 2, s.x1]);

/** Number of cells in `a` that line up with a cell in `b` by left edge, centre or right edge. */
function alignedCells(a: Line, b: Line, skipFirst = false): number {
  const tol = 0.5 * Math.max(a.size, b.size);
  const other = anchors(b);
  return anchors(a).filter((cell, i) => !(skipFirst && i === 0) && other.some((o) => cell.some((v, k) => Math.abs(v - o[k]) <= tol))).length;
}

/** Marks runs of at least two consecutive lines whose internal gaps line up. */
export function findTableRuns(lines: Line[], eligible: (l: Line) => boolean = () => true): [number, number][] {
  const close = (a: Line, b: Line) => b.baseline - a.baseline < 3.2 * Math.max(a.size, b.size);
  const seed = (i: number) =>
    i + 1 < lines.length && [lines[i], lines[i + 1]].every((l) => l.segments.length >= 3 && eligible(l)) &&
    close(lines[i], lines[i + 1]) && alignedCells(lines[i], lines[i + 1]) >= 2;
  const extends_ = (l: Line, next: Line) => l.segments.length >= 2 && eligible(l) && alignedCells(l, next, true) >= 1;
  const runs: [number, number][] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!seed(i)) continue;
    let from = i;
    let to = i + 1;
    while (to + 1 < lines.length && close(lines[to], lines[to + 1]) && extends_(lines[to + 1], lines[to])) to++;
    const floor = runs.length ? runs[runs.length - 1][1] + 1 : 0;
    while (from > floor && close(lines[from - 1], lines[from]) && extends_(lines[from - 1], lines[from])) from--;
    runs.push([from, to]);
    i = to;
  }
  return runs;
}

/** At least a third of the words are numbers. */
export function numeric(l: Line): boolean {
  const w = l.text.split(' ');
  return w.length >= 4 && w.filter((t) => NUMBER.test(t)).length >= 0.3 * w.length;
}

/**
 * Finds the lines that belong to a captioned table, above or below the caption. The caption is the
 * evidence that the rows are a table, so they do not have to line up the way `findTableRuns` needs.
 * Two lines of `columnText` in a row mean the table has ended and the columns have resumed.
 */
export function captionedTables(lines: Line[], width: number, isCaption: (l: Line) => boolean = () => true, columnText: (l: Line) => boolean = () => false): [number, number][] {
  const tabular = (l: Line) => {
    if (numeric(l)) return true;
    if (l.segments.length === 1) return l.x1 - l.x0 < 0.5 * width;
    return l.segments.every((s) => s.x1 - s.x0 < 0.6 * width);
  };
  const near = (a: Line, b: Line) => Math.abs(a.baseline - b.baseline) < 3.5 * Math.max(a.size, b.size, 7);
  const found: [number, number][] = [];
  lines.forEach((caption, i) => {
    if (!TABLE_CAPTION.test(caption.text) || !isCaption(caption)) return;
    const scan = (dir: -1 | 1): [number, number] | null => {
      let j = i + dir;
      // The caption's own wrapped lines come first when the table is below it.
      const wraps = (l: Line, before: Line) => l.segments.length === 1 && Math.abs(l.size - caption.size) < 0.3 && l.baseline - before.baseline < 1.5 * l.size;
      if (dir === 1) while (j < lines.length && wraps(lines[j], lines[j - 1])) j++;
      const start = j;
      const resumed = (k: number) => columnText(lines[k]) && lines[k + dir] !== undefined && columnText(lines[k + dir]);
      while (lines[j] && !resumed(j) && near(lines[j], lines[j - dir]) && tabular(lines[j]) && !/^(?:table|fig)/i.test(lines[j].text)) j += dir;
      let [from, to] = dir === 1 ? [start, j - 1] : [j + 1, start];
      const row = (l: Line) => l.segments.length >= 2 || numeric(l);
      const zone = lines.slice(from, to + 1).filter(row);
      const size = median(zone.map((l) => l.size));
      // A single line at either end is more likely the text next to the table, unless it is a short
      // label in the table's own smaller type, or a superscript.
      const own = (l: Line) => row(l) || l.size < 0.8 * size || (l.text.length < 25 && l.size < 0.97 * caption.size && Math.abs(l.size - size) < 0.2);
      while (from <= to && !own(lines[from])) from++;
      while (to >= from && !own(lines[to])) to--;
      const rows = zone.length;
      return rows >= 3 ? [from, to] : null;
    };
    const [above, below] = [scan(-1), scan(1)];
    const size = (r: [number, number] | null) => (r ? r[1] - r[0] : -1);
    const best = size(above) >= size(below) ? above : below;
    if (best && !found.some(([a, b]) => best[0] <= b && best[1] >= a)) found.push(best);
  });
  return found.sort((a, b) => a[0] - b[0]);
}

/** Header cells set on their side, as wide result tables often have. */
export function rotatedHeader(lines: Line[], items: TextItem[]): TextItem[] {
  const [first] = lines;
  const x0 = Math.min(...lines.map((l) => l.x0));
  const x1 = Math.max(...lines.map((l) => l.x1));
  const above = items.filter(
    (it) => it.rotated && it.str.trim() && it.x > x0 && it.x < x1 + it.height && it.y > first.baseline - 3 * first.size && it.y < first.baseline + 0.8 * first.size,
  );
  return above.length >= 3 ? above : [];
}

interface Cell {
  x0: number;
  x1: number;
  text: string;
}

/** Pieces of a line that touch or are one word space apart. Finer than `Line.segments`. */
function cells(l: Line): Cell[] {
  const out: Cell[] = [];
  l.runs.forEach((r, i) => {
    const prev = l.runs[i - 1];
    const gap = prev ? r.x0 - prev.x1 : Infinity;
    // Neighbouring numbers are separate cells even in a table set so tight that the gap is one space.
    if (gap > 0.45 * l.size || (gap > 0.15 * l.size && NUMBER.test(r.text) && NUMBER.test(prev!.text))) out.push({ x0: r.x0, x1: r.x1, text: r.text });
    else {
      const c = out[out.length - 1];
      c.text += (gap > 0.15 * l.size || r.spaceBefore ? ' ' : '') + r.text;
      c.x1 = Math.max(c.x1, r.x1);
    }
  });
  return out;
}

/** Large brackets are drawn from pieces with no Unicode value. */
const isBracketPiece = (s: string) => /^[\uE000-\uF8FF[\]\s]*$/.test(s);

/**
 * Reads a table into a grid. Columns are the strips that text fills, separated by strips that
 * (almost) every row leaves empty, so a merged cell or an empty one does not shift its row.
 */
export function tableRows(lines: Line[], header: TextItem[] = []): string[][] {
  const size = median(lines.map((l) => l.size));
  // Superscripts on a baseline of their own join the row they touch.
  const rows: { baseline: number; cells: Cell[] }[] = lines.filter((l) => l.size >= 0.8 * size).map((l) => ({ baseline: l.baseline, cells: cells(l) }));
  for (const l of lines.filter((q) => q.size < 0.8 * size)) {
    const host = rows.reduce((a, b) => (Math.abs(b.baseline - l.baseline) < Math.abs(a.baseline - l.baseline) ? b : a));
    if (Math.abs(host.baseline - l.baseline) > 0.6 * size) {
      rows.push({ baseline: l.baseline, cells: cells(l) });
      continue;
    }
    for (const c of cells(l)) {
      const at = host.cells.find((h) => c.x0 >= h.x0 && c.x0 - h.x1 < 0.4 * size);
      if (at) {
        at.text += c.text;
        at.x1 = Math.max(at.x1, c.x1);
      } else host.cells.push(c);
    }
  }
  rows.sort((a, b) => a.baseline - b.baseline);
  const kept = rows.filter((r) => !r.cells.every((c) => isBracketPiece(c.text)));
  if (kept.length === 0) return [lines.map((l) => l.text)];

  const x0 = Math.min(...kept.flatMap((r) => r.cells.map((c) => c.x0)));
  const x1 = Math.max(...kept.flatMap((r) => r.cells.map((c) => c.x1)));
  const STEP = 0.5;
  const cover = new Array<number>(Math.ceil((x1 - x0) / STEP) + 1).fill(0);
  for (const r of kept) {
    const seen = new Set<number>();
    for (const c of r.cells) for (let b = Math.floor((c.x0 - x0) / STEP); b < Math.ceil((c.x1 - x0) / STEP); b++) seen.add(b);
    seen.forEach((b) => cover[b]++);
  }
  // A few rows may cross a gap: headings over two columns, merged cells.
  const allowed = Math.floor(0.25 * kept.length);
  const need = (lines.filter(numeric).length >= 0.6 * kept.length ? 0.2 : kept.length < 5 ? 0.9 : 0.45) * size;
  const cuts: number[] = [];
  let from = -1;
  cover.forEach((n, b) => {
    if (n <= allowed && from < 0) from = b;
    if (n <= allowed || from < 0) return;
    if (from > 0 && (b - from) * STEP >= need) cuts.push(x0 + ((from + b) / 2) * STEP);
    from = -1;
  });

  // A cell belongs where most of it sits; one that covers several columns starts in the first.
  const place = (c: Cell) => {
    const inside = cuts.filter((x) => x > c.x0 + 0.5 && x < c.x1 - 0.5).length;
    return cuts.filter((x) => x <= (inside > 1 ? c.x0 + 0.5 : (c.x0 + c.x1) / 2)).length;
  };
  const grid = kept.map((r) => {
    const row = new Array<string>(cuts.length + 1).fill('');
    for (const c of [...r.cells].sort((a, b) => a.x0 - b.x0)) {
      const k = place(c);
      row[k] = row[k] ? `${row[k]} ${c.text}` : c.text;
    }
    return row;
  });
  if (header.length > 0) {
    const head = new Array<string>(cuts.length + 1).fill('');
    for (const it of header) {
      const x = it.x - 0.3 * it.height;
      const k = place({ x0: x, x1: x, text: '' });
      head[k] = head[k] ? `${head[k]} ${it.str.trim()}` : it.str.trim();
    }
    // Upright labels such as "Method" share the header row with the rotated ones.
    if (head.every((h, k) => !h || !grid[0][k])) grid[0] = head.map((h, k) => h || grid[0][k]);
    else grid.unshift(head);
  }
  return grid;
}
