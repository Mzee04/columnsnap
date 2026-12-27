import { useMemo, useState } from 'react';
import { toMarkdown, type Entry } from '../lib/compose';
import { Segmented } from './Segmented';

interface Props {
  entries: Entry[];
  markers: boolean;
  onMarkers: (on: boolean) => void;
}

const HEADING = ['text-xl leading-7 font-semibold', 'text-[15px] font-semibold', 'text-sm font-semibold', 'text-[13px] font-semibold'];

const Tag = ({ children }: { children: string }) => (
  <span className="mr-1.5 rounded-sm bg-amber-100 px-1 py-px font-mono text-[11px] text-amber-900">[{children}]</span>
);

function EntryView({ entry: e, markers }: { entry: Entry; markers: boolean }) {
  if (e.kind === 'heading') {
    const level = Math.min(4, e.level ?? 2);
    const Heading = `h${level + 1}` as 'h2' | 'h3' | 'h4' | 'h5';
    return <Heading dir="auto" className={`${HEADING[level - 1]} ${level > 1 ? 'pt-2' : ''}`}>{e.text}</Heading>;
  }
  if (e.kind === 'table' && e.rows) {
    const [head, ...rows] = e.rows;
    return (
      <div>
        {markers && <Tag>Table</Tag>}
        <div className="mt-1 overflow-x-auto">
          <table className="border-collapse text-[13px]">
            <thead>
              <tr>{head.map((c, i) => <th key={i} dir="auto" className="border border-zinc-300 bg-zinc-50 px-2.5 py-1 text-left font-medium">{c}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>{r.map((c, j) => <td key={j} dir="auto" className="border border-zinc-300 px-2.5 py-1">{c}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }
  if (e.kind === 'caption') return <p dir="auto" className="text-zinc-600 italic">{e.text}</p>;
  if (e.kind === 'footnote') {
    return (
      <p className="text-xs text-zinc-600">
        {markers && <Tag>Footnote</Tag>}
        {e.text}
      </p>
    );
  }
  if (e.kind === 'equation') return <p dir="ltr" className="pl-6 font-mono text-[13px]">{e.text}</p>;
  return <p dir="auto">{e.text}</p>;
}

export function CleanOutput({ entries, markers, onMarkers }: Props) {
  const [view, setView] = useState<'formatted' | 'source'>('formatted');
  const source = useMemo(() => (view === 'source' ? toMarkdown(entries, { markers }) : ''), [view, entries, markers]);
  return (
    <div className="px-4 py-3">
      <div className="mb-3 flex items-center justify-between gap-3">
        <Segmented
          label="Output view"
          value={view}
          onChange={setView}
          options={[
            { value: 'formatted', label: 'Formatted' },
            { value: 'source', label: 'Markdown' },
          ]}
        />
        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-zinc-700">
          <input type="checkbox" className="size-3.5 accent-zinc-900" checked={markers} onChange={(e) => onMarkers(e.target.checked)} />
          Mark [Footnote] and [Table]
        </label>
      </div>
      {view === 'source' ? (
        <pre className="max-w-[80ch] font-mono text-xs leading-5 break-words whitespace-pre-wrap">{source}</pre>
      ) : (
        <article className="max-w-[72ch] space-y-3 pb-6 text-sm leading-6">
          {entries.map((e, i) => (
            <EntryView key={`${e.blockIds[0]}-${i}`} entry={e} markers={markers} />
          ))}
        </article>
      )}
    </div>
  );
}
