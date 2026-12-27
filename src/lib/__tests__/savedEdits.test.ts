import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { analyzeDocument, prepareDocument, type DocumentEdits } from '../document';
import { analyzePage } from '../layoutEngine';
import { LAYOUT_VERSION, fingerprintOf, loadEdits, saveEdits } from '../savedEdits';
import { ASYMMETRIC, SYMMETRIC, interleaved, line, page, run, tags } from './helpers';

function memory(limit = Infinity) {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (v.length > limit) throw new Error('QuotaExceededError');
      data.set(k, v);
    },
    removeItem: (k: string) => void data.delete(k),
  };
}
const edit = (text: string): DocumentEdits => ({ 'v2-1': { included: {}, text: { a: text } } });

describe('edits saved in the browser', () => {
  it('come back for the same file only', () => {
    const store = memory();
    expect(saveEdits('one', edit('x'), store)).toBe(true);
    expect(loadEdits('one', store)).toEqual(edit('x'));
    expect(loadEdits('two', store)).toEqual({});
  });

  it('are removed once cleared, leaving nothing behind', () => {
    const store = memory();
    saveEdits('one', edit('x'), store);
    saveEdits('one', {}, store);
    expect(store.data.size).toBe(0);
  });

  it('keep the fifty most recent files', () => {
    const store = memory();
    for (let i = 0; i < 60; i++) saveEdits(`f${i}`, edit(`${i}`), store);
    expect(loadEdits('f9', store)).toEqual({});
    expect(loadEdits('f10', store)).toEqual(edit('10'));
  });

  it('report a full or blocked store instead of failing', () => {
    expect(saveEdits('one', edit('x'), memory(5))).toBe(false);
    expect(saveEdits('one', edit('x'), null)).toBe(false);
    expect(loadEdits('one', null)).toEqual({});
  });

  it('ignore damaged data and other layout versions', () => {
    const store = memory();
    store.setItem('columnsnap-edits', '{oops');
    expect(loadEdits('one', store)).toEqual({});
    store.setItem('columnsnap-edits', JSON.stringify({ version: LAYOUT_VERSION + 1, documents: [['one', edit('x')]] }));
    expect(loadEdits('one', store)).toEqual({});
  });

  it('identify a file by its contents', async () => {
    const bytes = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;
    expect(await fingerprintOf(bytes('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(await fingerprintOf(bytes('abd'))).not.toBe(await fingerprintOf(bytes('abc')));
  });

  it('still fit the blocks: raise LAYOUT_VERSION when this fails, then update the hash', () => {
    const blocks = [SYMMETRIC, ASYMMETRIC].flatMap((c) => analyzePage(page(interleaved(c, 30))).blocks.map((b) => `${b.id}|${b.type}|${b.text}`));
    const hash = createHash('sha256').update(blocks.join('\n')).digest('hex').slice(0, 12);
    expect(`${LAYOUT_VERSION}:${hash}`).toMatchInlineSnapshot(`"1:0dd35554f7e6"`);
  });
});

describe('preparing a document in slices', () => {
  it('gives the same layouts, already cached', async () => {
    const pages = Array.from({ length: 6 }, (_, i) => page(interleaved(ASYMMETRIC, 20 + i), { pageNumber: i + 1 }));
    const again = structuredClone(pages);
    await prepareDocument(pages, 'v2', 0);
    const [prepared, direct] = [analyzeDocument(pages, 'v2'), analyzeDocument(again, 'v2')];
    expect(prepared).toEqual(direct);
    expect(analyzeDocument(pages, 'v2')[3]).toBe(prepared[3]);
  });
});

describe('a wide captioned table followed closely by two columns', () => {
  it('ends where the column text resumes', () => {
    const above = interleaved(SYMMETRIC, 14, 80);
    const caption = run('Table 1: Results that are wide enough to run across both of the columns here.', 54, 270);
    const cells = Array.from({ length: 5 }, (_, i) => [54, 180, 300, 420, 520].map((x, k) => run(k ? `${i}${k}.5` : `row${i}`, x, 286 + i * 13))).flat();
    const below = Array.from({ length: 14 }, (_, i) => [line(`L${50 + i}`, 54, 366 + i * 12, 241), line(`R${50 + i}`, 317, 366 + i * 12, 241)]).flat();
    const { blocks } = analyzePage(page([...above, caption, ...cells, ...below]));
    const table = blocks.filter((b) => b.type === 'table-suspect');
    expect(table).toHaveLength(1);
    expect(table[0].rows).toHaveLength(5);
    const after = tags(blocks.map((b) => b.text).join(' ')).filter((t) => Number(t.slice(1)) >= 50);
    expect(after).toEqual([...Array.from({ length: 14 }, (_, i) => `L${50 + i}`), ...Array.from({ length: 14 }, (_, i) => `R${50 + i}`)]);
  });
});
