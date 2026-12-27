/** End-to-end checks: the bundled PDFs, read by PDF.js exactly as the app reads them. */
import { readFile } from 'node:fs/promises';
import { OPS, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { analyzePage } from '../layoutEngine';
import { compose, toMarkdown } from '../compose';
import { imageOps, readPage } from '../pdfAdapter';
import type { PageInput } from '../types';

async function load(name: string): Promise<PageInput[]> {
  const data = new Uint8Array(await readFile(new URL(`../../../public/samples/${name}`, import.meta.url)));
  const doc = await getDocument({ data, fontExtraProperties: true, standardFontDataUrl: 'node_modules/pdfjs-dist/standard_fonts/', verbosity: 0 }).promise;
  const pages: PageInput[] = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push(await readPage(await doc.getPage(i), imageOps(OPS)));
  await doc.loadingTask.destroy();
  return pages;
}

const inOrder = (text: string, phrases: string[]) => {
  let at = -1;
  for (const p of phrases) {
    const next = text.indexOf(p, at + 1);
    expect(next, `"${p}" should come next`).toBeGreaterThan(at);
    at = next;
  }
};

describe('bundled samples', () => {
  it('sample 1: restores the paper and joins paragraphs across columns and pages', async () => {
    const pages = await load('01-two-column-paper.pdf');
    expect(pages).toHaveLength(2);
    const layouts = pages.map((p) => analyzePage(p));
    expect(layouts.map((l) => l.layout)).toEqual(['two-column', 'two-column']);
    expect(layouts[0].gutterJumpsFixed).toBeGreaterThan(40);
    expect(layouts[0].dehyphenatedCount).toBeGreaterThan(4);
    const md = toMarkdown(compose(layouts.flatMap((l) => l.blocks.filter((b) => b.includedByDefault))));
    inOrder(md, [
      '# Recovering Reading Order in Multi-Column Documents by Projection Clustering', 'Abstract.', '## 1 Introduction', '## 2 Problem Setting',
      '### 2.1 Why', '## 3 Method', '### 3.1 Finding', '### 3.2', '### 3.3', '## 4 Reporting', '## 5 Worked', '### 5.1', '### 5.2', '## 6 Limitations', '## 7 Conclusion',
    ]);
    expect(md).toContain('Tables, captions, footnotes and full-width banners');
    expect(md).not.toMatch(/\p{L}- \p{Ll}/u);
  });

  it('sample 2: detects the 38/62 gutter, the table and the figure caption', async () => {
    const [p] = await load('02-asymmetric-report-table.pdf');
    const v2 = analyzePage(p);
    expect(v2.gutter!.center / p.width).toBeCloseTo(0.4, 1);
    expect(v2.blocks.find((b) => b.type === 'table-suspect')!.rows).toHaveLength(5);
    expect(v2.blocks.filter((b) => b.type === 'figure-caption').map((b) => b.text.slice(0, 8))).toEqual(['Table 1:', 'Figure 1']);
    inOrder(v2.blocks.map((b) => b.text).join('\n'), ['Cooling Loop', 'Summary', 'Inspection Notes', 'Table 1', 'Next Steps', 'The chart', 'Figure 1', 'A second visit']);
    expect(analyzePage(p, { engine: 'v1' }).slicedLines).toBeGreaterThan(10);
  });

  it('sample 3: is reported as scanned, with no text', async () => {
    const [p] = await load('03-scanned-image-only.pdf');
    expect(p.hasImages).toBe(true);
    expect(analyzePage(p)).toMatchObject({ layout: 'scanned', glyphCount: 0, blocks: [] });
  });
});
