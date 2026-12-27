import type { PageLayout } from '../lib/types';
import { toPlainText, type Entry } from '../lib/compose';

/** What a plain copy gives, beside the repaired text. */
export function DiffView({ layout, entries }: { layout: PageLayout; entries: Entry[] }) {
  const mixed = layout.rawLines.filter((l) => l.crossesGutter).length;
  if (layout.rawLines.length === 0) return <p className="p-4 text-zinc-600">There is no embedded text on this page to compare.</p>;
  const head = 'sticky top-0 z-[1] flex flex-wrap justify-between gap-x-3 border-b border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-medium';
  return (
    <div className="grid min-h-full grid-cols-2 divide-x divide-zinc-300">
      <div className="min-w-0">
        <div className={head}>
          <span>Raw copy-paste</span>
          <span className={mixed ? 'text-red-700' : 'text-zinc-600'}>
            {mixed ? `${mixed} line${mixed === 1 ? ' mixes' : 's mix'} both columns` : 'No line mixes both columns'}
          </span>
        </div>
        <ol className="py-2 font-mono text-[11px] leading-[1.55]">
          {layout.rawLines.map((l, i) => (
            <li key={i} dir="auto" className={`border-l-2 px-3 py-px break-words whitespace-pre-wrap ${l.crossesGutter ? 'border-red-500 bg-red-50' : 'border-transparent'}`}>
              {l.crossesGutter
                ? l.parts.map((p, j) => (
                    <span key={j} className={p.side === 'right' ? 'bg-red-200/80 text-red-950' : undefined}>
                      {p.text}
                    </span>
                  ))
                : l.parts.map((p) => p.text).join('') || ' '}
            </li>
          ))}
        </ol>
      </div>
      <div className="min-w-0">
        <div className={head}>
          <span>ColumnSnap ({layout.engine})</span>
        </div>
        <div className="space-y-2.5 py-2 font-mono text-[11px] leading-[1.55]">
          {entries.map((e, i) => (
            <p key={i} dir="auto" className={`border-l-2 px-3 break-words whitespace-pre-wrap ${layout.engine === 'v2' ? 'border-emerald-500' : 'border-zinc-300'} ${e.kind === 'heading' ? 'font-medium' : ''}`}>
              {toPlainText([e])}
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}
