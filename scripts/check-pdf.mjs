// Runs the engine on any PDF and prints what it found on each page.
// Usage: npm run check-pdf -- paper.pdf [more.pdf] [--markdown]
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { OPS, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createServer } from 'vite';

const args = process.argv.slice(2);
const files = args.filter((a) => !a.startsWith('--'));
if (files.length === 0) {
  console.error('Usage: npm run check-pdf -- paper.pdf [more.pdf] [--markdown]');
  process.exit(1);
}
// Vite loads the TypeScript sources, so this runs exactly the code the app ships.
const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
const { imageOps, readPage } = await vite.ssrLoadModule('/src/lib/pdfAdapter.ts');
const { analyzeDocument, finalBlocks } = await vite.ssrLoadModule('/src/lib/document.ts');
const { compose, toMarkdown } = await vite.ssrLoadModule('/src/lib/compose.ts');

async function check(file) {
  const data = new Uint8Array(await readFile(file));
  const pdf = await getDocument({ data, fontExtraProperties: true, standardFontDataUrl: 'node_modules/pdfjs-dist/standard_fonts/', verbosity: 0 }).promise;
  const pages = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    // The same rule as the app: one damaged page does not end the document.
    const failed = { pageNumber: n, width: 612, height: 792, items: [], failed: true };
    pages.push(await pdf.getPage(n).then((p) => readPage(p, imageOps(OPS))).catch(() => failed));
  }
  const layouts = analyzeDocument(pages, 'v2');
  if (args.includes('--markdown')) {
    console.log(toMarkdown(compose(layouts.flatMap((l) => finalBlocks(l)))));
  } else {
    console.log(`\n${basename(file)}`);
    console.table(
      layouts.map((l) => ({
        page: l.pageNumber, layout: l.layout, gutter: l.gutter ? `${l.gutter.x0.toFixed(0)}-${l.gutter.x1.toFixed(0)} pt` : '',
        'jumps fixed': l.gutterJumpsFixed, 'words repaired': l.dehyphenatedCount, blocks: l.blocks.length, flagged: l.blocks.filter((b) => b.reason).length, warnings: l.notes.length,
      })),
    );
    // Numbered references are an order check that needs no answer key: [1], [2], [3] must come out in sequence.
    const refs = layouts.flatMap((l) => l.blocks.map((b) => Number(b.text.match(/^\[(\d{1,3})\]/)?.[1]))).filter(Boolean);
    const breaks = refs.filter((r, i) => i > 0 && r !== refs[i - 1] + 1).length;
    if (refs.length > 0) console.log(`References: ${refs.length} found, ${breaks} out of sequence`);
  }
  await pdf.loadingTask.destroy();
}

for (const file of files) {
  try {
    await check(file);
  } catch (e) {
    console.error(`${basename(file)}: ${e instanceof Error ? e.message : e}`);
    process.exitCode = 1;
  }
}
await vite.close();
