// Measures reading order on generated PDFs whose right answer is known, and compares the engine with the
// two obvious alternatives: the order stored in the file, and cutting the page in half (v1).
// Usage: npm run benchmark [-- --pages 40] [--seed 1] [--misses] [--min 95]
//
// Every line carries a unique marker word. The score is the share of neighbouring lines that are still
// neighbours, in the right direction, in the output. The pages are synthetic: see README for real papers.
import { OPS, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDFDocument, StandardFonts, setWordSpacing } from 'pdf-lib';
import { createServer } from 'vite';

const option = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : Number(process.argv[i + 1]);
};
const PER_KIND = option('pages', 40);
const MIN = option('min', 0);
const SEED = option('seed', 1);

/** Mulberry32: the same seed always gives the same pages. */
function generator(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const W = 612;
const H = 792;
const WORDS = ('the of and to in is that for with as on by this are from at which be an or were has been its we can not these between each used when ' +
  'data page column text method result order line block model value layout reader document measure sample system structure region section process pressure ' +
  'surface sequence pattern temperature observed compared described estimated increase stable narrow regular distance position several different').split(' ');

const KINDS = {
  'Two equal columns': { split: () => 0.5 },
  'Unequal columns': { split: (r) => (r() < 0.5 ? 0.36 + r() * 0.07 : 0.57 + r() * 0.07) },
  'Full-width title and abstract': { split: (r) => 0.44 + r() * 0.12, title: true },
  'Table across both columns': { split: (r) => 0.4 + r() * 0.2, table: true },
  'Footnotes and a figure caption': { split: (r) => 0.44 + r() * 0.12, notes: true },
  'Three columns': { columns: 3 },
  'One column': { columns: 1, title: true },
};

/** Lays out one page. Returns its lines in the order a person reads them, each with a marker. */
function design(kind, r, fonts) {
  const between = (a, b) => a + r() * (b - a);
  const size = between(8.8, 10.6);
  const lead = size * between(1.14, 1.3);
  const margin = between(44, 66);
  const gutter = between(13, 28);
  const lines = [];
  const marker = () => {
    const n = lines.length;
    return `zq${String.fromCharCode(97 + Math.floor(n / 26 / 26), 97 + (Math.floor(n / 26) % 26), 97 + (n % 26))}x`;
  };
  const add = (x, y, width, { font = fonts.regular, at = size, full = true, start = '', end = '' } = {}) => {
    const mark = marker();
    let text = start ? `${start} ${mark}` : mark;
    const fits = (s) => font.widthOfTextAtSize(s + end, at) <= width;
    const limit = full ? Infinity : 3 + Math.floor(r() * 5);
    for (let i = 0; i < limit; i++) {
      const next = `${text} ${WORDS[Math.floor(r() * WORDS.length)]}`;
      if (!fits(next)) break;
      text = next;
    }
    text += end;
    const spaces = text.split(' ').length - 1;
    const slack = full && spaces ? (width - font.widthOfTextAtSize(text, at)) / spaces : 0;
    lines.push({ mark, x, y, text, font, size: at, spacing: slack });
  };
  /** Paragraphs and headings filling a column from top to bottom. */
  const column = (x, width, top, bottom) => {
    let y = top;
    let left = 0;
    let section = 1;
    while (y < bottom) {
      if (left === 0) {
        if (r() < 0.2 && y > top && y + 4 * lead < bottom) {
          y += lead * 0.6;
          add(x, y, width, { font: fonts.bold, full: false, start: `${section++}` });
          y += lead * 1.3;
        }
        left = 3 + Math.floor(r() * 7);
      }
      left--;
      // A column always finishes its last sentence. One that does not is continued past a table or caption,
      // which the unit tests cover.
      const last = left === 0 || y + lead >= bottom;
      add(x, y, width, last ? { full: false, end: '.' } : {});
      y += lead;
    }
  };

  const inner = W - 2 * margin;
  let top = between(60, 90);
  let bottom = H - between(60, 90);
  if (kind.title) {
    add(margin + inner * 0.15, top, inner * 0.7, { font: fonts.bold, at: size * 1.7, full: false });
    top += lead * 2.4;
    const indent = between(0, 40);
    const count = 4 + Math.floor(r() * 4);
    for (let i = 0; i < count; i++, top += lead) add(margin + indent, top, inner - 2 * indent, i < count - 1 ? {} : { full: false, end: '.' });
    top += lead * 1.6;
  }
  const n = kind.columns ?? 2;
  const usable = inner - gutter * (n - 1);
  const share = kind.split ? kind.split(r) : 1 / n;
  const widths = n === 2 ? [usable * share, usable * (1 - share)] : Array(n).fill(usable / n);
  const xs = widths.map((_, i) => margin + widths.slice(0, i).reduce((a, w) => a + w + gutter, 0));
  // Columns rarely share every baseline.
  const drop = xs.map((_, i) => (i > 0 && r() < 0.5 ? between(0, lead * 0.6) : 0));
  const columns = (from, to) => xs.forEach((x, i) => column(x, widths[i], from + drop[i], to));

  if (kind.table) {
    const middle = between(280, 430);
    columns(top, middle - lead * 2);
    let y = middle + lead;
    add(margin, y, inner, { full: false, start: 'Table 1:', end: '.' });
    y += lead * 1.6;
    const cells = 4 + Math.floor(r() * 3);
    const rows = 4 + Math.floor(r() * 4);
    for (let i = 0; i < rows; i++, y += lead * 1.15) {
      const mark = marker();
      lines.push({ mark, x: margin, y, text: mark, font: fonts.regular, size, spacing: 0, cells: Array.from({ length: cells - 1 }, (_, c) => ({ x: margin + ((c + 1) * inner) / cells, text: (r() * 100).toFixed(1) })) });
    }
    columns(y + lead * 1.5, bottom);
  } else if (kind.notes) {
    // The figure sits at the top of the right column, the notes at the foot of the left one.
    const noteTop = H - between(95, 110);
    column(xs[0], widths[0], top, noteTop - lead * 1.5);
    const figure = between(110, 190);
    add(xs[1], top + figure, widths[1], { at: size * 0.9, start: 'Figure 1:' });
    add(xs[1], top + figure + lead, widths[1], { at: size * 0.9, full: false, end: '.' });
    column(xs[1], widths[1], top + figure + lead * 3, noteTop - lead);
    for (let i = 0; i < 3; i++) add(xs[0], noteTop + i * size * 0.9, widths[0], { at: size * 0.75, full: i < 2, start: i === 0 ? '1' : '', end: i < 2 ? '' : '.' });
  } else {
    columns(top, bottom);
  }
  return lines;
}

/** The order in which the program that made the file wrote its lines. */
const STREAMS = {
  across: (lines) => [...lines].sort((a, b) => Math.round(a.y / 7) - Math.round(b.y / 7) || a.x - b.x),
  columns: (lines) => lines,
  shuffled: (lines, r) => lines.map((l) => [r(), l]).sort((a, b) => a[0] - b[0]).map(([, l]) => l),
};

const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
const { imageOps, readPage } = await vite.ssrLoadModule('/src/lib/pdfAdapter.ts');
const { analyzeDocument, finalBlocks } = await vite.ssrLoadModule('/src/lib/document.ts');
const { compose, toPlainText } = await vite.ssrLoadModule('/src/lib/compose.ts');

const marks = (text) => text.match(/zq[a-z]{3}x/g) ?? [];
function score(truth, found) {
  const next = new Map(found.map((m, i) => [m, found[i + 1]]));
  const kept = truth.slice(1).filter((m, i) => next.get(truth[i]) === m).length;
  return { pairs: truth.length - 1, kept, lost: truth.filter((m) => !next.has(m)).length };
}

const names = Object.keys(KINDS);
const total = () => ({ pages: 0, perfect: 0, pairs: 0, stored: 0, v1: 0, v2: 0, lines: 0, lost: 0 });
const table = Object.fromEntries(names.map((k) => [k, total()]));
for (const [k, name] of names.entries()) {
  const r = generator(SEED * 1000 + k);
  const pdf = await PDFDocument.create();
  const fonts = { regular: await pdf.embedFont(StandardFonts.TimesRoman), bold: await pdf.embedFont(StandardFonts.TimesRomanBold) };
  const truths = [];
  for (let i = 0; i < PER_KIND; i++) {
    const lines = design(KINDS[name], r, fonts);
    const stream = Object.keys(STREAMS)[i % 3];
    truths.push({ stream, marks: lines.map((l) => l.mark) });
    const page = pdf.addPage([W, H]);
    for (const l of STREAMS[stream](lines, r)) {
      page.pushOperators(setWordSpacing(l.spacing));
      page.drawText(l.text, { x: l.x, y: H - l.y, size: l.size, font: l.font });
      for (const c of l.cells ?? []) page.drawText(c.text, { x: c.x, y: H - l.y, size: l.size, font: l.font });
    }
  }
  const file = await getDocument({ data: await pdf.save(), fontExtraProperties: true, standardFontDataUrl: 'node_modules/pdfjs-dist/standard_fonts/', verbosity: 0 }).promise;
  for (const [i, truth] of truths.entries()) {
    // Alone, so no page gets help from the others.
    const input = { ...(await readPage(await file.getPage(i + 1), imageOps(OPS))), pageNumber: 1 };
    const read = (engine) => {
      const [layout] = analyzeDocument([input], engine);
      return { layout, marks: marks(toPlainText(compose(finalBlocks(layout)))) };
    };
    const v2 = read('v2');
    const got = score(truth.marks, v2.marks);
    const t = table[name];
    t.pages++;
    t.pairs += got.pairs;
    t.v2 += got.kept;
    t.lines += truth.marks.length;
    t.lost += got.lost;
    t.v1 += score(truth.marks, read('v1').marks).kept;
    t.stored += score(truth.marks, marks(v2.layout.rawText)).kept;
    if (got.kept === got.pairs) t.perfect++;
    else if (process.argv.includes('--misses')) console.log(`${name}, page ${i + 1} (${truth.stream}): ${got.kept}/${got.pairs}, ${got.lost} lost, ${v2.layout.layout}, gutter ${v2.layout.gutter?.x0.toFixed(0) ?? '-'}`);
  }
  await file.loadingTask.destroy();
}
await vite.close();

const all = total();
for (const t of Object.values(table)) for (const key in all) all[key] += t[key];
const percent = (a, b) => `${((100 * a) / b).toFixed(1)}%`;
console.log(`Neighbouring lines kept in order, ${all.pages} generated pages, seed ${SEED}`);
console.table(
  Object.fromEntries(
    Object.entries({ ...table, 'All pages': all }).map(([name, t]) => [
      name,
      { 'stored order': percent(t.stored, t.pairs), 'v1 50/50': percent(t.v1, t.pairs), 'v2': percent(t.v2, t.pairs), 'pages fully right (v2)': `${t.perfect}/${t.pages}`, 'lines left out': t.lost },
    ]),
  ),
);
if ((100 * all.v2) / all.pairs < MIN) {
  console.error(`v2 is below the required ${MIN}%.`);
  process.exitCode = 1;
}
