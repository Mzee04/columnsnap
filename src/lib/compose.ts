import type { Block } from './types';
import { endsSentence, joinWrapped } from './text';

/** A unit of the final document. Blocks that continue one paragraph share an entry. */
export interface Entry {
  kind: 'heading' | 'paragraph' | 'table' | 'caption' | 'footnote' | 'equation';
  text: string;
  level?: number;
  list?: Block['list'];
  rows?: string[][];
  blockIds: string[];
}

export interface ComposeOptions {
  /** Prefix footnotes and tables with [Footnote] / [Table]. */
  markers?: boolean;
}

/**
 * Turns ordered blocks into document entries. A paragraph interrupted by the gutter, a page break,
 * a footnote or a table is stitched back together when its first part does not end a sentence.
 */
export function compose(blocks: Block[], vocabulary?: ReadonlySet<string>): Entry[] {
  const entries: Entry[] = [];
  let open: Entry | null = null;
  for (const b of blocks) {
    const blockIds = [b.id];
    if (b.type === 'table-suspect') entries.push({ kind: 'table', text: b.text, rows: b.rows, blockIds });
    else if (b.type === 'figure-caption') entries.push({ kind: 'caption', text: b.text, blockIds });
    else if (b.type === 'footnote') entries.push({ kind: 'footnote', text: b.text, blockIds });
    else if (b.type === 'equation') {
      entries.push({ kind: 'equation', text: b.text, blockIds });
      open = null;
    } else if (b.type === 'margin-text' || b.type === 'figure-text' || b.type === 'running-head') entries.push({ kind: 'paragraph', text: b.text, blockIds });
    else if (b.headingLevel) {
      entries.push({ kind: 'heading', level: b.headingLevel, text: b.text, blockIds });
      open = null;
    } else {
      const continues = open !== null && !b.list && b.type !== 'spanning' && !endsSentence(open.text) && (/^\p{Ll}/u.test(b.text) || b.mayContinue);
      if (open && continues) {
        open.text = joinWrapped(open.text, b.text, vocabulary).text;
        open.blockIds.push(b.id);
      } else {
        const entry: Entry = { kind: 'paragraph', text: b.text, list: b.list, blockIds };
        entries.push(entry);
        open = b.type === 'spanning' ? null : entry;
      }
    }
  }
  return entries;
}

/** Escapes only what would change the meaning of the text when the Markdown is rendered. */
const escapeInline = (s: string) => s.replace(/([*_`])(?=\S)/g, '\\$1').replace(/<(?=[a-z/!])/gi, '\\<');
const escapeLine = (s: string) => escapeInline(s).replace(/^(#{1,6}\s|>|[-+]\s)/, '\\$1').replace(/^(\d+)([.)]\s)/, '$1\\$2');

export function toMarkdown(entries: Entry[], { markers = true }: ComposeOptions = {}): string {
  return entries
    .map((e) => {
      if (e.kind === 'heading') return `${'#'.repeat(e.level ?? 2)} ${escapeInline(e.text)}`;
      if (e.kind === 'caption') return `*${escapeInline(e.text)}*`;
      if (e.kind === 'footnote') return markers ? `[Footnote] ${escapeInline(e.text)}` : escapeLine(e.text);
      if (e.kind === 'table' && e.rows) {
        const row = (cells: string[]) => `| ${cells.map((c) => escapeInline(c).replace(/\|/g, '\\|')).join(' | ')} |`;
        const [head, ...rest] = e.rows;
        const table = [row(head), row(head.map(() => '---')), ...rest.map(row)].join('\n');
        return markers ? `[Table]\n\n${table}` : table;
      }
      if (e.list === 'bullet') return `- ${escapeInline(e.text.replace(/^\S+\s+/, ''))}`;
      if (e.list === 'number') return escapeInline(e.text);
      return escapeLine(e.text);
    })
    .join('\n\n');
}

export function toPlainText(entries: Entry[], { markers = true }: ComposeOptions = {}): string {
  return entries
    .map((e) => {
      const tag = markers && e.kind === 'footnote' ? '[Footnote] ' : markers && e.kind === 'table' ? '[Table]\n' : '';
      return tag + (e.kind === 'table' && e.rows ? e.rows.map((r) => r.join('\t')).join('\n') : e.text);
    })
    .join('\n\n');
}
