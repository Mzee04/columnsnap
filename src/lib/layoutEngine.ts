/**
 * Reading-order reconstruction for two-column PDF pages.
 *
 * Geometry only: every decision below can be traced to a measured position, width or font size.
 * v2 (default) finds the gutter from an occupancy histogram and keeps full-width blocks intact.
 * Right-to-left pages are mirrored first and mirrored back at the end, so one set of rules serves both.
 * v1 cuts the page at 50% and exists so the two can be compared.
 */
import type { Block, BlockType, EngineMode, Gutter, PageInput, PageLayout, RawLine, RawSegment, Side, TextItem } from './types';
import { attachDropCaps, bodySize, groupLines, makeLine, median, percentile, toRuns, unionRect, type Line, type Run } from './geometry';
import { fileOrder, writesColumns } from './fileOrder';
import { buildHistogram, detectGutter, findManyColumns, type Column } from './gutter';
import { TABLE_CAPTION, captionedTables, findTableRuns, numeric, rotatedHeader, tableRows } from './tables';
import { RTL, buildVocabulary, joinWrapped, normalizeText } from './text';

export const MIN_GLYPHS = 15;

export interface AnalyzeOptions {
  engine?: EngineMode;
  gutterHint?: Gutter | null;
  /** Keys (see `headKey`) of headers and footers that repeat across the document. */
  repeated?: ReadonlySet<string>;
  /** Words seen intact anywhere in the document. Evidence for which line-end hyphens to keep. */
  vocabulary?: ReadonlySet<string>;
}

const CAPTION = /^(?:figure|fig\.?|table)\s*\d+(?:\.\d+)*(?!\s+[a-z])/i;
const CAPTION_LABEL = /^(?:figure|fig\.?|table)\s*\d+(?:\.\d+)*\s*[:.|\u2013\u2014]/i;
const isCaption = (s: string) => CAPTION.test(s) && !/^\S+\s*\d+(?:\.\d+)*\s+\p{Ll}/u.test(s);
const BARE_LABEL = /^(?:figure|fig\.?|table)\s*\d+$/i;
const PAGE_NUMBER = /^(?:page\s+)?[-\u2013\s]*(?:\d{1,4}|[ivxl]{1,6})[-\u2013\s]*(?:(?:of|\/)\s*\d{1,4})?$/i;
const NUMBERED = /^(?:\d{1,2}(?:\.\d{1,2})*\.?|[IVX]{1,5}\.|[A-Z]\.)\s+\p{Lu}/u;
const NAMED_HEADING = /^(?:abstract|introduction|related work|background|methods?|results|discussion|conclusions?|acknowledg(?:e)?ments?|references|bibliography|appendix)$/i;
const BULLET = /^[\u2022\u25AA\u25CF\u25E6\u2023\u00B7]\s/;
const DASH_BULLET = /^[-\u2013\u2014*]\s/;
const LETTERED = /^\(?[a-z\d]{1,2}\)\s/;
const ITEM_NUMBER = /^\(?(\d{1,2})[.)]\s/;
// Not "[5] and COCO ...", a sentence that wraps just before a citation.
const REFERENCE_START = /^\[\d{1,3}\](?!\s*(?:\p{Ll}|[,.;:)]))/u;
const NOTE_START = /^(?:[*\u2020\u2021\u00A7\u00B6]|\d{1,2}\s?\p{Lu})/u;

// ---------------------------------------------------------------- equations

const MATH_SIGN = /[=\u2260\u2264\u2265\u2248\u2261\u221D\u2208\u2211\u220F\u222B\u221A\u2202\u2207\u2192\u21A6]/;
const EQUATION_NUMBER = /\(\d{1,3}(?:\.\d{1,3})?[a-z]?\)$/;
const MATH_WORDS = /^(?:arg|argmax|argmin|softmax|sigmoid|relu|tanh|sinh|cosh|exp|min|max|logs?|sin|cos|tan|with|where|subject|otherwise|then|diag|rank|trace)$/i;
const longWords = (s: string) => (s.match(/\p{L}{4,}/gu) ?? []).filter((w) => !MATH_WORDS.test(w)).length;

/** A formula on a line of its own: a mathematical sign, hardly any words, and set in from the margin or numbered. */
function isEquation(l: Line, left: number): boolean {
  return MATH_SIGN.test(l.text) && longWords(l.text) <= 1 && !/[a-z]{4,}[.,;]?$/.test(l.text) && (l.x0 > left + 0.8 * l.size || EQUATION_NUMBER.test(l.text)) && l.text.length >= 3;
}

// ---------------------------------------------------------------- page regions

interface Regions {
  spanning: Line[];
  spanningTables: Set<Line>;
  left: Line[];
  right: Line[];
}

/** Separates full-width lines and tables from column text. */
function splitRegions(runs: Run[], gutter: Gutter, body: number): Regions {
  const { x0: lo, x1: hi, center } = gutter;
  const width = hi - lo;
  const sideOf = (r: Run): Side => {
    if (r.x0 < lo && r.x1 <= center + width * 0.3) return 'left';
    if (r.x1 > hi && r.x0 >= center - width * 0.3) return 'right';
    return 'span';
  };
  const leftEdge = percentile(runs.filter((r) => sideOf(r) === 'left').map((r) => r.x0), 0.05);
  const rightEdge = percentile(runs.filter((r) => sideOf(r) === 'right').map((r) => r.x1), 0.95);

  const rows = groupLines(runs);
  const prose = (row: Line) =>
    row.segments.some((s) => {
      const w = s.x1 - s.x0;
      if (s.x1 <= center) return w >= 0.6 * (lo - leftEdge);
      if (s.x0 >= center) return w >= 0.6 * (rightEdge - hi);
      return w >= 0.6 * (rightEdge - leftEdge);
    });
  const bothSides = (row: Line) => row.x0 < lo && row.x1 > hi;
  const kind = new Map<Line, 'span' | 'table' | 'columns'>();
  for (const [from, to] of findTableRuns(rows, (l) => bothSides(l) && !prose(l))) {
    const run = rows.slice(from, to + 1);
    const cells = (pick: (x: number) => boolean) => Math.max(...run.map((l) => l.segments.filter((s) => pick((s.x0 + s.x1) / 2)).length));
    // Two tables side by side, each with a caption in its own column.
    const captioned = (inside: (s: { x0: number; x1: number }) => boolean) =>
      rows.some((l) => l.baseline > run[0].baseline - 8 * body && l.baseline < run[run.length - 1].baseline + 8 * body && l.segments.some((s) => TABLE_CAPTION.test(s.text) && inside(s)));
    if (captioned((s) => s.x1 <= hi) && captioned((s) => s.x0 >= lo)) continue;
    if (run.length < 3 && (cells((x) => x < center) < 2 || cells((x) => x >= center) < 2)) continue;
    run.forEach((l) => kind.set(l, 'table'));
  }

  /** One piece of text per column, at least one of them filling it: ordinary text, not cells. */
  const columnText = (row: Line) => {
    const left = row.segments.filter((s) => s.x1 <= center);
    const right = row.segments.filter((s) => s.x0 >= center);
    if (left.length > 1 || right.length > 1 || left.length + right.length < row.segments.length || numeric(row)) return false;
    return left.some((s) => s.x1 - s.x0 >= 0.85 * (lo - leftEdge)) || right.some((s) => s.x1 - s.x0 >= 0.85 * (rightEdge - hi));
  };
  const wideCaption = (l: Line) => l.x0 < center && l.x1 > center && l.runs.some((r) => sideOf(r) === 'span');
  for (const [from, to] of captionedTables(rows, rightEdge - leftEdge, wideCaption, columnText)) {
    const zone = rows.slice(from, to + 1);
    if (zone.filter(bothSides).length >= Math.max(3, 0.3 * zone.length)) zone.forEach((l) => kind.set(l, 'table'));
  }

  for (const row of rows) {
    if (kind.has(row)) continue;
    const sides = row.runs.map(sideOf);
    let spans = sides.includes('span');
    if (spans && sides.includes('left')) {
      // A superscript or full stop hanging into the gutter belongs to the line it touches, provided
      // clear space follows it. In full-width text the next word would follow at once.
      const strays = row.runs.filter((_, i) => sides[i] === 'span');
      const leftEnd = Math.max(...row.runs.filter((_, i) => sides[i] === 'left').map((r) => r.x1));
      const strayEnd = Math.max(...strays.map((r) => r.x1));
      const rightStart = Math.min(Infinity, ...row.runs.filter((_, i) => sides[i] === 'right').map((r) => r.x0));
      const touches = strays.every((r) => r.x0 >= lo - 1 && r.x1 <= center && r.x0 - leftEnd < 0.3 * body);
      if (touches && rightStart - strayEnd >= 0.5 * width) spans = false;
    }
    if (!spans && sides.includes('left') && sides.includes('right')) {
      const l = Math.max(...row.runs.filter((r) => sideOf(r) === 'left').map((r) => r.x1));
      const r = Math.min(...row.runs.filter((q) => sideOf(q) === 'right').map((q) => q.x0));
      spans = r - l < 0.6 * width;
    }
    kind.set(row, spans ? 'span' : 'columns');
  }

  // A few short rows held between full-width lines, such as author names under a title.
  for (let i = 1; i < rows.length; i++) {
    if (kind.get(rows[i - 1]) !== 'span' || kind.get(rows[i]) !== 'columns') continue;
    let j = i;
    while (j < rows.length && kind.get(rows[j]) === 'columns' && bothSides(rows[j]) && !prose(rows[j])) j++;
    if (j - i <= 3 && j < rows.length && kind.get(rows[j]) === 'span') rows.slice(i, j).forEach((r) => kind.set(r, 'span'));
  }

  const leftOnly = (row: Line) => row.x1 <= hi;
  rows.forEach((row, i) => {
    if (kind.get(row) !== 'columns' || !leftOnly(row)) return;
    const prev = rows[i - 1];
    const next = rows[i + 1];
    // Last, short line of a full-width paragraph.
    if (prev && kind.get(prev) === 'span' && Math.abs(prev.size - row.size) < 0.5) {
      const before = rows[i - 2];
      const pitch = before && kind.get(before) === 'span' ? prev.baseline - before.baseline : 1.3 * row.size;
      const flush = Math.abs(prev.x0 - row.x0) < 2 || (before !== undefined && Math.abs(before.x0 - row.x0) < 2);
      if (flush && row.baseline - prev.baseline < 1.15 * pitch && prev.x1 > hi + 0.5 * (rightEdge - hi)) kind.set(row, 'span');
    }
    // Caption sitting directly above or below a full-width table.
    const nearTable = (o: Line | undefined) => o !== undefined && kind.get(o) === 'table' && Math.abs(o.baseline - row.baseline) < 3 * body;
    if (isCaption(row.text) && (nearTable(prev) || nearTable(next))) kind.set(row, 'span');
  });

  const spanning = rows.filter((r) => kind.get(r) !== 'columns');
  const columnRuns = rows.filter((r) => kind.get(r) === 'columns').flatMap((r) => r.runs);
  return {
    spanning,
    spanningTables: new Set(rows.filter((r) => kind.get(r) === 'table')),
    // Columns are regrouped separately because their baselines rarely share a grid.
    left: groupLines(columnRuns.filter((r) => (r.x0 + r.x1) / 2 < center)),
    right: groupLines(columnRuns.filter((r) => (r.x0 + r.x1) / 2 >= center)),
  };
}

/** Identifies a header or footer by its place and wording, with the page number masked. */
export function headKey(l: Line, pageHeight: number): string | null {
  const zone = l.baseline < 0.1 * pageHeight ? 'top' : l.baseline > 0.92 * pageHeight ? 'foot' : null;
  const text = l.text.replace(/\d+/g, '#');
  return zone && text.replace(/[^\p{L}]/gu, '').length >= 3 ? `${zone}:${text}` : null;
}

export const headKeys = (page: PageInput): string[] => groupLines(readingRuns(page).runs).flatMap((l) => headKey(l, page.height) ?? []);

/** A header that does not repeat: one small or all-capitals line, alone above the text of a later page. */
function isLoneHeader(rows: Line[], page: PageInput, body: number): boolean {
  const [first, second] = rows;
  if (page.pageNumber === 1 || !second || first.baseline > 0.08 * page.height || second.baseline - first.baseline < 1.8 * body) return false;
  if (NUMBERED.test(first.text) || isCaption(first.text) || /[.,;:]$/.test(first.text) || first.segments.length > 3) return false;
  const letters = first.text.replace(/[^\p{L}]/gu, '');
  return letters.length >= 3 && (first.size < 0.92 * body || (!first.bold && letters === letters.toUpperCase() && letters !== letters.toLowerCase()));
}

/** Pulls small type at the foot of the page out of the column flow. */
function takeFootnotes(lines: Line[], pageHeight: number, body: number): { flow: Line[]; notes: Line[] } {
  let k = lines.length;
  while (k > 0) {
    const l = lines[k - 1];
    // Small print that fills the lower page, or numbered references, is text in its own right.
    if (l.size < 0.92 * body && (l.baseline < 0.6 * pageHeight || REFERENCE_START.test(l.text))) return { flow: lines, notes: [] };
    if (l.size >= 0.92 * body || l.segments.length >= 3) break;
    if (k < lines.length && lines[k].baseline - l.baseline > 2.2 * l.size) break;
    k--;
  }
  const notes = lines.slice(k);
  if (notes.length === 0 || notes[notes.length - 1].baseline < 0.85 * pageHeight || notes.some((l) => isCaption(l.text))) {
    return { flow: lines, notes: [] };
  }
  return { flow: lines.slice(0, k), notes };
}

// ---------------------------------------------------------------- blocks

interface Context {
  page: PageInput;
  body: number;
  /** Size a heading has to exceed. Larger than `body` where a big table outweighs the prose. */
  proseSize: number;
  gutter: Gutter | null;
  vocabulary: ReadonlySet<string>;
  titleSize: number;
  flag: boolean;
  /** Rotated runs used as table headers, so they are not also listed as margin text. */
  used: Set<TextItem>;
}

interface Draft {
  kind: 'text' | 'heading' | 'table' | 'caption' | 'note' | 'page-number' | 'equation';
  lines: Line[];
  indented: boolean;
  list?: Block['list'];
}

/** Lines that number a list. A lone "3." could be a section title or the end of "in Section 3." */
function numberedItems(lines: Line[], colWidth: number, body: number): Set<Line> {
  const found = new Set<Line>();
  const number = (l: Line) => (l.bold || Math.abs(l.size - body) > 0.12 * body ? NaN : Number(l.text.match(ITEM_NUMBER)?.[1]));
  lines.forEach((a, i) => {
    for (let j = i + 1; j < lines.length && j <= i + 6; j++) {
      const b = lines[j];
      if (number(b) !== number(a) + 1 || Math.abs(a.x0 - b.x0) > 2) continue;
      // Lines in between must belong to the item: indented under it, or wrapped from a full line.
      const between = lines.slice(i + 1, j);
      if (between.every((l) => l.x0 > a.x0 + 0.5 * a.size) || a.x1 - a.x0 >= 0.7 * colWidth) found.add(a).add(b);
      break;
    }
  });
  return found;
}

function looksLikeHeading(l: Line, prev: Line | undefined, colWidth: number, pitch: number, body: number): boolean {
  const letters = l.text.replace(/[^\p{L}]/gu, '').length;
  if (letters < 3 || /\d\.\d+%?$/.test(l.text) || l.text.length > 160 || isCaption(l.text)) return false;
  if (l.size >= 1.12 * body) return true;
  if (l.size < 0.88 * body || l.segments.length > 2) return false;
  const short = l.x1 - l.x0 < 0.85 * colWidth;
  if (NAMED_HEADING.test(l.text.replace(/^[\dIVX.]+\s+/, '').replace(/[.:]$/, '')) && short) return true;
  if (l.bold && !/[,;]$/.test(l.text) && l.text.length < 120) return true;
  const spaced = !prev || l.baseline - prev.baseline > 1.25 * pitch;
  return NUMBERED.test(l.text) && short && spaced && !/[.,;:]$/.test(l.text) && l.text.length < 90;
}

/** Splits one column of lines into paragraphs, headings, captions and tables. */
function segment(lines: Line[], ctx: Context, forcedTables: ReadonlySet<Line> = new Set()): Draft[] {
  if (lines.length === 0) return [];
  const { body, page } = ctx;
  const drafts: Draft[] = [];
  const inTable = new Map<Line, number>();
  lines.forEach((l) => forcedTables.has(l) && inTable.set(l, -1));
  if (ctx.flag) {
    captionedTables(lines, Math.max(...lines.map((l) => l.x1)) - Math.min(...lines.map((l) => l.x0))).forEach(([from, to], n) => lines.slice(from, to + 1).forEach((l) => !inTable.has(l) && inTable.set(l, 1000 + n)));
    findTableRuns(lines).filter(([from, to]) => !lines.slice(from, to + 1).some((l) => inTable.has(l) && !forcedTables.has(l))).forEach(([from, to], n) => lines.slice(from, to + 1).forEach((l) => inTable.set(l, forcedTables.has(l) ? -1 : n)));
  }
  const text = lines.filter((l) => !inTable.has(l) && Math.abs(l.size - body) < 0.12 * body);
  const ref = text.length > 0 ? text : lines;
  const left = percentile(ref.map((l) => l.x0), 0.1);
  const right = percentile(ref.map((l) => l.x1), 0.9);
  const steps = ref.slice(1).map((l, i) => l.baseline - ref[i].baseline).filter((d) => d > 0.8 * body && d < 2.2 * body);
  const pitch = steps.length > 0 ? percentile(steps, 0.4) : 1.25 * body;
  // The 90th percentile underestimates the column when many lines are short, as in a list.
  const colRight = Math.max(right, ...lines.map((q) => q.x1));

  const items = numberedItems(lines, right - left, ctx.proseSize);
  const listKind = (l: Line): Block['list'] => (BULLET.test(l.text) || DASH_BULLET.test(l.text) ? 'bullet' : items.has(l) ? 'number' : undefined);
  const follows = (a: Line, b: Line) => Math.abs(a.size - b.size) < 0.3 && b.baseline - a.baseline < 1.4 * a.size;
  const runsOn = (i: number) => {
    let from = i;
    let to = i;
    while (from > 0 && follows(lines[from - 1], lines[from])) from--;
    while (to + 1 < lines.length && follows(lines[to], lines[to + 1])) to++;
    return to - from >= 4;
  };

  lines.forEach((l, i) => {
    const prev = lines[i - 1];
    const next = lines[i + 1];
    const cur = drafts[drafts.length - 1];
    const indented = l.x0 > left + 0.7 * l.size && l.x0 < left + 5 * l.size;
    const start = (kind: Draft['kind']) => drafts.push({ kind, lines: [l], indented, list: kind === 'text' ? listKind(l) : undefined });

    if (inTable.has(l)) {
      if (cur?.kind === 'table' && inTable.get(prev) === inTable.get(l) && l.baseline - prev.baseline < 3.5 * l.size) cur.lines.push(l);
      else start('table');
      return;
    }
    const edge = l.baseline > 0.92 * page.height || l.baseline < 0.07 * page.height;
    if (ctx.flag && edge && PAGE_NUMBER.test(l.text)) return void start('page-number');

    const gap = prev ? l.baseline - prev.baseline : Infinity;
    const sameSize = prev !== undefined && Math.abs(l.size - prev.size) <= 0.08 * prev.size;
    const near = sameSize && gap <= 1.35 * Math.max(pitch * (l.size / body), 1.15 * l.size);

    if (ctx.flag && !items.has(l)) {
      // Limits, numerators and denominators sit on lines of their own around the main one.
      const part = (q: Line | undefined) => q !== undefined && !inTable.has(q) && longWords(q.text) === 0 && q.x0 > left + 0.8 * q.size && !PAGE_NUMBER.test(q.text);
      const tight = (a: Line, b: Line) => Math.abs(a.baseline - b.baseline) < 1.9 * body;
      if (isEquation(l, left) || (part(l) && ((next && tight(l, next) && isEquation(next, left)) || (cur?.kind === 'equation' && tight(l, prev))))) {
        if (cur?.kind === 'equation' && tight(l, prev)) cur.lines.push(l);
        else start('equation');
        return;
      }
    }

    // Body text beside a page of small print is larger than average, but it runs on for lines.
    if (!items.has(l) && (l.bold || !runsOn(i)) && looksLikeHeading(l, prev, right - left, pitch, ctx.proseSize)) {
      const wraps = cur?.kind === 'heading' && near && l.bold === prev.bold && !NUMBERED.test(l.text) && !NAMED_HEADING.test(l.text);
      if (wraps) cur.lines.push(l);
      else start('heading');
      return;
    }
    // "... see Table 2 and / Fig. 4. First, ..." is a sentence that happens to wrap at the label.
    const midSentence = near && !/^\S+\s*[\d.]*\d\s*[:|\u2013\u2014]/.test(l.text) && cur?.kind === 'text' && !/[.!?:]$/.test(prev.text) && prev.x1 > right - 0.15 * (right - left);
    if (isCaption(l.text) && !midSentence && (!near || cur?.kind === 'table' || CAPTION_LABEL.test(l.text) || BARE_LABEL.test(l.text))) return void start('caption');
    if (!cur || cur.kind === 'heading' || cur.kind === 'table' || cur.kind === 'equation' || cur.kind === 'page-number' || !near) return void start('text');
    if (cur.kind === 'caption') return void cur.lines.push(l);

    const centred = Math.abs((l.x0 + l.x1) / 2 - (prev.x0 + prev.x1) / 2) < 0.6 * l.size && l.x0 > left + l.size && prev.x0 > left + l.size;
    const hanging = next !== undefined && next.x0 > l.x0 + 0.5 * l.size;
    const prevIndented = prev.x0 > left + 0.7 * prev.size;
    const firstLineIndent = indented && !centred && !prevIndented && !(cur.list || REFERENCE_START.test(cur.lines[0].text) || LETTERED.test(cur.lines[0].text));
    // A dash can also be punctuation that happened to wrap.
    const dash = DASH_BULLET.test(l.text) && (cur.list === 'bullet' || hanging || /[.:;]$/.test(prev.text));
    const listItem = BULLET.test(l.text) || dash || items.has(l) || LETTERED.test(l.text) || (REFERENCE_START.test(l.text) && (hanging || /[.\d)]$/.test(prev.text)));
    const shortEnd = prev.x1 < right - 0.2 * (right - left) && /[.!?:]["\u201D)]?$/.test(prev.text) && !centred;
    // A list item may omit terminal punctuation. It still ends when the next line is neither a hanging
    // wrap nor the continuation of a line that already reached the column edge.
    const itemWrap = Boolean(cur.list) && (l.x0 > cur.lines[0].x0 + 0.5 * l.size || prev.x1 > colRight - 2 * prev.size);
    const listEnd = Boolean(cur.list) && !itemWrap;
    if (firstLineIndent || listItem || listEnd || shortEnd || gap > 1.3 * pitch * Math.max(1, l.size / body)) start('text');
    else cur.lines.push(l);
  });
  return drafts;
}

function headingLevel(text: string, size: number, ctx: Context): number {
  if (ctx.page.pageNumber === 1 && size >= 0.97 * ctx.titleSize && ctx.titleSize >= 1.3 * ctx.body) return 1;
  const m = text.match(/^(\d{1,2}(?:\.\d{1,2})*)\.?\s/);
  if (m) return Math.min(4, 1 + m[1].split('.').length);
  if (/^[IVX]{1,5}\.\s/.test(text)) return 2;
  if (/^[A-Z]\.\s/.test(text)) return 3;
  if (NAMED_HEADING.test(text)) return 2;
  return size >= 1.12 * ctx.proseSize ? 2 : 3;
}

function toBlock(d: Draft, side: Side, first: boolean, ctx: Context): Block {
  const { gutter, body } = ctx;
  const dehyphenated: string[] = [];
  let text = '';
  for (const l of d.lines) {
    const joined = joinWrapped(text, l.text, ctx.vocabulary);
    text = joined.text;
    if (joined.repaired) dehyphenated.push(joined.repaired);
  }
  const size = median(d.lines.map((l) => l.size));
  const block: Block = {
    id: '',
    page: ctx.page.pageNumber,
    type: gutter || !ctx.flag ? (side === 'left' ? 'column-left' : side === 'right' ? 'column-right' : 'spanning') : 'body',
    side,
    bbox: unionRect(d.lines),
    text,
    lines: d.lines.map((l) => l.text),
    // Column text is only as certain as the gutter that separates it.
    confidence: gutter ? Math.max(0.6, 0.98 - 0.5 * gutter.valleyRatio) : 0.95,
    includedByDefault: true,
    dehyphenated,
    mayContinue: first && !d.indented && !d.list,
    list: d.list,
  };
  const set = (type: BlockType, confidence: number, reason?: string) => Object.assign(block, { type, confidence, reason });

  // Author and affiliation lines are often set larger than the body without being headings.
  const byline = gutter !== null && side === 'span' && ctx.page.pageNumber === 1 && !NUMBERED.test(text) && !NAMED_HEADING.test(text) && size < 0.97 * ctx.titleSize;
  if (d.kind === 'heading' && !byline) {
    block.headingLevel = headingLevel(text, size, ctx);
    block.type = 'heading';
  }
  if (!ctx.flag) return block;

  if (d.kind === 'note') {
    const ratio = Math.round((size / body) * 100);
    set('footnote', 0.6, `Footnote: type is ${ratio}% of the body size and sits at the foot of the page. Moved after the column text.`);
  } else if (d.kind === 'page-number') {
    set('footnote', 0.5, 'Page number: a lone number at the page edge. Left out unless you include it.');
    block.includedByDefault = false;
  } else if (d.kind === 'table') {
    const header = d.lines[0].runs[0].mirrored ? [] : rotatedHeader(d.lines, ctx.page.items);
    header.forEach((it) => ctx.used.add(it));
    block.rows = tableRows(d.lines, header);
    set('table-suspect', 0.45, `Possible table: ${d.lines.length} lines read as ${block.rows.length} rows and ${block.rows[0].length} columns. Check the cells before relying on them.`);
  } else if (d.kind === 'equation') {
    set('equation', 0.45, 'Equation: symbols come out as plain characters, without fractions, superscripts or layout. Check it against the page.');
  } else if (d.kind === 'caption') {
    set('figure-caption', 0.7, `Caption: starts with "${text.match(/^\S+\s*[\d.]*\d/)?.[0] ?? text.slice(0, 10)}". It may interrupt the paragraph around it.`);
  } else if (gutter && side === 'span') {
    set('spanning', 0.75, 'Full-width block: crosses the gutter on a two-column page, so it is read before the columns below it.');
  } else if (d.kind === 'text' && size < 0.85 * body && text.length < 60) {
    block.confidence = 0.5;
    block.reason = `Detached small text: ${Math.round((size / body) * 100)}% of the body size. Often a label inside a figure.`;
  }
  if (!block.reason) {
    const words = text.split(' ');
    const numbers = words.filter((w) => /^[-\u2212(]?\d[\d.,]*[%)]?$/.test(w)).length;
    if (numbers >= 6 && numbers >= 0.4 * words.length) {
      block.confidence = 0.45;
      block.reason = `Mostly numbers: ${numbers} of ${words.length} words. Probably part of a table whose cells could not be aligned.`;
    }
  }
  return block;
}

/** Labels, axis ticks and box text, as opposed to a sentence that ends just above a figure. */
function looksLikeFigureText(b: Block, size: number, body: number): boolean {
  if (b.type === 'figure-caption' || b.type === 'footnote') return false;
  if (b.type === 'equation') return b.text.length < 40;
  if (b.type === 'table-suspect') return true;
  if (NUMBERED.test(b.text) || NAMED_HEADING.test(b.text)) return false;
  if (/[.!?:]$/.test(b.text) && b.text.length > 25) return false;
  const words = b.text.split(' ').length / b.lines.length;
  if (b.text.length < 80 && /^[\d\s.%-]+$/.test(b.text)) return true;
  return (size < 0.92 * body && words <= (b.lines.length <= 4 ? 10 : 6)) || (b.text.length < 25 && words <= 3) || (b.type === 'heading' && b.text.length < 40);
}

/** Folds the text drawn inside a figure into one block above its caption, left out by default. */
function foldFigureText(blocks: Block[], sizes: Map<Block, number>, body: number): Block[] {
  let out = blocks;
  for (const caption of blocks) {
    if (caption.type !== 'figure-caption' || !/^fig/i.test(caption.text)) continue;
    const inside: Block[] = [];
    // Never reach past the previous caption: what lies above it belongs to something else.
    const before = out.filter((b) => b.type === 'figure-caption' && b.bbox.y1 < caption.bbox.y0 && (b.side === 'span' || caption.side === 'span' || b.side === caption.side));
    const previous = before.reduce<Block | null>((a, b) => (a && a.bbox.y1 > b.bbox.y1 ? a : b), null);
    for (const side of caption.side === 'span' ? (['span', 'left', 'right'] as const) : [caption.side]) {
      const above = out.filter((b) => b.side === side && b.bbox.y1 <= caption.bbox.y0 + 2 && b.type !== 'footnote' && (!previous || b === previous || b.bbox.y0 > previous.bbox.y1 - 2));
      const found: Block[] = [];
      let k = above.length - 1;
      while (k >= 0 && looksLikeFigureText(above[k], sizes.get(above[k]) ?? body, body)) found.unshift(above[k--]);
      // A table under its own caption is not part of the figure that follows it.
      const ownTable = k >= 0 && /^table/i.test(above[k].text) ? found.map((b) => b.type).lastIndexOf('table-suspect') : -1;
      inside.push(...found.slice(ownTable + 1));
    }
    if (inside.length === 0) continue;
    const drop = new Set(inside);
    const folded: Block = {
      ...inside[0],
      type: 'figure-text',
      side: caption.side,
      bbox: unionRect(inside.map((b) => b.bbox)),
      text: inside.map((b) => b.text).join(' '),
      lines: inside.flatMap((b) => b.lines),
      rows: undefined,
      headingLevel: undefined,
      confidence: 0.4,
      reason: `Text inside a figure: ${inside.length} short piece${inside.length === 1 ? '' : 's'} above "${caption.text.match(/^\S+\s*[\d.]*\d/)?.[0]}". Left out unless you include it.`,
      includedByDefault: false,
      dehyphenated: [],
      mayContinue: false,
    };
    out = out.flatMap((b) => (b === caption ? [folded, b] : drop.has(b) ? [] : [b]));
  }
  return out;
}

// ---------------------------------------------------------------- raw order

type SideLookup = (itemIndex: number) => Side;

/** Rebuilds what a plain copy of the PDF text layer yields, and the path it takes across the page. */
function describeRaw(page: PageInput, sideOf: SideLookup) {
  const rawLines: RawLine[] = [];
  const rawSegments: RawSegment[] = [];
  let parts: { text: string; side: Side }[] = [];
  const endLine = () => {
    const sides = new Set(parts.filter((p) => p.text.trim()).map((p) => p.side));
    rawLines.push({ parts, crossesGutter: sides.has('left') && sides.has('right') });
    parts = [];
  };
  page.items.forEach((it, index) => {
    const blank = !it.str.trim();
    const last = parts[parts.length - 1];
    const side = blank ? (last?.side ?? 'span') : sideOf(index);
    if (it.str) {
      if (last && last.side === side) last.text += it.str;
      else parts.push({ text: it.str, side });
    }
    if (it.hasEOL) endLine();
    if (blank || it.rotated) return;
    const seg = rawSegments[rawSegments.length - 1];
    if (seg && seg.side === side && Math.abs(seg.baseline - it.y) < 0.6 * it.height && it.x >= seg.x0) {
      seg.x1 = Math.max(seg.x1, it.x + it.width);
    } else {
      rawSegments.push({ side, baseline: it.y, x0: it.x, x1: it.x + it.width, y0: it.y - 0.8 * it.height, y1: it.y + 0.24 * it.height });
    }
  });
  if (parts.length > 0) endLine();
  return { rawLines, rawSegments, rawText: rawLines.map((l) => l.parts.map((p) => p.text).join('')).join('\n') };
}

/** Moves straight from one column to the other. Passing through a full-width block is not a jump. */
export function countJumps<T>(sides: T[], none: T = 'span' as T): number {
  let jumps = 0;
  for (let i = 1; i < sides.length; i++) {
    if (sides[i] !== none && sides[i - 1] !== none && sides[i] !== sides[i - 1]) jumps++;
  }
  return jumps;
}

// ---------------------------------------------------------------- entry points

function sliceAt(run: Run, x: number): Run[] {
  if (run.x0 >= x || run.x1 <= x) return [run];
  const k = Math.round(((x - run.x0) / (run.x1 - run.x0)) * run.text.length);
  const a = run.text.slice(0, k);
  const b = run.text.slice(k);
  return [
    { ...run, text: a.trim(), x1: x - 0.01 },
    { ...run, text: b.trim(), x0: x + 0.01, spaceBefore: false },
  ].filter((r) => r.text);
}

/** True when most letters on the page are Hebrew or Arabic. */
function isRightToLeft(page: PageInput): boolean {
  let rtl = 0;
  let all = 0;
  for (const it of page.items) {
    rtl += it.str.match(RTL)?.length ?? 0;
    all += it.str.match(/\p{L}/gu)?.length ?? 0;
  }
  return rtl > 0.5 * all;
}

/** Runs in reading direction. On a right-to-left page x is measured from the right edge. */
function readingRuns(page: PageInput): { runs: Run[]; rtl: boolean } {
  const runs = toRuns(page.items);
  const rtl = isRightToLeft(page);
  return { rtl, runs: rtl ? runs.map((r) => ({ ...r, x0: page.width - r.x1, x1: page.width - r.x0, mirrored: true })) : runs };
}

const swapSide = (s: Side): Side => (s === 'left' ? 'right' : s === 'right' ? 'left' : s);
const mirrorGutter = (g: Gutter, width: number): Gutter => ({ ...g, x0: width - g.x1, x1: width - g.x0, center: width - g.center });

/** Undoes the mirroring, so boxes and sides describe the page as it is drawn. */
function mirrorBlock(b: Block, width: number): Block {
  const type = b.type === 'column-left' ? 'column-right' : b.type === 'column-right' ? 'column-left' : b.type;
  return { ...b, type, side: swapSide(b.side), bbox: { ...b.bbox, x0: width - b.bbox.x1, x1: width - b.bbox.x0 } };
}

interface Band {
  spanning: Line[];
  columns: Line[][];
}

/** Cuts a page with three or more columns into bands, at the lines that cross a gap between columns. */
function bandsOf(runs: Run[], columns: Column[], body: number): Band[] {
  const gaps = columns.slice(1).map((c, i) => ({ x0: columns[i].x1, x1: c.x0, mid: (columns[i].x1 + c.x0) / 2 }));
  const crosses = (row: Line) =>
    gaps.some((g) => {
      if (row.runs.some((r) => r.x0 < g.mid && r.x1 > g.mid)) return true;
      const before = Math.max(-Infinity, ...row.runs.filter((r) => r.x1 <= g.mid).map((r) => r.x1));
      const after = Math.min(Infinity, ...row.runs.filter((r) => r.x0 >= g.mid).map((r) => r.x0));
      return after - before < 0.6 * (g.x1 - g.x0);
    });
  // A short title may fit inside one column without starting where that column starts.
  const title = (row: Line) => row.size >= 1.25 * body && row.segments.length === 1 && !columns.some((c) => Math.abs(c.x0 - row.x0) < 0.5 * row.size);
  const rows = groupLines(runs);
  const spanning = rows.filter((l) => crosses(l) || title(l));
  const flowing = new Set(spanning);
  const rest = rows.filter((l) => !flowing.has(l)).flatMap((l) => l.runs);
  const flows = columns.map((_, i) => groupLines(rest.filter((r) => gaps.filter((g) => (r.x0 + r.x1) / 2 > g.mid).length === i)));
  const bands: Band[] = [{ spanning: [], columns: columns.map(() => []) }];
  let top = -Infinity;
  for (const line of [...spanning, null]) {
    const to = line ? line.baseline : Infinity;
    const part = flows.map((f) => f.filter((q) => q.baseline > top && q.baseline <= to));
    if (part.some((q) => q.length > 0)) {
      bands[bands.length - 1].columns = part;
      if (line) bands.push({ spanning: [], columns: columns.map(() => []) });
    }
    if (line) bands[bands.length - 1].spanning.push(line);
    top = to;
  }
  return bands;
}

export function analyzePage(page: PageInput, options: AnalyzeOptions = {}): PageLayout {
  const engine = options.engine ?? 'v2';
  const glyphCount = page.items.reduce((n, it) => n + it.str.replace(/\s/g, '').length, 0);
  const result: PageLayout = {
    pageNumber: page.pageNumber,
    width: page.width,
    height: page.height,
    engine,
    layout: 'one-column',
    glyphCount,
    gutter: null,
    histogram: [],
    blocks: [],
    rawText: '',
    rawLines: [],
    rawSegments: [],
    rawGutterJumps: 0,
    gutterJumpsFixed: 0,
    dehyphenatedCount: 0,
    slicedLines: 0,
    notes: [],
  };
  if (page.failed) return { ...result, layout: 'empty', notes: ['This page could not be read. The rest of the document is not affected.'] };
  if (glyphCount < MIN_GLYPHS) {
    // Nothing worth reordering. A page with no picture either is simply blank.
    const raw = describeRaw(page, () => 'span');
    return { ...result, ...raw, layout: glyphCount === 0 && page.hasImages === false ? 'empty' : 'scanned' };
  }

  const { runs: initial, rtl } = readingRuns(page);
  const hint = options.gutterHint && rtl ? mirrorGutter(options.gutterHint, page.width) : options.gutterHint;
  const body = bodySize(initial);
  const all = attachDropCaps(initial, body);
  const heads =
    engine === 'v2'
      ? groupLines(all).filter((l, i, ls) => options.repeated?.has(headKey(l, page.height) ?? '') || (i === 0 && isLoneHeader(ls, page, body)))
      : [];
  const headRuns = new Set(heads.flatMap((l) => l.runs));
  const runs = all.filter((r) => !headRuns.has(r));
  const histogram = buildHistogram(runs, page.width, body);
  const many = findManyColumns(runs, histogram, page.width, body);
  const gutter = many ? null : detectGutter(runs, histogram, page.width, body, hint);
  // Without a gutter, the text is one column unless the page or the file itself says otherwise.
  const stored = gutter || many ? [] : fileOrder(runs);
  const unsure = !gutter && !many && writesColumns(stored, body);
  const regions = gutter ? splitRegions(runs, gutter, body) : null;

  const sides = new Map<number, Side>();
  if (regions) {
    for (const [side, lines] of [['span', regions.spanning], ['left', regions.left], ['right', regions.right]] as const) {
      lines.forEach((l) => l.runs.forEach((r) => sides.set(r.index, rtl ? swapSide(side) : side)));
    }
  }
  const raw = describeRaw(page, (i) => sides.get(i) ?? 'span');
  const rows = groupLines(runs);
  const share = (size: number) => runs.reduce((n, r) => n + (Math.abs(r.size - size) < 0.3 ? r.text.length : 0), 0) / glyphCount;
  const proseSize = Math.max(body, ...rows.map((l) => l.size).filter((s, _, all) => s <= 1.4 * body && all.filter((o) => Math.abs(o - s) < 0.3).length >= 6 && share(s) >= 0.2));
  const ctx: Context = {
    page,
    body,
    proseSize,
    gutter,
    vocabulary: options.vocabulary ?? new Set(),
    titleSize: Math.max(0, ...rows.filter((l) => l.baseline < 0.45 * page.height && l.text.length > 5).map((l) => l.size)),
    flag: engine === 'v2',
    used: new Set(),
  };
  const learn = (lines: Line[]) => {
    ctx.vocabulary = options.vocabulary ?? buildVocabulary(lines.map((l) => l.text));
  };
  let blocks: Block[] = [];
  let manyJumps = 0;
  const sizes = new Map<Block, number>();
  const emit = (drafts: Draft[], side: Side) =>
    drafts.forEach((d, i) => {
      const block = toBlock(d, side, i === 0, ctx);
      sizes.set(block, median(d.lines.map((l) => l.size)));
      blocks.push(block);
    });
  const isFolio = (l: Line) => (l.baseline > 0.92 * page.height || l.baseline < 0.07 * page.height) && PAGE_NUMBER.test(l.text);
  const notesOf = (lines: Line[]): Draft[] => {
    const out: Draft[] = [];
    lines.forEach((l, i) => {
      if (isFolio(l)) out.push({ kind: 'page-number', lines: [l], indented: false });
      else if (i === 0 || NOTE_START.test(l.text) || out[out.length - 1].kind === 'page-number') out.push({ kind: 'note', lines: [l], indented: false });
      else out[out.length - 1].lines.push(l);
    });
    return out;
  };

  if (engine === 'v1') {
    const mid = page.width / 2;
    result.slicedLines = rows.filter((l) => l.runs.some((r) => r.x0 < mid - 1 && r.x1 > mid + 1)).length;
    const cut = runs.flatMap((r) => sliceAt(r, mid));
    const left = groupLines(cut.filter((r) => (r.x0 + r.x1) / 2 < mid));
    const right = groupLines(cut.filter((r) => (r.x0 + r.x1) / 2 >= mid));
    learn([...left, ...right]);
    emit(segment(left, ctx), 'left');
    emit(segment(right, ctx), 'right');
    blocks.forEach((b) => (b.confidence = 0.5));
  } else if (regions) {
    const { spanning, spanningTables, left, right } = regions;
    learn([...spanning, ...left, ...right]);
    // Page numbers are set aside first, so one above a column does not hide where its text resumes.
    const text = (lines: Line[]) => takeFootnotes(lines.filter((q) => !isFolio(q)), page.height, proseSize);
    const folio = [...spanning, ...left, ...right].filter(isFolio);
    const s = text(spanning);
    const l = text(left);
    const r = text(right);

    // Full-width lines cut the page into bands; each band is read left column first.
    const inBand = (lines: Line[], from: number, to: number) => lines.filter((q) => q.baseline > from && q.baseline <= to);
    let top = -Infinity;
    let group: Line[] = [];
    const flushSpan = () => {
      emit(segment(group, ctx, spanningTables), 'span');
      group = [];
    };
    for (const line of [...s.flow, null]) {
      const to = line ? line.baseline : Infinity;
      const bandLeft = inBand(l.flow, top, to);
      const bandRight = inBand(r.flow, top, to);
      if (bandLeft.length + bandRight.length > 0 || !line) {
        flushSpan();
        emit(segment(bandLeft, ctx), 'left');
        emit(segment(bandRight, ctx), 'right');
      }
      if (line) group.push(line);
      top = to;
    }
    emit(notesOf(l.notes), 'left');
    emit(notesOf(r.notes), 'right');
    emit(notesOf(s.notes), 'span');
    emit(notesOf(folio), 'span');
    blocks = foldFigureText(blocks, sizes, body);
  } else if (many) {
    learn(rows);
    const folio = rows.filter(isFolio);
    const numbers = new Set(folio.flatMap((l) => l.runs));
    const bands = bandsOf(runs.filter((q) => !numbers.has(q)), many, body);
    const notes: Line[] = [];
    bands.forEach((band, i) => {
      emit(segment(band.spanning, ctx), 'span');
      for (const lines of band.columns) {
        const cut = i === bands.length - 1 ? takeFootnotes(lines, page.height, proseSize) : { flow: lines, notes: [] };
        emit(segment(cut.flow, ctx), 'span');
        notes.push(...cut.notes);
      }
    });
    emit(notesOf(notes), 'span');
    emit(notesOf(folio), 'span');
    blocks.forEach((b) => (b.confidence = Math.min(b.confidence, 0.8)));
    blocks = foldFigureText(blocks, sizes, body);
    result.notes.push('This page has three or more columns. They were read one after another, so check the order by eye.');
    const columnAt = (r: Run) => (many.findIndex((c, i) => i === many.length - 1 || (r.x0 + r.x1) / 2 < (c.x1 + many[i + 1].x0) / 2));
    const across = new Set(bands.flatMap((b) => b.spanning.flatMap((l) => l.runs.map((r) => r.index))));
    const path = [...runs].sort((a, b) => a.index - b.index).map((r) => (across.has(r.index) || numbers.has(r) ? -1 : columnAt(r)));
    manyJumps = countJumps(path, -1) - countJumps(bands.flatMap((b) => [-1, ...b.columns.flatMap((c, i) => (c.length > 0 ? [i] : []))]), -1);
  } else if (unsure) {
    learn(rows);
    const isNumber = (l: Line) => isFolio(l);
    for (const chunk of stored) emit(segment(chunk.filter((l) => !isNumber(l)), ctx), 'span');
    emit(notesOf(stored.flat().filter(isNumber)), 'span');
    blocks.forEach((b) => (b.confidence = Math.min(b.confidence, 0.6)));
    result.notes.push(
      'The columns on this page could not be told apart. The order stored in the file was kept, so check it by eye.',
    );
  } else {
    learn(rows);
    const { flow, notes } = takeFootnotes(rows, page.height, body);
    emit(segment(flow, ctx), 'span');
    emit(notesOf(notes), 'span');
    blocks = foldFigureText(blocks, sizes, body);
    const wide = rows.filter((l) => l.segments.length >= 3).length;
    if (wide >= 8 && wide >= 0.4 * rows.length) {
      result.notes.push('This page looks like a large table, or has columns that could not be told apart. Check the order by eye.');
    }
  }

  for (const l of heads) {
    const block = toBlock({ kind: 'text', lines: [l], indented: false }, 'span', false, ctx);
    const foot = l.baseline > page.height / 2;
    blocks.push({ ...block, type: 'running-head', confidence: 0.6, includedByDefault: false, reason: `Running ${foot ? 'footer' : 'header'}: it would interrupt text that continues across pages. Left out unless you include it.` });
  }
  if (rtl) blocks = blocks.map((b) => mirrorBlock(b, page.width));
  const rotated = page.items.filter((it) => it.rotated && it.str.trim() && !ctx.used.has(it));
  if (engine === 'v2') {
    // One block per vertical line of text, so a margin stamp and an axis label stay apart.
    const stamps: (typeof rotated)[] = [];
    for (const it of rotated) {
      const last = stamps.at(-1)?.at(-1);
      // Neighbouring lines of similar size, such as rotated table headers, belong together.
      if (last && Math.abs(last.height - it.height) < 0.2 * it.height && Math.abs(last.x - it.x) < 8 * it.height && Math.abs(last.y - it.y) < last.width + 2 * it.height) stamps.at(-1)!.push(it);
      else stamps.push([it]);
    }
    for (const stamp of stamps) {
      const boxes = stamp.map((it) => ({ x0: it.x - 0.8 * it.height, x1: it.x + 0.24 * it.height, y0: Math.max(0, it.y - it.width), y1: it.y }));
      blocks.push({
        id: '', page: page.pageNumber, type: 'margin-text', side: 'span', bbox: unionRect(boxes),
        text: stamp.map((it) => normalizeText(it.str).trim()).join(' '), lines: stamp.map((it) => it.str),
        confidence: 0.3, reason: 'Rotated text: a margin stamp or axis label, not part of the column flow. Left out unless you include it.',
        includedByDefault: false, dehyphenated: [], mayContinue: false,
      });
    }
  }
  blocks.forEach((b, i) => (b.id = `${engine}-p${page.pageNumber}-${i}`));

  const unreadable = page.items.reduce((n, it) => n + (it.str.match(/[\uE000-\uF8FF\uFFFD\u0000-\u0008]/g)?.length ?? 0), 0);
  if (unreadable > 0.1 * glyphCount) {
    result.notes.push(`${Math.round((unreadable / glyphCount) * 100)}% of the characters on this page have no Unicode mapping. Reordering cannot repair them.`);
  }
  const rawGutterJumps = countJumps(raw.rawSegments.map((q) => q.side));
  const cleanJumps = countJumps(blocks.filter((b) => b.type !== 'margin-text').map((b) => b.side));
  return {
    ...result,
    ...raw,
    layout: gutter ? 'two-column' : many || unsure ? 'multi-column' : 'one-column',
    gutter: gutter && rtl ? mirrorGutter(gutter, page.width) : gutter,
    histogram: rtl ? histogram.reverse() : histogram,
    blocks,
    rawGutterJumps,
    gutterJumpsFixed: engine !== 'v2' ? 0 : gutter ? Math.max(0, rawGutterJumps - cleanJumps) : Math.max(0, manyJumps),
    dehyphenatedCount: blocks.reduce((n, b) => n + b.dehyphenated.length, 0),
  };
}

/** Gutter shared by the pages where one was confirmed, for pages too sparse to show it themselves. */
export function documentGutter(layouts: PageLayout[]): Gutter | null {
  const found = layouts.flatMap((l) => (l.gutter ? [l.gutter] : []));
  if (found.length === 0 || found.length < layouts.filter((l) => l.layout !== 'scanned').length / 3) return null;
  const mid = median(found.map((g) => g.center));
  return found.reduce((a, b) => (Math.abs(b.center - mid) < Math.abs(a.center - mid) ? b : a));
}

export { groupLines, makeLine, toRuns };
