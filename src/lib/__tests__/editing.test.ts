import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeDocument, documentBlocks, mergeRowUp } from '../document';
import { compose, toMarkdown } from '../compose';
import { record, redo, startHistory, undo } from '../history';
import { uniqueNames, zip } from '../zip';
import { SYMMETRIC, interleaved, page } from './helpers';

describe('corrections', () => {
  const layouts = analyzeDocument([page(interleaved(SYMMETRIC, 20))], 'v2');
  const [first] = layouts[0].blocks;

  it('replaces the text of a block, and drops a block emptied by hand', () => {
    const edited = documentBlocks(layouts, { 'v2-1': { included: {}, text: { [first.id]: 'Corrected.' } } });
    expect(toMarkdown(compose(edited))).toMatch(/^Corrected\./);
    expect(documentBlocks(layouts, { 'v2-1': { included: {}, text: { [first.id]: '  ' } } })).toHaveLength(layouts[0].blocks.length - 1);
  });

  it('keeps corrections made to one engine away from the other', () => {
    expect(documentBlocks(layouts, { 'v1-1': { included: {}, text: { [first.id]: 'Other' } } })[0].text).toBe(first.text);
  });

  it('uses corrected cells in the Markdown table', () => {
    const table = { ...first, type: 'table-suspect' as const, rows: [['a', 'b'], ['1', '2']] };
    const l = [{ ...layouts[0], blocks: [table] }];
    expect(toMarkdown(compose(documentBlocks(l, { 'v2-1': { included: {}, rows: { [first.id]: [['a', 'b'], ['1', '3']] } } })))).toContain('| 1 | 3 |');
  });

  it('merges a wrapped row into the one above', () => {
    const rows = [['Name', 'Note'], ['Pump', 'needs re-'], ['', 'placement soon'], ['Fan', 'ok']];
    expect(mergeRowUp(rows, 2)).toEqual([['Name', 'Note'], ['Pump', 'needs replacement soon'], ['Fan', 'ok']]);
    expect(mergeRowUp(rows, 0)).toBe(rows);
  });
});

describe('undo and redo', () => {
  it('steps back and forward, and forgets the redo after a new change', () => {
    const h = record(record(startHistory('a'), 'b'), 'c');
    expect(undo(h).present).toBe('b');
    expect(undo(undo(undo(h))).present).toBe('a');
    expect(redo(undo(h))).toEqual(h);
    expect(redo(record(undo(h), 'd')).present).toBe('d');
    expect(record(h, 'c')).toBe(h);
  });
});

describe('zip export', () => {
  it('writes an archive that a standard unzip accepts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'columnsnap-'));
    try {
      const file = join(dir, 'out.zip');
      writeFileSync(file, zip([{ name: 'one.md', text: '# One\n' }, { name: 'one.md', text: 'caf\u00E9 \u05E9\u05DC\u05D5\u05DD\n' }]));
      execFileSync('unzip', ['-q', file, '-d', dir]);
      expect(readFileSync(join(dir, 'one.md'), 'utf8')).toBe('# One\n');
      expect(readFileSync(join(dir, 'one (2).md'), 'utf8')).toBe('caf\u00E9 \u05E9\u05DC\u05D5\u05DD\n');
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it('never lets a file name point outside the archive', () => {
    expect(uniqueNames(['../a.md', 'A.md', 'a.md'])).toEqual(['__a.md', 'A.md', 'a (2).md']);
  });
});
