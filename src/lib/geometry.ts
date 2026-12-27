import type { Rect, TextItem } from './types';
import { RTL, normalizeText } from './text';

/** A run prepared for layout: whitespace-only runs are gone and trailing spaces no longer add width. */
export interface Run {
  /** Index in the original item array, i.e. file order. */
  index: number;
  text: string;
  x0: number;
  x1: number;
  y: number;
  size: number;
  bold: boolean;
  spaceBefore: boolean;
  /** Drop caps attach to the next run without a space. */
  glueNext?: boolean;
  /** Measured from the right edge of a right-to-left page. */
  mirrored?: boolean;
}

export interface Segment {
  x0: number;
  x1: number;
  text: string;
}

export interface Line extends Rect {
  runs: Run[];
  baseline: number;
  size: number;
  bold: boolean;
  text: string;
  /** Pieces separated by gaps too wide to be word spaces: table cells, or neighbouring columns. */
  segments: Segment[];
}

const WORD_GAP = 0.15;
const CELL_GAP = 1.5;
/** On a right-to-left line an opening bracket is drawn, and stored, as the closing one. */
const MIRRORED: Record<string, string> = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<' };

export const median = (values: number[]): number => percentile(values, 0.5);

export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * p)))];
}

/** Font size of the typical character, so that one long title does not outweigh the body. */
export function bodySize(runs: Run[]): number {
  const weights = new Map<number, number>();
  let total = 0;
  for (const r of runs) {
    const k = Math.round(r.size * 10) / 10;
    weights.set(k, (weights.get(k) ?? 0) + r.text.length);
    total += r.text.length;
  }
  let seen = 0;
  for (const [size, n] of [...weights].sort((a, b) => a[0] - b[0])) {
    seen += n;
    if (seen >= total / 2) return size;
  }
  return 10;
}

export function toRuns(items: TextItem[]): Run[] {
  const runs: Run[] = [];
  let space: TextItem | null = null;
  items.forEach((it, index) => {
    const text = normalizeText(it.str);
    if (!text.trim()) {
      if (text.length > 0) space = it;
      return;
    }
    if (it.rotated || it.height <= 0) return;
    const lead = text.length - text.trimStart().length;
    const trail = text.length - text.trimEnd().length;
    // Padding is measured with a nominal quarter-em space; exact metrics are not exposed by PDF.js.
    const pad = Math.min(0.25 * it.height, it.width / (text.length + 1));
    runs.push({
      index,
      text: text.trim().replace(/ {2,}/g, ' '),
      x0: it.x + lead * pad,
      x1: it.x + it.width - trail * pad,
      y: it.y,
      size: it.height,
      bold: it.bold ?? false,
      spaceBefore: lead > 0 || (space !== null && Math.abs(space.y - it.y) < 0.3 * it.height),
    });
    space = null;
  });
  return runs;
}

/** Moves a large initial onto the first line it belongs to, so "T" + "HIS paper" reads "THIS paper". */
export function attachDropCaps(runs: Run[], body: number): Run[] {
  return runs.map((cap) => {
    if (!/^\p{Lu}$/u.test(cap.text) || cap.size < 1.8 * body) return cap;
    const beside = runs
      .filter((r) => r !== cap && r.size < 1.3 * body && r.x0 >= cap.x1 - 1 && r.x0 - cap.x1 < 1.5 * body && r.y <= cap.y + 2 && r.y > cap.y - cap.size)
      .sort((a, b) => a.y - b.y)[0];
    return beside ? { ...cap, y: beside.y, size: beside.size, glueNext: true } : cap;
  });
}

export function makeLine(runsIn: Run[]): Line {
  const runs = [...runsIn].sort((a, b) => a.x0 - b.x0);
  const size = bodySize(runs);
  const main = runs.filter((r) => r.size >= 0.8 * size);
  const segments: Segment[] = [];
  let text = '';
  if (runs[0].mirrored) return mirroredLine(runs, size, main);
  runs.forEach((r, i) => {
    const prev = runs[i - 1];
    const gap = prev ? r.x0 - prev.x1 : 0;
    if (!prev || gap > CELL_GAP * size) {
      segments.push({ x0: r.x0, x1: r.x1, text: r.text });
      text += (prev ? ' ' : '') + r.text;
      return;
    }
    const spaced = !prev.glueNext && (r.spaceBefore || gap > WORD_GAP * size);
    const seg = segments[segments.length - 1];
    seg.text += (spaced ? ' ' : '') + r.text;
    seg.x1 = Math.max(seg.x1, r.x1);
    text += (spaced ? ' ' : '') + r.text;
  });
  return finish(runs, size, main, segments, text);
}

/**
 * A line of a right-to-left page. Runs already ascend in reading direction, except that a phrase in
 * Latin letters or digits inside it still reads left to right.
 */
function mirroredLine(runs: Run[], size: number, main: Run[]): Line {
  const segments: Segment[] = [];
  let group: Run[] = [];
  const close = () => {
    const order: Run[] = [];
    let latin: Run[] = [];
    for (const r of [...group, null]) {
      if (r && r.text.search(RTL) < 0 && /[\p{L}\p{N}]/u.test(r.text)) latin.unshift(r);
      else {
        order.push(...latin, ...(r ? [r] : []));
        latin = [];
      }
    }
    const text = order.reduce((t, r, i) => {
      const prev = order[i - 1];
      const own = /[\p{L}\p{N}]/u.test(r.text) ? r.text : r.text.replace(/[()[\]{}<>]/g, (c) => MIRRORED[c]);
      if (!prev) return own;
      const gap = Math.max(r.x0 - prev.x1, prev.x0 - r.x1);
      return `${t}${gap > WORD_GAP * size ? ' ' : ''}${own}`;
    }, '');
    segments.push({ x0: group[0].x0, x1: Math.max(...group.map((r) => r.x1)), text });
  };
  runs.forEach((r, i) => {
    if (i > 0 && r.x0 - runs[i - 1].x1 > CELL_GAP * size) {
      close();
      group = [];
    }
    group.push(r);
  });
  close();
  return finish(runs, size, main, segments, segments.map((s) => s.text).join(' '));
}

function finish(runs: Run[], size: number, main: Run[], segments: Segment[], text: string): Line {
  const baseline = median(main.map((r) => r.y));
  const letters = runs.reduce((n, r) => n + r.text.length, 0);
  const boldLetters = runs.reduce((n, r) => n + (r.bold ? r.text.length : 0), 0);
  return {
    runs,
    baseline,
    size,
    bold: boldLetters >= 0.9 * letters,
    text,
    segments,
    x0: runs[0].x0,
    x1: Math.max(...runs.map((r) => r.x1)),
    y0: baseline - 0.8 * size,
    y1: baseline + 0.24 * size,
  };
}

/**
 * Groups runs into visual lines by baseline. Full-size runs set the baselines first; smaller runs
 * (superscripts, subscripts) then join a line they touch, or form lines of their own.
 */
export function groupLines(runs: Run[]): Line[] {
  if (runs.length === 0) return [];
  const body = bodySize(runs);
  const groups: { y: number; size: number; runs: Run[] }[] = [];
  const nearest = (r: Run, accept: (g: (typeof groups)[number], dy: number) => boolean) => {
    let best: (typeof groups)[number] | null = null;
    let bestDy = Infinity;
    for (const g of groups) {
      const dy = Math.abs(g.y - r.y);
      if (dy < bestDy && accept(g, dy)) {
        best = g;
        bestDy = dy;
      }
    }
    return best;
  };
  const sameBaseline = (r: Run) => nearest(r, (g, dy) => dy <= 0.28 * Math.min(r.size, g.size));
  const add = (r: Run) => {
    const g = sameBaseline(r);
    if (g) g.runs.push(r);
    else groups.push({ y: r.y, size: r.size, runs: [r] });
  };
  const small = runs.filter((r) => r.size < 0.82 * body);
  runs.filter((r) => r.size >= 0.82 * body).sort((a, b) => a.y - b.y).forEach(add);
  for (const r of small.sort((a, b) => a.y - b.y || a.x0 - b.x0)) {
    const host = nearest(
      r,
      (g, dy) => r.size < 0.82 * g.size && dy <= 0.6 * g.size && g.runs.some((o) => r.x0 - o.x1 < 0.35 * g.size && o.x0 - r.x1 < 0.35 * g.size),
    );
    if (host) host.runs.push(r);
    else add(r);
  }
  return groups.map((g) => makeLine(g.runs)).sort((a, b) => a.baseline - b.baseline || a.x0 - b.x0);
}

export const unionRect = (rects: Rect[]): Rect => ({
  x0: Math.min(...rects.map((r) => r.x0)),
  y0: Math.min(...rects.map((r) => r.y0)),
  x1: Math.max(...rects.map((r) => r.x1)),
  y1: Math.max(...rects.map((r) => r.y1)),
});
