import { ArrowDown, ArrowUp, Pencil, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Block } from '../lib/types';
import { correctBlock, isCorrected, isIncluded, type PageEdit } from '../lib/document';
import { BLOCK_LABEL } from '../lib/labels';
import { BlockEditor } from './BlockEditor';

interface Props {
  blocks: Block[];
  edit?: PageEdit;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onInclude: (id: string, on: boolean) => void;
  onMove: (id: string, by: -1 | 1) => void;
  onReset: () => void;
  onText: (id: string, text: string) => void;
  onRows: (id: string, rows: string[][]) => void;
}

export function BlockInspector({ blocks, edit, selected, onSelect, onInclude, onMove, onReset, onText, onRows }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (selected) list.current?.querySelector(`[data-row="${selected}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selected]);
  if (blocks.length === 0) return <p className="p-4 text-zinc-600">No text blocks on this page.</p>;

  let n = 0;
  return (
    <div>
      <div className="flex min-h-10 items-center justify-between gap-3 border-b border-zinc-200 px-4 py-1.5 text-xs text-zinc-600">
        <span>Untick a block to leave it out, use the arrows to move it, or the pencil to correct it. Percentages rank what to check first. They are set by rule, not measured accuracy.</span>
        {edit && (
          <button type="button" className="btn h-7" onClick={onReset}>
            <RotateCcw className="size-3" aria-hidden="true" />
            Reset page
          </button>
        )}
      </div>
      <ol ref={list}>
        {blocks.map((original, i) => {
          const b = correctBlock(original, edit);
          const on = isIncluded(b, edit);
          if (on) n++;
          const pct = Math.round(b.confidence * 100);
          return (
            <li
              key={b.id}
              data-row={b.id}
              className={`border-b border-zinc-200 px-4 py-2 ${selected === b.id ? 'bg-zinc-100' : 'hover:bg-zinc-50'}`}
            >
              <div className="flex items-start gap-3">
              <input
                type="checkbox"
                className="mt-1 size-3.5 shrink-0 accent-zinc-900"
                aria-label={`Include block: ${b.text.slice(0, 40)}`}
                checked={on}
                onChange={(e) => onInclude(b.id, e.target.checked)}
              />
              <span className="w-5 shrink-0 text-right font-mono text-xs leading-5 text-zinc-500 tabular-nums">{on ? n : '–'}</span>
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onSelect(selected === b.id ? null : b.id)}>
                <span className="flex flex-wrap items-center gap-x-2.5 font-mono text-xs">
                  <span className={b.reason ? 'rounded-sm bg-amber-100 px-1 text-amber-900' : 'text-zinc-700'}>{BLOCK_LABEL[b.type]}</span>
                  <span className={pct < 80 ? 'text-amber-700' : 'text-zinc-500'}>{pct}%</span>
                  {isCorrected(b, edit) && <span className="text-emerald-700">edited</span>}
                </span>
                <span dir="auto" className={`mt-0.5 block ${selected === b.id ? '' : 'truncate'} ${on ? '' : 'text-zinc-500 line-through'}`}>{b.text}</span>
                {b.reason && <span className="mt-0.5 block text-xs leading-[1.45] text-amber-800">{b.reason}</span>}
              </button>
              <span className="flex shrink-0">
                <button type="button" className="icon-btn" aria-label={b.rows ? 'Edit table' : 'Edit text'} aria-expanded={editing === b.id} onClick={() => setEditing(editing === b.id ? null : b.id)}>
                  <Pencil className="size-3.5" />
                </button>
                <button type="button" className="icon-btn" aria-label="Move up" disabled={i === 0} onClick={() => onMove(b.id, -1)}>
                  <ArrowUp className="size-3.5" />
                </button>
                <button type="button" className="icon-btn" aria-label="Move down" disabled={i === blocks.length - 1} onClick={() => onMove(b.id, 1)}>
                  <ArrowDown className="size-3.5" />
                </button>
              </span>
              </div>
              {editing === b.id && (
                <div className="mt-2 mb-1 sm:pl-11">
                  <BlockEditor block={b} onText={(t) => onText(b.id, t)} onRows={(r) => onRows(b.id, r)} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
