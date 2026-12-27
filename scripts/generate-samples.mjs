// Generates the three bundled sample PDFs into public/samples/.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb, setWordSpacing } from 'pdf-lib';
import { createCanvas } from '@napi-rs/canvas';
import { paper, report } from './sample-content.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public', 'samples');
const W = 612;
const H = 792;
const FIXED_DATE = new Date('2026-12-01T00:00:00Z');
const ink = rgb(0.09, 0.09, 0.11);

async function newDoc(title) {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setAuthor('ColumnSnap');
  doc.setProducer('ColumnSnap sample generator');
  doc.setCreationDate(FIXED_DATE);
  doc.setModificationDate(FIXED_DATE);
  const [regular, bold, italic, sans, sansBold] = await Promise.all(
    [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.Helvetica, StandardFonts.HelveticaBold].map((f) => doc.embedFont(f)),
  );
  return { doc, fonts: { regular, bold, italic, sans, sansBold } };
}

// Extra hyphenation points for words that recur in the sample text.
const HYPHENS =
  'por~ta~ble doc~u~ments describe pas~sage unre~lated sen~tences in~dexes read~ers rem~edy neigh~bour~ing recon~struc~tion lay~out base~line ' +
  'bound~aries uni~form ab~stracts re~gions sim~plest ap~proach cen~tred col~umns frag~ments asym~met~ric out~put con~tains his~togram ' +
  'pro~jected hun~dred cov~ered in~side deep~est val~ley mea~sured ev~i~dence sev~eral sep~arate treated hor~i~zontal jour~nals pre~cedes ' +
  'sur~round~ing trail~ing com~pound con~tinue open~ing geom~e~try cap~tions re~viewed vibra~tion oper~ate ser~viced sum~mary sta~tions ' +
  'com~pares tem~per~a~ture sched~ule re~peat bear~ing op~er~a~tion strainer Sta~tion Dis~played com~pared fol~lows ev~ery sen~tence sug~gests sup~port~ing de~tail nar~row car~ries de~sign with~in mid~point re~place nor~mal read~ing vis~ible ex~cluded cor~rect~ly in~cor~rect';
const hyphenated = new Map(HYPHENS.split(' ').map((w) => [w.replaceAll('~', ''), w]));

/** Greedy line breaking that may break a word at "~" and adds a visible hyphen when it does. */
function wrap(text, font, size, width, indent = 0) {
  const lines = [];
  let line = '';
  const max = () => width - (lines.length === 0 ? indent : 0);
  const fits = (s) => font.widthOfTextAtSize(s, size) <= max();
  for (const raw of text.split(' ')) {
    const bare = raw.replaceAll('~', '');
    const known = hyphenated.get(bare.replace(/[.,]$/, ''));
    const parts = (known ? known + (bare.match(/[.,]$/)?.[0] ?? '') : raw).split('~');
    const word = parts.join('');
    const lead = line ? `${line} ` : '';
    if (fits(lead + word)) {
      line = lead + word;
      continue;
    }
    let broke = false;
    for (let k = parts.length - 1; k > 0; k--) {
      const head = `${parts.slice(0, k).join('')}-`;
      if (fits(lead + head)) {
        lines.push(lead + head);
        line = parts.slice(k).join('');
        broke = true;
        break;
      }
    }
    if (!broke) {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Turns content into positioned lines within one column; y is relative, growing downwards. */
function flow(content, fonts, { width, size, leading }) {
  const out = [];
  let y = 0;
  let afterHeading = true;
  for (const [kind, text] of content) {
    if (kind === 'p') {
      const indent = afterHeading ? 0 : size;
      const lines = wrap(text, fonts.regular, size, width, indent);
      lines.forEach((t, i) => {
        const x = i === 0 ? indent : 0;
        const spaces = t.split(' ').length - 1;
        const slack = width - x - fonts.regular.widthOfTextAtSize(t, size);
        out.push({ y, x, text: t, font: fonts.regular, size, lead: leading, ws: i < lines.length - 1 && spaces ? slack / spaces : 0 });
        y += leading;
      });
      afterHeading = false;
    } else {
      const hs = kind === 'h1' ? size + 1.5 : size + 0.5;
      if (y > 0) y += leading * 0.6;
      out.push({ y, x: 0, text, font: fonts.bold, size: hs, lead: leading, ws: 0, heading: true });
      y += leading * 1.25;
      afterHeading = true;
    }
  }
  return out;
}

const place = (lines, x, top) => lines.map((l) => ({ ...l, x: l.x + x, y: top + l.y }));

function draw(page, line) {
  if (line.ws) page.pushOperators(setWordSpacing(line.ws));
  page.drawText(line.text, { x: line.x, y: H - line.y, size: line.size, font: line.font, color: line.color ?? ink });
  if (line.ws) page.pushOperators(setWordSpacing(0));
}

/** Writes both columns in one top-to-bottom sweep. This is the stream order that scrambles copy-paste. */
function drawInterleaved(page, lines) {
  [...lines].sort((a, b) => a.y - b.y || a.x - b.x).forEach((l) => draw(page, l));
}

const centred = (text, font, size, y) => ({ text, font, size, y, x: (W - font.widthOfTextAtSize(text, size)) / 2, ws: 0 });

async function makePaper() {
  const { doc, fonts } = await newDoc('Recovering Reading Order in Multi-Column Documents');
  const size = 10;
  const leading = 12.4;
  const margin = 54;
  const gutter = 22;
  const colW = (W - margin * 2 - gutter) / 2;
  const cols = [margin, margin + colW + gutter];
  const p1 = doc.addPage([W, H]);

  paper.title.forEach((t, i) => draw(p1, centred(t, fonts.bold, 18, 72 + i * 22)));
  draw(p1, centred(paper.authors, fonts.regular, 11.5, 120));
  draw(p1, centred(paper.affiliation, fonts.italic, 10, 135));
  const absW = W - margin * 2 - 40;
  let y = 163;
  const abs = wrap(paper.abstract, fonts.regular, size, absW);
  abs.forEach((t, i) => {
    const spaces = t.split(' ').length - 1;
    draw(p1, { text: t, x: margin + 20, y, size, font: fonts.regular, ws: i < abs.length - 1 ? (absW - fonts.regular.widthOfTextAtSize(t, size)) / spaces : 0 });
    y += leading;
  });

  const all = flow(paper.body, fonts, { width: colW, size, leading });
  /** Takes lines from the front of the flow until the column is full, never leaving a heading last. */
  const take = (height) => {
    const y0 = all[0]?.y ?? 0;
    let n = 0;
    while (n < all.length && all[n].y - y0 <= height) n++;
    while (n > 0 && n < all.length && all[n - 1].heading) n--;
    return all.splice(0, n).map((l) => ({ ...l, y: l.y - y0 }));
  };

  const top1 = y + 18;
  const bottom = 690;
  const left1 = take(bottom - top1);
  const right1 = take(bottom - top1);
  drawInterleaved(p1, [...place(left1, cols[0], top1), ...place(right1, cols[1], top1)]);

  const p2 = doc.addPage([W, H]);
  const top2 = 66;
  const rest = all.at(-1).y - all[0].y;
  const left2 = take(Math.min(bottom - top2, rest / 2 + leading));
  const right2 = take(bottom - top2);
  if (all.length) throw new Error(`Sample 1 overflows by ${all.length} lines`);
  drawInterleaved(p2, [...place(left2, cols[0], top2), ...place(right2, cols[1], top2)]);

  for (const [page, notes, n] of [[p1, paper.footnotes, 1], [p2, paper.footnotes2, 2]]) {
    const fy = 714;
    cols.forEach((x) => page.drawLine({ start: { x, y: H - fy + 11 }, end: { x: x + 60, y: H - fy + 11 }, thickness: 0.5, color: ink }));
    drawInterleaved(page, notes.flatMap((ls, c) => ls.map((text, i) => ({ text, x: cols[c], y: fy + i * 9.5, size: 8, font: fonts.regular, ws: 0 }))));
    draw(page, centred(String(n), fonts.regular, 9, 760));
  }
  return doc.save();
}

async function makeReport() {
  const { doc, fonts } = await newDoc('Cooling Loop Inspection: Technical Brief');
  const page = doc.addPage([W, H]);
  const margin = 48;
  const gutter = 20;
  const usable = W - margin * 2 - gutter;
  const lw = usable * 0.38;
  const rw = usable * 0.62;
  const rx = margin + lw + gutter;
  const size = 10;
  const leading = 13;
  const opts = (width) => ({ width, size, leading });
  const endOf = (ls) => Math.max(...ls.map((l) => l.y));

  draw(page, { text: report.title, x: margin, y: 74, size: 21, font: fonts.sansBold, ws: 0 });
  draw(page, { text: report.subtitle, x: margin, y: 94, size: 10, font: fonts.italic, ws: 0 });
  page.drawLine({ start: { x: margin, y: H - 106 }, end: { x: W - margin, y: H - 106 }, thickness: 0.75, color: ink });

  const top = 130;
  const band1 = [...place(flow(report.left, fonts, opts(lw)), margin, top), ...place(flow(report.right, fonts, opts(rw)), rx, top)];
  drawInterleaved(page, band1);

  let y = endOf(band1) + 34;
  draw(page, { text: report.tableCaption, x: margin, y, size: 10, font: fonts.bold, ws: 0 });
  y += 10;
  const colX = [margin + 6, margin + 104, margin + 206, margin + 306, margin + 436];
  const rowH = 17;
  page.drawRectangle({ x: margin, y: H - y - rowH, width: W - margin * 2, height: rowH, color: rgb(0.93, 0.93, 0.94) });
  report.table.forEach((row, r) => {
    row.forEach((text, c) => draw(page, { text, x: colX[c], y: y + 12, size: 9.5, font: r === 0 ? fonts.bold : fonts.regular, ws: 0 }));
    y += rowH;
    page.drawLine({ start: { x: margin, y: H - y }, end: { x: W - margin, y: H - y }, thickness: 0.4, color: rgb(0.7, 0.7, 0.73) });
  });

  const top2 = y + 30;
  const rightA = place(flow(report.right2, fonts, opts(rw)), rx, top2);
  const chartTop = endOf(rightA) + 14;
  const chartH = 96;
  const temps = report.table.slice(1).map((r) => Number(r[2]));
  temps.forEach((t, i) => {
    const h = (t / 80) * chartH;
    page.drawRectangle({ x: rx + 24 + i * 70, y: H - chartTop - chartH, width: 40, height: h, color: t > 60 ? rgb(0.35, 0.37, 0.42) : rgb(0.72, 0.74, 0.78) });
  });
  page.drawLine({ start: { x: rx, y: H - chartTop - chartH }, end: { x: rx + rw, y: H - chartTop - chartH }, thickness: 0.6, color: ink });
  const capY = chartTop + chartH + 16;
  const caption = { text: report.figureCaption, x: rx, y: capY, size: 9.5, font: fonts.italic, ws: 0 };
  const rightB = place(flow(report.right3, fonts, opts(rw)), rx, capY + 24);
  const leftB = place(flow(report.left2, fonts, opts(lw)), margin, top2);
  const band2 = [...leftB, ...rightA, caption, ...rightB];
  if (endOf(band2) > 715) throw new Error('Sample 2 overflows');
  drawInterleaved(page, band2);
  draw(page, { text: report.footnote, x: margin, y: 742, size: 8, font: fonts.regular, ws: 0 });
  return doc.save();
}

/** Rasterises a page of sample 1 and embeds only the picture, like a photocopier would. */
async function makeScan(paperBytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const src = await pdfjs.getDocument({
    data: paperBytes.slice(),
    standardFontDataUrl: join(root, 'node_modules/pdfjs-dist/standard_fonts/'),
    disableFontFace: true,
    verbosity: 0,
  }).promise;
  const page = await src.getPage(2);
  const scale = 150 / 72;
  const viewport = page.getViewport({ scale });
  const render = createCanvas(Math.round(viewport.width), Math.round(viewport.height));
  await page.render({ canvas: render, canvasContext: render.getContext('2d'), viewport }).promise;

  const scan = createCanvas(render.width, render.height);
  const ctx = scan.getContext('2d');
  ctx.fillStyle = '#f4f3ef';
  ctx.fillRect(0, 0, scan.width, scan.height);
  ctx.globalCompositeOperation = 'multiply';
  ctx.translate(scan.width / 2, scan.height / 2);
  ctx.rotate(-0.006);
  ctx.drawImage(render, -scan.width / 2, -scan.height / 2);
  ctx.resetTransform();
  // Seeded specks, so regenerating the samples is reproducible.
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = `rgba(60,60,60,${0.1 + rand() * 0.3})`;
    ctx.fillRect(rand() * scan.width, rand() * scan.height, 1 + rand() * 1.5, 1 + rand() * 1.5);
  }
  await src.loadingTask.destroy();

  const doc = await PDFDocument.create();
  doc.setTitle('Scanned page (image only)');
  doc.setProducer('ColumnSnap sample generator');
  doc.setCreationDate(FIXED_DATE);
  doc.setModificationDate(FIXED_DATE);
  const png = await doc.embedPng(scan.toBuffer('image/png'));
  doc.addPage([W, H]).drawImage(png, { x: 0, y: 0, width: W, height: H });
  return doc.save();
}

await mkdir(outDir, { recursive: true });
const paperBytes = await makePaper();
const files = {
  '01-two-column-paper.pdf': paperBytes,
  '02-asymmetric-report-table.pdf': await makeReport(),
  '03-scanned-image-only.pdf': await makeScan(paperBytes),
};
for (const [name, bytes] of Object.entries(files)) {
  await writeFile(join(outDir, name), bytes);
  const pages = (await PDFDocument.load(await readFile(join(outDir, name)))).getPageCount();
  console.log(`${name}  ${pages} page(s)  ${(bytes.length / 1024).toFixed(0)} KB`);
}
