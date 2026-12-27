import type { Gutter } from './types';
import { groupLines, median, percentile, type Line, type Run } from './geometry';

export const BINS = 100;

/** Share of each vertical strip covered by body-sized text, measured in lines. */
export function buildHistogram(runs: Run[], pageWidth: number, body: number): number[] {
  const bins = new Array<number>(BINS).fill(0);
  const w = pageWidth / BINS;
  for (const r of runs) {
    if (r.size < 0.75 * body || r.size > 1.25 * body) continue;
    const from = Math.max(0, Math.floor(r.x0 / w));
    const to = Math.min(BINS - 1, Math.floor(r.x1 / w));
    for (let b = from; b <= to; b++) {
      bins[b] += Math.max(0, Math.min(r.x1, (b + 1) * w) - Math.max(r.x0, b * w)) / w;
    }
  }
  return bins;
}

interface Valley {
  from: number;
  to: number;
  ratio: number;
}

/** Low-occupancy strips in the middle 30-70% of the page, deepest first. */
export function findValleys(bins: number[]): Valley[] {
  const valleys: Valley[] = [];
  const level = (part: number[]) => median(part.filter((v) => v > 0.5));
  let run: { b: number; ratio: number }[] = [];
  const flush = () => {
    if (run.length > 0) {
      const ratio = Math.min(...run.map((r) => r.ratio));
      const deep = run.filter((r) => r.ratio <= ratio + 0.08);
      valleys.push({ from: deep[0].b, to: deep[deep.length - 1].b + 1, ratio });
    }
    run = [];
  };
  for (let b = 30; b < 70; b++) {
    const side = Math.min(level(bins.slice(0, b)), level(bins.slice(b + 1)));
    const ratio = side > 0 ? bins[b] / side : Infinity;
    if (ratio <= 0.65) run.push({ b, ratio });
    else flush();
  }
  flush();
  return valleys.sort((a, b) => a.ratio - b.ratio || b.to - b.from - (a.to - a.from));
}

/**
 * Left edge of a column: the leftmost start shared by a fair share of its lines. The most common
 * start is not enough, because in a reference list most lines are indented under their number.
 */
function columnStart(lines: Line[]): number {
  const starts = lines.map((l) => l.x0).sort((a, b) => a - b);
  const need = Math.max(2, 0.12 * lines.length);
  return starts.find((x) => starts.filter((o) => o >= x && o <= x + 1.5).length >= need) ?? starts[0];
}

/**
 * Decides whether a strip really separates two text columns. An empty strip alone is weak evidence
 * (tables and short lines leave them too), so both sides must hold several lines that fill most of
 * their column and overlap vertically, and the right side must share a left edge.
 */
function confirm(runs: Run[], center: number, body: number, ratio: number, minLines: number): Gutter | null {
  const text = runs.filter((r) => r.size >= 0.75 * body && r.size <= 1.25 * body);
  const crossing = text.filter((r) => r.x0 < center && r.x1 > center);
  const crossed = (l: Line) => crossing.some((c) => Math.abs(c.y - l.baseline) < 0.3 * body);
  const solid = (l: Line) => l.segments.length === 1 && !crossed(l);
  let left = groupLines(text.filter((r) => r.x1 <= center)).filter(solid);
  let right = groupLines(text.filter((r) => r.x0 >= center)).filter(solid);
  // A word gap of a full-width line may happen to sit on the gutter; such lines are not columns.
  const bridged = (l: Line, r: Line) => Math.abs(l.baseline - r.baseline) < 0.3 * body && r.x0 - l.x1 < 0.6 * body;
  const leftOnly = left.filter((l) => !right.some((r) => bridged(l, r)));
  right = right.filter((r) => !left.some((l) => bridged(l, r)));
  left = leftOnly;
  if (left.length < minLines || right.length < minLines) return null;

  const x1 = columnStart(right);
  const x0 = Math.min(percentile(left.map((l) => l.x1), 0.95), x1 - 1);
  if (x1 - x0 < 0.7 * body) return null;
  const leftWidth = x0 - percentile(left.map((l) => l.x0), 0.05);
  const rightWidth = percentile(right.map((l) => l.x1), 0.95) - x1;
  const fills = (ls: Line[], w: number) => median(ls.map((l) => l.x1 - l.x0)) >= 0.5 * w;
  const aligned = right.filter((l) => l.x0 >= x1 - 2 && l.x0 <= x1 + 2.5 * body).length;
  const beside = left.filter((l) => l.baseline >= right[0].baseline - 2 * body && l.baseline <= right[right.length - 1].baseline + 2 * body).length;
  if (Math.min(leftWidth, rightWidth) < 8 * body) return null;
  if (!fills(left, leftWidth) || !fills(right, rightWidth)) return null;
  // Well under half, because text may wrap around a photo or a figure for much of the column.
  if (aligned < 0.35 * right.length || beside < Math.min(2, minLines)) return null;
  return { x0, x1, center: (x0 + x1) / 2, valleyRatio: ratio };
}

/**
 * Finds the gutter from the occupancy histogram. `hint` is a gutter confirmed on other pages of the
 * same document; it lets a page with only a line or two in one column be read correctly.
 */
export function detectGutter(runs: Run[], bins: number[], pageWidth: number, body: number, hint?: Gutter | null): Gutter | null {
  const w = pageWidth / BINS;
  for (const v of findValleys(bins)) {
    const found = confirm(runs, ((v.from + v.to) / 2) * w, body, v.ratio, 4);
    if (found) return found;
  }
  if (hint) {
    const crossing = groupLines(runs.filter((r) => r.x0 < hint.x0 && r.x1 > hint.x1)).length;
    const lines = groupLines(runs).length;
    const found = crossing <= lines / 2 ? confirm(runs, hint.center, body, crossing / Math.max(1, lines), 1) : null;
    if (found) return { ...hint, valleyRatio: Math.max(found.valleyRatio, 0.25) };
  }
  return null;
}

export interface Column {
  x0: number;
  x1: number;
}

/**
 * The columns of a page that has three or more, or null. Works from the empty strips alone, so the
 * columns do not need to share baselines.
 */
export function findManyColumns(runs: Run[], bins: number[], pageWidth: number, body: number): Column[] | null {
  const w = pageWidth / BINS;
  const level = median(bins.filter((v) => v > 0.5));
  const text = runs.filter((r) => r.size >= 0.75 * body && r.size <= 1.25 * body);
  const columns: Line[][] = [];
  let from = -1;
  for (let b = 0; b <= BINS; b++) {
    const filled = b < BINS && bins[b] > 0.25 * level;
    if (filled && from < 0) from = b;
    if (filled || from < 0) continue;
    const [x0, x1] = [(from - 1) * w, (b + 1) * w];
    from = -1;
    const lines = groupLines(text.filter((r) => r.x0 >= x0 && r.x1 <= x1));
    const width = x1 - x0 - 2 * w;
    if (width >= 8 * body && lines.length >= 6 && median(lines.map((l) => l.x1 - l.x0)) >= 0.5 * width) columns.push(lines);
  }
  if (columns.length < 3) return null;
  const top = Math.max(...columns.map((c) => c[0].baseline));
  const bottom = Math.min(...columns.map((c) => c[c.length - 1].baseline));
  if (bottom - top <= 4 * body) return null;
  return columns.map((c) => ({ x0: percentile(c.map((l) => l.x0), 0.1), x1: percentile(c.map((l) => l.x1), 0.9) }));
}
