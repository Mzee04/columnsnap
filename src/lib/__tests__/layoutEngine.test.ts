import { describe, expect, it } from 'vitest';
import type { PageLayout } from '../types';
import { analyzePage, countJumps, documentGutter } from '../layoutEngine';
import { compose, toMarkdown, toPlainText } from '../compose';
import { joinWrapped } from '../text';
import { ASYMMETRIC, H, SYMMETRIC, W, expectedOrder, interleaved, intoWords, line, page, run, tags } from './helpers';

const textOf = (l: PageLayout) => l.blocks.map((b) => b.text).join('\n');

describe('gutter detection', () => {
  it('finds a centred gutter and reads the left column first', () => {
    const l = analyzePage(page(interleaved(SYMMETRIC, 20)));
    expect(l.layout).toBe('two-column');
    expect(l.gutter!.x0).toBeCloseTo(294, 0);
    expect(l.gutter!.x1).toBeCloseTo(317, 0);
    expect(tags(textOf(l))).toEqual(expectedOrder(20));
  });

  it('finds an off-centre 38/62 gutter instead of assuming the midpoint', () => {
    const l = analyzePage(page(interleaved(ASYMMETRIC, 20)));
    expect(l.gutter!.center / W).toBeGreaterThan(0.38);
    expect(l.gutter!.center / W).toBeLessThan(0.42);
    expect(tags(textOf(l))).toEqual(expectedOrder(20));
  });

  it('builds a 100-bin histogram whose valley is the gutter', () => {
    const l = analyzePage(page(interleaved(SYMMETRIC, 20)));
    expect(l.histogram).toHaveLength(100);
    expect(l.histogram[50]).toBe(0);
    expect(l.histogram[25]).toBeGreaterThan(15);
  });

  it('works when every word is its own run and the columns sit on different baselines', () => {
    for (const offset of [0, 1.5, 3, 5, 6.5]) {
      const l = analyzePage(page(intoWords(interleaved(SYMMETRIC, 24, 200, 12, offset))));
      expect(tags(textOf(l)), `offset ${offset}`).toEqual(expectedOrder(24));
    }
  });

  it('accepts a narrow 12 pt gutter', () => {
    const l = analyzePage(page(intoWords(interleaved({ left: [54, 246], right: [312, 246] }, 24))));
    expect(l.layout).toBe('two-column');
    expect(tags(textOf(l))).toEqual(expectedOrder(24));
  });

  it('leaves a single-column page alone', () => {
    const l = analyzePage(page(Array.from({ length: 30 }, (_, i) => line(`L${i}`, 72, 100 + i * 12, 460))));
    expect(l.layout).toBe('one-column');
    expect(l.gutterJumpsFixed).toBe(0);
    expect(tags(textOf(l))).toEqual(expectedOrder(30).slice(0, 30));
  });

  it('does not mistake a table on a single-column page for two columns', () => {
    const prose = Array.from({ length: 12 }, (_, i) => line(`L${i}`, 72, 100 + i * 12, 460));
    const cells = Array.from({ length: 14 }, (_, i) => [run(`item ${i}`, 80, 270 + i * 14), run('12.5', 400, 270 + i * 14)]).flat();
    expect(analyzePage(page([...prose, ...cells])).layout).toBe('one-column');
  });

  it('uses the gutter of other pages when a page is too sparse to show its own', () => {
    const full = analyzePage(page(interleaved(SYMMETRIC, 20)));
    const hint = documentGutter([full, full]);
    const sparse = page([...Array.from({ length: 12 }, (_, i) => line(`L${i}`, 54, 80 + i * 12, 241)), line('R0', 317, 80, 241), line('R1', 317, 92, 241)]);
    expect(analyzePage(sparse).layout).toBe('one-column');
    const l = analyzePage(sparse, { gutterHint: hint });
    expect(l.layout).toBe('two-column');
    expect(tags(textOf(l)).slice(-3)).toEqual(['L11', 'R0', 'R1']);
  });
});

describe('spanning blocks', () => {
  const title = 'Recovering Reading Order in Two Columns';
  const titled = [
    run(title, 120, 80, 20, { width: 372 }),
    line('ABS0', 74, 130, 464),
    line('ABS1', 74, 142, 464),
    run('short last line of the abstract.', 74, 154),
    ...interleaved(SYMMETRIC, 20, 190),
  ];

  it('keeps the title and abstract whole and ahead of the columns', () => {
    const l = analyzePage(page(titled));
    expect(l.blocks[0]).toMatchObject({ text: title, headingLevel: 1, type: 'spanning' });
    expect(l.blocks[1].text).toMatch(/^ABS0.*ABS1.*short last line of the abstract\.$/);
    expect(l.blocks[1].side).toBe('span');
    expect(tags(textOf(l))).toEqual(expectedOrder(20));
  });

  it('keeps them whole when the text arrives word by word', () => {
    const l = analyzePage(page(intoWords(titled)));
    expect(l.blocks[0].text).toBe(title);
    expect(l.blocks[1].text).toMatch(/^ABS0.*short last line of the abstract\.$/);
    expect(tags(textOf(l))).toEqual(expectedOrder(20));
  });

  it('reads the columns above a full-width banner before the columns below it', () => {
    const below = interleaved(SYMMETRIC, 8, 340).map((it) => ({ ...it, str: it.str.replace(/^([LR])(\d+)/, '$19$2') }));
    const l = analyzePage(page([...interleaved(SYMMETRIC, 8), line('BANNER', 54, 318, 504), ...below]));
    const order = textOf(l).match(/\b(?:[LR]\d+|BANNER)\b/g)!;
    expect(order.indexOf('BANNER')).toBe(16);
    expect(order.slice(17, 19)).toEqual(['L90', 'L91']);
  });

  it('explains why a spanning block was flagged', () => {
    expect(analyzePage(page(titled)).blocks[0].reason).toContain('crosses the gutter');
  });
});

describe('IEEE-style first page', () => {
  it('handles a running head, three author columns, a drop cap and offset baselines together', () => {
    const cols = { left: [49, 251], right: [312, 251] } as const;
    const authors = ['First Author', 'Second Author', 'Third Author'].flatMap((name, c) => [
      run(name, [90, 270, 450][c], 130, 11),
      run('Some Institute', [90, 272, 450][c], 143, 10),
    ]);
    const body = interleaved({ left: [...cols.left], right: [...cols.right] }, 30, 200, 11.5, 2.2);
    body[0] = run('HIS paper opens with a drop cap and small', 74, 200, 10, { width: 225 });
    body[2] = line('L1', 74, 211.5, 225);
    const l = analyzePage(page(intoWords([
      run('JOURNAL OF LAYOUT TESTS, VOL. 1', 49, 40, 7), run('1', 559, 40, 7),
      run('A Title Set Across Both Columns', 100, 90, 24, { width: 412 }),
      ...authors, run('T', 49, 211.5, 26, { width: 20 }), ...body,
    ])));
    expect(l.gutter!.x1).toBeCloseTo(312, 0);
    const text = textOf(l);
    expect(text).toContain('A Title Set Across Both Columns');
    expect(text).toContain('First Author Second Author Third Author');
    expect(text).toMatch(/THIS paper opens/);
    expect(tags(text)).toEqual(expectedOrder(30).slice(1));
  });
});

describe('layouts that failed on real papers', () => {
  it('reads a two-column reference list, where most lines are indented under their number', () => {
    const cols = [54, 317].flatMap((x, c) =>
      Array.from({ length: 12 }, (_, i) => {
        const tag = `${c ? 'R' : 'L'}${i}`;
        const y = 80 + i * 30;
        return [line(`[${c * 12 + i + 1}] ${tag}`, x, y, 235, 8), line('more', x + 18, y + 9, 217, 8), run('In CVPR, 2015.', x + 18, y + 18, 8)];
      }).flat(),
    );
    const l = analyzePage(page(cols));
    expect(l.gutter!.x1).toBeCloseTo(317, 0);
    expect(tags(textOf(l))).toEqual(expectedOrder(12));
    expect(l.blocks).toHaveLength(24);
  });

  it('keeps the gutter when half of a column wraps around a photo', () => {
    const items = interleaved(SYMMETRIC, 40, 80).map((it) => (/^R(?:[12]\d|3[0-4])\b/.test(it.str) ? line(it.str.split(' ')[0], 395, it.y, 163) : it));
    expect(tags(textOf(analyzePage(page(items))))).toEqual(expectedOrder(40));
  });

  it('does not take a sentence that wraps onto "Fig. 4." for a caption', () => {
    const items = interleaved(SYMMETRIC, 14);
    items[8] = run('We have three major observations from Table 2 and', 54, 248, 10, { width: 240 });
    items[10] = run('Fig. 4. First, the situation is reversed with it', 54, 260, 10, { width: 240 });
    const l = analyzePage(page(items));
    expect(l.blocks.some((b) => b.type === 'figure-caption')).toBe(false);
    expect(textOf(l)).toContain('from Table 2 and Fig. 4. First');
  });

  it('folds the labels inside a figure into one block that is left out by default', () => {
    const items = interleaved(SYMMETRIC, 20).filter((it) => !/^L[0-5]\b/.test(it.str));
    items.push(run('weight layer', 120, 200, 7), run('relu', 150, 218, 7), run('0 10 20 30', 100, 236, 7), run('Figure 2. A building block.', 54, 256));
    const l = analyzePage(page(items));
    expect(l.blocks[0]).toMatchObject({ type: 'figure-text', includedByDefault: false, text: 'weight layer relu 0 10 20 30' });
    expect(l.blocks[1].type).toBe('figure-caption');
    expect(tags(textOf(l))[0]).toBe('L6');
  });

  it('keeps an author row between full-width lines together', () => {
    const l = analyzePage(page([
      run('A Title Set Across Both Columns', 100, 80, 20, { width: 412 }),
      run('First Author', 90, 110, 12), run('Second Author', 200, 110, 12), run('Third Author', 340, 110, 12), run('Fourth Author', 460, 110, 12),
      run('One Institute For All Of Them', 220, 126, 12, { width: 172 }),
      ...interleaved(SYMMETRIC, 20, 170),
    ]));
    expect(l.blocks[1].side).toBe('span');
    expect(l.blocks[1].headingLevel).toBeUndefined();
    expect(l.blocks[1].text).toMatch(/^First Author Second Author Third Author Fourth Author/);
  });

  it('keeps a margin stamp and a rotated axis label as separate blocks', () => {
    const l = analyzePage(page([...interleaved(SYMMETRIC, 20), run('arXiv stamp', 30, 500, 18, { rotated: true }), run('error (%)', 330, 300, 6, { rotated: true })]));
    expect(l.blocks.filter((b) => b.type === 'margin-text').map((b) => b.text)).toEqual(['arXiv stamp', 'error (%)']);
  });

  it('flags leftover table cells that are mostly numbers', () => {
    const items = interleaved(SYMMETRIC, 14);
    items[27] = run('89.5 53.6 46.6 0.7 60.5 22.5 53.0', 317, 380);
    const last = analyzePage(page(items)).blocks.at(-1)!;
    expect(last.reason).toMatch(/^Mostly numbers/);
  });
});

describe('paragraphs and hyphenation', () => {
  it('removes a soft hyphen at a line break', () => {
    expect(joinWrapped('the recon-', 'struction works')).toEqual({ text: 'the reconstruction works', repaired: 'reconstruction' });
    expect(joinWrapped('the recon\u00AD', 'struction works').repaired).toBe('reconstruction');
  });

  it.each([
    ['a two-', 'column page', 'a two-column page'],
    ['a state-of-the-', 'art result', 'a state-of-the-art result'],
    ['a graph-', 'based method', 'a graph-based method'],
    ['the Barr-', 'Smith test', 'the Barr-Smith test'],
    ['with GPT-', '4 as judge', 'with GPT-4 as judge'],
    ['a fully-', 'connected layer', 'a fully-connected layer'],
    ['the x-', 'axis', 'the x-axis'],
  ])('keeps the hyphen in "%s" + "%s"', (a, b, expected) => {
    expect(joinWrapped(a, b)).toEqual({ text: expected });
  });

  it('lets the rest of the page settle an ambiguous case', () => {
    expect(joinWrapped('pre-', 'trained', new Set(['pre-trained'])).text).toBe('pre-trained');
    expect(joinWrapped('pre-', 'trained', new Set(['pretrained'])).text).toBe('pretrained');
  });

  it('repairs a word inside a column and counts it', () => {
    const items = interleaved(SYMMETRIC, 12);
    items[4] = run('the text shows a clear and full recon-', 54, 224, 10, { width: 240 });
    items[6] = run('struction of the page as it was meant to be', 54, 236, 10, { width: 240 });
    const l = analyzePage(page(items));
    expect(textOf(l)).toContain('full reconstruction of the page');
    expect(l.dehyphenatedCount).toBe(1);
  });

  it('stitches a paragraph that continues across the gutter', () => {
    const items = interleaved(SYMMETRIC, 12);
    items[22] = run('and the last line of the column has a para-', 54, 332, 10, { width: 240 });
    items[1] = run('graph that goes on in the second column', 317, 200, 10, { width: 240 });
    const md = toMarkdown(compose(analyzePage(page(items)).blocks));
    expect(md).toContain('has a paragraph that goes on');
  });

  it('starts a new paragraph at a first-line indent', () => {
    const items = interleaved(SYMMETRIC, 12);
    items[10] = line('L5', 66, 260, 229);
    const left = analyzePage(page(items)).blocks.filter((b) => b.side === 'left');
    expect(left).toHaveLength(2);
    expect(left[1].text).toMatch(/^L5/);
  });

  it('attaches superscripts to their line and drop caps to their word', () => {
    const items = interleaved(SYMMETRIC, 14);
    items[0] = run('HIS paper has a drop cap in its first line', 80, 200, 10, { width: 214 });
    items[2] = line('L1', 80, 212, 214);
    items.push(run('T', 54, 212, 26, { width: 24 }));
    items.push(run('7', 295, 220, 6, { width: 3 }));
    const l = analyzePage(page(items));
    expect(l.blocks[0].text).toMatch(/^THIS paper/);
    expect(textOf(l)).toMatch(/L2 .*7 L3/);
  });
});

describe('low-confidence flags', () => {
  const by = (l: PageLayout, type: string) => l.blocks.filter((b) => b.type === type);

  it('flags a full-width table and keeps its rows', () => {
    const rows = [['Model', 'Size', 'Speed', 'Score'], ['Small', '12', '4.1', '71'], ['Large', '96', '1.3', '84']];
    const cells = rows.flatMap((r, i) => r.map((t, c) => run(t, [60, 200, 330, 470][c], 350 + i * 15)));
    const l = analyzePage(page([...interleaved(SYMMETRIC, 10), run('Table 1: Model comparison', 54, 332), ...cells, ...interleaved(SYMMETRIC, 10, 420)]));
    const [table] = by(l, 'table-suspect');
    expect(table.rows).toEqual(rows);
    expect(table.side).toBe('span');
    expect(table.reason).toMatch(/aligned gaps across 4 columns/);
    expect(l.blocks[l.blocks.indexOf(table) - 1].type).toBe('figure-caption');
    expect(toMarkdown(compose(l.blocks))).toContain('| Small | 12 | 4.1 | 71 |');
  });

  it('flags a table inside one column without disturbing the other column', () => {
    const items = interleaved(SYMMETRIC, 20).filter((it) => !/^R(8|9|10|11)\b/.test(it.str));
    const cells = [8, 9, 10, 11].flatMap((i) => ['a', '12', '34'].map((t, c) => run(t + i, 322 + c * 80, 200 + i * 12)));
    const l = analyzePage(page([...items, ...cells]));
    expect(by(l, 'table-suspect')).toHaveLength(1);
    expect(by(l, 'table-suspect')[0].side).toBe('right');
    expect(tags(textOf(l)).slice(0, 20)).toEqual(expectedOrder(20).slice(0, 20));
  });

  it('flags small type at the foot of the page and moves it after the columns', () => {
    const l = analyzePage(page([...interleaved(SYMMETRIC, 20), line('NOTE', 54, 0.9 * H, 200, 7.5)]));
    const note = l.blocks[l.blocks.length - 1];
    expect(note.type).toBe('footnote');
    expect(note.reason).toContain('75%');
    expect(toPlainText(compose(l.blocks))).toMatch(/\[Footnote\] NOTE/);
  });

  it('does not flag small type higher up as a footnote', () => {
    const l = analyzePage(page([...interleaved(SYMMETRIC, 20), line('NOTE', 54, 500, 200, 7.5)]));
    expect(by(l, 'footnote')).toHaveLength(0);
  });

  it('flags captions, but not sentences that merely mention a figure', () => {
    const items = interleaved(SYMMETRIC, 20);
    items[20] = run('Fig. 3: A caption in the left column', 54, 320);
    items[25] = run('Figure 2 shows that the trend holds for all', 317, 344, 10, { width: 240 });
    const captions = by(analyzePage(page(items)), 'figure-caption');
    expect(captions).toHaveLength(1);
    expect(captions[0].text).toMatch(/^Fig\. 3/);
  });

  it('leaves page numbers and rotated margin stamps out by default', () => {
    const l = analyzePage(page([...interleaved(SYMMETRIC, 20), run('7', 303, 760), run('arXiv stamp', 20, 500, 18, { rotated: true })]));
    const skipped = l.blocks.filter((b) => !b.includedByDefault);
    expect(skipped.map((b) => b.type)).toEqual(['footnote', 'margin-text']);
    expect(skipped.every((b) => b.reason)).toBe(true);
  });
});

describe('scanned pages', () => {
  it('reports an image-only page and returns no text', () => {
    const l = analyzePage(page([], { hasImages: true }));
    expect(l).toMatchObject({ layout: 'scanned', glyphCount: 0, blocks: [], rawText: '' });
  });

  it('treats a stray glyph or two on an image as scanned', () => {
    expect(analyzePage(page([run('p. 4', 300, 760)], { hasImages: true })).layout).toBe('scanned');
  });

  it('tells a blank page apart from a scan', () => {
    expect(analyzePage(page([], { hasImages: false })).layout).toBe('empty');
  });
});

describe('v1 midpoint split compared with v2', () => {
  it('cuts asymmetric columns in half where v2 keeps them', () => {
    const input = page(interleaved(ASYMMETRIC, 20));
    const v1 = analyzePage(input, { engine: 'v1' });
    const v2 = analyzePage(input);
    expect(v1.slicedLines).toBe(20);
    expect(v2.slicedLines).toBe(0);
    const whole = input.items[1].str;
    expect(textOf(v2)).toContain(whole);
    expect(textOf(v1)).not.toContain(whole);
  });

  it('slices a spanning title even when the columns are symmetric', () => {
    const title = 'One Title Across Both Columns';
    const input = page([run(title, 130, 80, 20, { width: 352 }), ...interleaved(SYMMETRIC, 20, 140)]);
    expect(textOf(analyzePage(input))).toContain(title);
    expect(textOf(analyzePage(input, { engine: 'v1' }))).not.toContain(title);
  });

  it('agrees with v2 on the one layout it was made for', () => {
    const input = page(interleaved(SYMMETRIC, 20));
    expect(tags(textOf(analyzePage(input, { engine: 'v1' })))).toEqual(tags(textOf(analyzePage(input))));
  });
});

describe('scramble metrics', () => {
  it('counts moves between columns, ignoring full-width blocks', () => {
    expect(countJumps(['left', 'right', 'left', 'span', 'right', 'right'])).toBe(2);
  });

  it('counts the jumps removed, less the one a correct reading needs', () => {
    const l = analyzePage(page(interleaved(SYMMETRIC, 20)));
    expect(l.rawGutterJumps).toBe(39);
    expect(l.gutterJumpsFixed).toBe(38);
    expect(l.rawLines[0].crossesGutter).toBe(true);
    expect(l.rawText.split('\n')[0]).toMatch(/^L0.*R0/);
  });

  it('claims nothing when the file already stores the columns in order', () => {
    const items = interleaved(SYMMETRIC, 20);
    const l = analyzePage(page([...items.filter((_, i) => i % 2 === 0), ...items.filter((_, i) => i % 2 === 1)]));
    expect(l.gutterJumpsFixed).toBe(0);
  });
});
