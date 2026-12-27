import { makeLine, type Line, type Run } from './geometry';

/**
 * Lines in the order the file stores them, split wherever the text moves back up the page or
 * sideways. Used when the columns cannot be told apart, because the file's own order is then a
 * better guess than sorting by height.
 */
export function fileOrder(runs: Run[]): Line[][] {
  const lines: Line[] = [];
  let current: Run[] = [];
  for (const r of [...runs].sort((a, b) => a.index - b.index)) {
    const last = current[current.length - 1];
    const size = last ? Math.max(last.size, r.size) : 0;
    const joins = last && Math.abs(r.y - last.y) < (r.size < 0.82 * last.size || last.size < 0.82 * r.size ? 0.6 : 0.3) * size && r.x0 > last.x1 - size && r.x0 - last.x1 < 1.2 * size;
    if (last && !joins) {
      lines.push(makeLine(current));
      current = [];
    }
    current.push(r);
  }
  if (current.length > 0) lines.push(makeLine(current));

  const chunks: Line[][] = [];
  for (const l of lines) {
    const prev = chunks.at(-1)?.at(-1);
    if (!prev || l.baseline < prev.baseline - 0.5 * l.size || l.x0 > prev.x1 || l.x1 < prev.x0) chunks.push([l]);
    else chunks.at(-1)!.push(l);
  }
  return chunks;
}

/** The file writes one block of lines, then goes back up and writes another beside it. */
export function writesColumns(chunks: Line[][], body: number): boolean {
  const blocks = chunks.filter((c) => c.length >= 4);
  return blocks.some((b, i) =>
    blocks.slice(0, i).some((a) => {
      const beside = Math.min(...b.map((l) => l.x0)) >= Math.max(...a.map((l) => l.x1)) || Math.max(...b.map((l) => l.x1)) <= Math.min(...a.map((l) => l.x0));
      const shared = Math.min(a[a.length - 1].baseline, b[b.length - 1].baseline) - Math.max(a[0].baseline, b[0].baseline);
      return beside && shared > 3 * body;
    }),
  );
}
