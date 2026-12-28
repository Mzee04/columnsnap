/** Regressions reported by outside reviews of the first release. */
import { describe, expect, it } from 'vitest';
import type { PageInput, PageLayout, TextItem } from '../types';
import { analyzePage } from '../layoutEngine';
import { analyzeDocument, finalBlocks } from '../document';
import { compose, toMarkdown } from '../compose';
import { joinWrapped, normalizeText } from '../text';
import { ASYMMETRIC, SYMMETRIC, W, interleaved, line, page, run } from './helpers';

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
    expect(l.gutterJumpsFixed).toBe(0);
  });

  it('puts an interleaved file into column order', () => {
    const [a, b, c] = [column('A', 0, 0), column('B', 1, 4), column('C', 2, 8)];
    const l = analyzePage(page(a.flatMap((it, i) => [it, b[i], c[i]])));
    expect(l.layout).toBe('multi-column');
    expect(names(textOf(l))).toEqual(inOrder);
    expect(l.gutterJumpsFixed).toBeGreaterThan(80);
    expect(l.notes).toHaveLength(1);
  });

  it('reads each band on its own when a full-width line divides the columns', () => {
    const top = ['A', 'B', 'C'].flatMap((t, c) => column(t, c, 0));
    const lower = ['D', 'E', 'F'].flatMap((t, c) => Array.from({ length: 12 }, (_, i) => line(`${t}${i}`, 48 + c * 178, 500 + i * 12, 160)));
    const l = analyzePage(page([line('BANNER', 48, 470, 516), ...lower, ...top]));
    expect(l.blocks.map((b) => b.text.split(' ')[0])).toEqual(['A0', 'B0', 'C0', 'BANNER', 'D0', 'E0', 'F0'].filter((t) => l.blocks.some((b) => b.text.startsWith(`${t} `))));
    const order = textOf(l).match(/\b(?:[A-F]0|BANNER)\b/g);
    expect(order).toEqual(['A0', 'B0', 'C0', 'BANNER', 'D0', 'E0', 'F0']);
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

  it('ends an unpunctuated bullet before the paragraph that follows it', () => {
    const left = [
      run('Opening paragraph of the left column goes here', 54, 92, 10, { width: 191 }),
      run('and continues on a second line of text.', 54, 106, 10, { width: 153 }),
      run('\u2022 First bullet item without punctuation', 54, 134, 10, { width: 153 }),
      run('\u2022 Second bullet item without punctuation', 54, 148, 10, { width: 164 }),
      run('A new paragraph starts after the list and', 54, 162, 10, { width: 160 }),
      run('should not be part of the last bullet item.', 54, 176, 10, { width: 162 }),
      run('It continues here for one more line.', 54, 190, 10, { width: 141 }),
      run('- dash bullet one without punctuation', 54, 218, 10, { width: 149 }),
      run('- dash bullet two without punctuation', 54, 232, 10, { width: 150 }),
      run('Another paragraph follows the dash list and', 54, 246, 10, { width: 175 }),
      run('should stay separate from the last dash item.', 54, 260, 10, { width: 177 }),
    ];
    const right = Array.from({ length: 30 }, (_, i) => line(`R${i}`, 317, 92 + i * 14, 241));
    const md = toMarkdown(compose(analyzePage(page([...left, ...right])).blocks));
    expect(md).toContain('- Second bullet item without punctuation\n\nA new paragraph starts after the list');
    expect(md).toContain('- dash bullet two without punctuation\n\nAnother paragraph follows the dash list');
    expect(md).not.toMatch(/punctuation A new paragraph|punctuation Another paragraph/);
  });

  it.each([
    ['a hanging wrap', 86],
    ['a flush wrap', 72],
  ])('joins a multi-line bullet with %s into one item', (_kind, wrapX) => {
    const items = [
      ...prose(0),
      run('\u2022 A bullet item that is long enough to fill the line and', 72, 140, 10, { width: 458 }),
      run('continues on a second line of the same item', wrapX, 152, 10, { width: 240 }),
      run('\u2022 Another item without punctuation', 72, 164),
      ...prose(20),
    ];
    const bullet = analyzePage(page(items)).blocks.find((b) => b.list === 'bullet' && b.text.includes('fill the line'));
    expect(bullet?.text).toContain('fill the line and continues on a second line');
    expect(bullet?.lines).toHaveLength(2);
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
    ['high-', 'way'], ['non-intu-', 'itive'], ['ingred-', 'ient'], ['back-', 'drop'], ['end-', 'orse'], ['six-', 'teen'],
  ])('joins %s + %s', (a, b) => expect(joinWrapped(a, b).text).toBe(a.slice(0, -1) + b));

  it.each([['fully-', 'connected'], ['two-', 'column'], ['graph-', 'based'], ['self-', 'contained'], ['real-', 'time'], ['pixel-', 'wise'], ['back-', 'propagation'], ['end-', 'to'], ['hard-', 'to']])(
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
});


describe('right-to-left pages', () => {
  const he = (tag: string, x: number, y: number, width: number) => run(`${tag} \u05D6\u05D4\u05D5 \u05DE\u05E9\u05E4\u05D8 \u05DC\u05D3\u05D5\u05D2\u05DE\u05D4 \u05E9\u05DE\u05DE\u05DC\u05D0 \u05D0\u05EA \u05D4\u05E9\u05D5\u05E8\u05D4`, x, y, 10, { width });
  const rows = Array.from({ length: 20 }, (_, i) => i);

  it('reads the right column first', () => {
    const items = rows.flatMap((i) => [he(`L${i}`, 54, 200 + i * 12, 240), he(`R${i}`, 317, 200 + i * 12, 240)]);
    const l = analyzePage(page(items));
    expect(l.layout).toBe('two-column');
    expect(textOf(l).match(/\b[LR]\d+/g)).toEqual([...rows.map((i) => `R${i}`), ...rows.map((i) => `L${i}`)]);
    const [first] = l.blocks;
    expect(first).toMatchObject({ side: 'right', type: 'column-right' });
    expect(first.bbox.x0).toBeCloseTo(317, 0);
    expect(l.gutter!.center).toBeCloseTo(305, -1);
    expect(l.gutterJumpsFixed).toBe(38);
  });

  it('joins the pieces of a line from right to left and keeps Latin phrases intact', () => {
    const items = rows.flatMap((i) => [
      run('\u05E1\u05D5\u05E3', 72, 100 + i * 12, 10, { width: 60 }), run('PDF', 136, 100 + i * 12, 10, { width: 40 }),
      run('file', 180, 100 + i * 12, 10, { width: 40 }), run('\u05D4\u05EA\u05D7\u05DC\u05D4', 224, 100 + i * 12, 10, { width: 300 }),
    ]);
    expect(analyzePage(page(items)).blocks[0].text).toMatch(/^\u05D4\u05EA\u05D7\u05DC\u05D4 PDF file \u05E1\u05D5\u05E3/);
  });
});

describe('letters stored as shapes', () => {
  it('turns Arabic forms and formula alphabets into ordinary letters', () => {
    expect(normalizeText('\uFEF3\uFEE2')).toBe('\u064A\u0645');
    expect(normalizeText('\u{1D466} = \u{1D44E}')).toBe('y = a');
  });

  it('turns brackets the right way round on a right-to-left line', () => {
    const items = Array.from({ length: 12 }, (_, i) => [run('\u05E9\u05DC\u05D5\u05DD', 72, 100 + i * 12, 10, { width: 400 }), run('[', 476, 100 + i * 12, 10, { width: 3 }), run('01', 479, 100 + i * 12, 10, { width: 10 }), run(']', 489, 100 + i * 12, 10, { width: 3 })]).flat();
    expect(analyzePage(page(items)).blocks[0].text).toMatch(/^\[01\] \u05E9/);
  });
});

describe('captioned tables', () => {
  // Rows the alignment rule alone cannot join: tight numbers, gaps, a heading inside, turned headers.
  const top = 100;
  const cols = [180, 204, 228, 252, 276, 300, 324, 348, 372, 396];
  const row = (label: string, i: number, skip: number[] = []) => [
    run(label, 60, top + i * 9, 7.5, { width: 90 }),
    ...cols.flatMap((x, c) => (skip.includes(c) ? [] : [run(`${i}${c}.5`, x, top + i * 9, 7.5, { width: 13 })])),
  ];
  const items = [
    ...cols.map((x, c) => run(`Col${c}`, x + 8, top - 9, 7.5, { width: 30, rotated: true })),
    ...row('First', 0), ...row('Second', 1, [2, 3, 4]), run('Grouped rows', 250, top + 18, 7.5, { width: 60 }), ...row('Third', 3), ...row('Fourth', 4),
    run('Table 2. Results that span both columns of the page and are set in small type.', 54, top + 56, 8, { width: 504 }),
    ...interleaved(SYMMETRIC, 30, 200),
  ];
  const table = analyzePage(page(items)).blocks.find((b) => b.type === 'table-suspect')!;

  it('keeps the whole table in one block, with every cell in its column', () => {
    expect(table.rows!.map((r) => r.length)).toEqual(table.rows!.map(() => 11));
    expect(table.rows![1]).toEqual(['First', ...cols.map((_, c) => `0${c}.5`)]);
    expect(table.rows![2]).toEqual(['Second', '10.5', '11.5', '', '', '', '15.5', '16.5', '17.5', '18.5', '19.5']);
    expect(table.rows).toHaveLength(6);
  });

  it('uses headers set on their side', () => {
    expect(table.rows![0].slice(1)).toEqual(cols.map((_, c) => `Col${c}`));
    expect(analyzePage(page(items)).blocks.some((b) => b.type === 'margin-text')).toBe(false);
  });

  it('keeps two tables side by side apart', () => {
    const side = (x: number, n: number) => [
      ...[0, 1, 2, 3].flatMap((i) => [run(`r${n}${i}`, x, 100 + i * 12, 10, { width: 40 }), run(`${n}${i}.1`, x + 90, 100 + i * 12, 10, { width: 30 }), run(`${n}${i}.2`, x + 180, 100 + i * 12, 10, { width: 30 })]),
      run(`Table ${n}. A caption for this one column`, x, 164, 9, { width: 230 }),
    ];
    const l = analyzePage(page([...side(54, 1), ...side(317, 2), ...interleaved(SYMMETRIC, 30, 200)]));
    expect(l.blocks.filter((b) => b.type === 'table-suspect').map((b) => [b.side, b.rows!.length])).toEqual([['left', 4], ['right', 4]]);
  });
});

describe('equations', () => {
  const withEquation = (str: string, x: number, width: number) => {
    const items = interleaved(ASYMMETRIC, 24).filter((it) => !/^R1[0-2] /.test(it.str));
    return analyzePage(page([...items, run(str, x, 332, 10, { width })])).blocks;
  };

  it('flags a formula on a line of its own', () => {
    const b = withEquation('y = F(x, {W}) + x.   (1)', 340, 160).find((q) => q.type === 'equation')!;
    expect(b.text).toContain('y = F(x');
    expect(b.reason).toMatch(/plain characters/);
  });

  it('keeps the text around it apart', () => {
    const md = toMarkdown(compose(withEquation('E = mc', 380, 40)));
    expect(md).toMatch(/\n\nE = mc\n\n/);
  });

  it('keeps a fraction together and out of the next paragraph', () => {
    const items = interleaved(ASYMMETRIC, 24).filter((it) => !/^R1[0-2] /.test(it.str));
    const l = analyzePage(page([...items, run('a + b', 392, 326, 10), run('y =', 370, 332, 10), run('c', 402, 338, 10)]));
    expect(l.blocks.filter((b) => b.type === 'equation')).toHaveLength(1);
    expect(textOf(l)).toMatch(/\nR13 /);
  });

  it('leaves a sentence that mentions one alone', () => {
    expect(withEquation('where we set the value of n = 200 for every layer', 256, 300).some((b) => b.type === 'equation')).toBe(false);
  });
});

it('uses words from other pages to settle a line-end hyphen', () => {
  const body = (a: string, b: string) => {
    const items = interleaved(SYMMETRIC, 14);
    items[8] = run(a, 54, 248, 10, { width: 240 });
    items[10] = run(b, 54, 260, 10, { width: 240 });
    return items;
  };
  const pages = [page(body('results are reported for the cross-', 'talk case in the same way as they were')), page(body('all of the crosstalk was measured by hand', 'and then written down in the same table'), { pageNumber: 2 })];
  expect(markdown(pages)).toContain('for the crosstalk case');
});
