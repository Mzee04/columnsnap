/** Regressions reported by outside reviews of the first release. */
import { describe, expect, it } from 'vitest';
import type { PageInput, PageLayout, TextItem } from '../types';
import { analyzePage } from '../layoutEngine';
import { analyzeDocument, finalBlocks } from '../document';
import { compose, toMarkdown } from '../compose';
import { joinWrapped } from '../text';
import { SYMMETRIC, W, interleaved, line, page, run } from './helpers';

const textOf = (l: PageLayout) => l.blocks.map((b) => b.text).join('\n');
const markdown = (pages: PageInput[]) => toMarkdown(compose(analyzeDocument(pages, 'v2').flatMap((l) => finalBlocks(l))));

describe('three-column pages', () => {
  const column = (tag: string, c: number, offset: number) => Array.from({ length: 30 }, (_, i) => line(`${tag}${i}`, 48 + c * 178, 80 + i * 12 + offset, 160));
  const names = (text: string) => text.match(/\b[ABC]\d+\b/g)!;
  const inOrder = ['A', 'B', 'C'].flatMap((t) => Array.from({ length: 30 }, (_, i) => `${t}${i}`));

  it.each([0, 4])('keeps a correct file order and warns (baseline offset %d)', (offset) => {
    const l = analyzePage(page([...column('A', 0, 0), ...column('B', 1, offset), ...column('C', 2, 2 * offset)]));
    expect(names(textOf(l))).toEqual(inOrder);
    expect(l.layout).toBe('multi-column');
    expect(l.notes.join()).toMatch(/three or more columns/);
  });

  it('warns when the file order is interleaved as well', () => {
    const [a, b, c] = [column('A', 0, 0), column('B', 1, 4), column('C', 2, 8)];
    const l = analyzePage(page(a.flatMap((it, i) => [it, b[i], c[i]])));
    expect(l.layout).toBe('multi-column');
    expect(l.notes).toHaveLength(1);
  });

  it('leaves two-column pages alone', () => {
    const l = analyzePage(page(interleaved(SYMMETRIC, 30)));
    expect(l.layout).toBe('two-column');
    expect(l.notes).toEqual([]);
  });
});

describe('lists', () => {
  const prose = (from: number) => Array.from({ length: 4 }, (_, i) => line(`L${from + i}`, 72, from * 12 + 80 + i * 12, 460));
  const list = (items: string[], step: number) => [...prose(0), ...items.map((t, i) => run(t, 72, 140 + i * step)), ...prose(20)];
  const numbered = ['1. We collect the pages', '2. We train a small model on it', '3. We release the code for others'];

  it.each([12, 20])('keeps numbered items apart and does not call them headings (pitch %d)', (step) => {
    const l = analyzePage(page(list(numbered, step)));
    expect(l.blocks.filter((b) => numbered.includes(b.text))).toHaveLength(3);
    expect(l.blocks.some((b) => b.headingLevel)).toBe(false);
    expect(toMarkdown(compose(l.blocks))).toContain('2. We train a small model on it\n');
  });

  it.each(['-', '\u2022'])('writes "%s" items as a Markdown list', (mark) => {
    const md = toMarkdown(compose(analyzePage(page(list([`${mark} first thing`, `${mark} second thing`], 12))).blocks));
    expect(md).toContain('\n- first thing\n\n- second thing\n');
  });

  it('still reads numbered section titles as headings', () => {
    const l = analyzePage(page([run('1. Introduction', 72, 80), ...prose(3), run('2. Related Work', 72, 190), ...prose(12)]));
    expect(l.blocks.filter((b) => b.headingLevel).map((b) => b.text)).toEqual(['1. Introduction', '2. Related Work']);
  });

  it('does not split a sentence that wraps before a number', () => {
    const items = interleaved(SYMMETRIC, 14);
    items[8] = run('and the full argument is set out in Section', 54, 248, 10, { width: 240 });
    items[10] = run('3. We return to that point later in the text', 54, 260, 10, { width: 240 });
    expect(textOf(analyzePage(page(items)))).toContain('in Section 3. We return');
  });
});

describe('running heads', () => {
  const doc = (heads: (TextItem | null)[]) =>
    heads.map((h, i) => {
      const body = interleaved(SYMMETRIC, 30, 90);
      body[58] = run('and this paragraph carries on over the', 54, 438, 10, { width: 240 });
      body[59] = run('and this paragraph carries on over the', 317, 438, 10, { width: 240 });
      body[0] = run('page break without any interruption at all', 54, 90, 10, { width: 240 });
      return page(h ? [h, ...body] : body, { pageNumber: i + 1 });
    });

  it('leaves out a header repeated across pages, whatever its page number', () => {
    const md = markdown(doc([1, 2, 3].map((n) => run(`Journal of Page Layout and Reading Order, Vol. ${n}`, 150, 50, 10, { width: 312 }))));
    expect(md).not.toContain('Journal of');
    expect(md).toContain('carries on over the page break without');
  });

  it('leaves out a small header that appears only on page 2', () => {
    const pages = doc([null, run('SAMPLE ET AL.: PAGE LAYOUT', 220, 50, 8, { width: 172 })]);
    expect(markdown(pages)).toContain('carries on over the page break without');
    const head = analyzeDocument(pages, 'v2')[1].blocks.find((b) => b.type === 'running-head')!;
    expect(head.includedByDefault).toBe(false);
    expect(head.reason).toMatch(/header/i);
  });

  it('keeps a title at the top of page 1', () => {
    const l = analyzeDocument([page([run('A Small Title', W / 2 - 60, 50, 9, { width: 120 }), ...interleaved(SYMMETRIC, 20)])], 'v2')[0];
    expect(l.blocks[0]).toMatchObject({ text: 'A Small Title', includedByDefault: true });
  });
});

describe('hyphens and scripts', () => {
  it.each([
    ['per-', 'formance'], ['per-', 'centage'], ['proceed-', 'ings'], ['embed-', 'ding'], ['other-', 'wise'], ['like-', 'wise'],
    ['state-', 'ment'], ['real-', 'ity'], ['open-', 'ing'], ['back-', 'ground'], ['short-', 'est'], ['pho-', 'to'], ['self-', 'ish'],
    ['high-', 'way'], ['non-intu-', 'itive'],
  ])('joins %s + %s', (a, b) => expect(joinWrapped(a, b).text).toBe(a.slice(0, -1) + b));

  it.each([['fully-', 'connected'], ['two-', 'column'], ['graph-', 'based'], ['self-', 'contained'], ['real-', 'time'], ['pixel-', 'wise']])(
    'keeps %s + %s', (a, b) => expect(joinWrapped(a, b).text).toBe(a + b));

  it('does not start a reference at a citation inside a sentence', () => {
    const items = interleaved(SYMMETRIC, 14);
    items[8] = run('results on PASCAL VOC 2007 and also on 2012', 54, 248, 10, { width: 240 });
    items[10] = run('[5] and COCO [26] with the same detection', 54, 260, 10, { width: 240 });
    expect(textOf(analyzePage(page(items)))).toContain('2012 [5] and COCO');
  });

  it('repairs words broken with U+2010', () => {
    const items = interleaved(SYMMETRIC, 12);
    items[4] = run('the text shows a clear and full recon\u2010', 54, 224, 10, { width: 240 });
    items[6] = run('struction of the page as it was meant to be', 54, 236, 10, { width: 240 });
    expect(textOf(analyzePage(page(items)))).toContain('full reconstruction of');
  });

  it('joins Chinese lines without a space', () => expect(joinWrapped('阅读顺', '序恢复').text).toBe('阅读顺序恢复'));

  it('warns about right-to-left text', () => {
    const items = Array.from({ length: 12 }, (_, i) => run('זהו משפט לדוגמה בעברית שממלא את השורה', 72, 80 + i * 12, 10, { width: 460 }));
    expect(analyzePage(page(items)).notes.join()).toMatch(/right-to-left/i);
  });
});

