import { Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Block } from '../lib/types';
import { mergeRowUp } from '../lib/document';

interface Props {
  /** The block with any corrections already applied. */
  block: Block;
  onText: (text: string) => void;
  onRows: (rows: string[][]) => void;
}

/** Commits when the field is left, so one correction is one step to undo. Escape puts the old text back. */
function useDraft(value: string, commit: (v: string) => void) {
  const [draft, setDraft] = useState<string | null>(null);
  const save = () => {
    if (draft !== null && draft !== value) commit(draft);
  };
  // Closing the editor or turning the page can remove the field without a blur event.
  const pending = useRef(save);
  useEffect(() => {
    pending.current = save;
  });
  useEffect(() => () => pending.current(), []);
  return {
    value: draft ?? value,
    onChange: (e: { target: { value: string } }) => setDraft(e.target.value),
    onBlur: () => {
      save();
      setDraft(null);
    },
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setDraft(null);
    },
  };
}

function CellInput({ value, label, onCommit }: { value: string; label: string; onCommit: (v: string) => void }) {
  const draft = useDraft(value, onCommit);
  return (
    <input
      type="text"
      dir="auto"
      aria-label={label}
      className="w-full min-w-20 bg-transparent px-1.5 py-1 text-xs"
      {...draft}
      onKeyDown={(e) => {
        draft.onKeyDown(e);
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
    />
  );
}

function TextEditor({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const draft = useDraft(value, onCommit);
  return (
    <textarea
      dir="auto"
      aria-label="Block text"
      className="field-sizing-content max-h-80 min-h-16 w-full resize-y rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-[13px] leading-5"
      rows={4}
      {...draft}
    />
  );
}

export function BlockEditor({ block, onText, onRows }: Props) {
  const { rows } = block;
  if (!rows) return <TextEditor value={block.text} onCommit={onText} />;
  return (
    <div className="overflow-x-auto">
      <table className="border-collapse">
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, k) => (
                <td key={k} className="border border-zinc-300 bg-white p-0">
                  <CellInput value={c} label={`Row ${i + 1}, column ${k + 1}`} onCommit={(v) => onRows(rows.map((q, j) => (j === i ? q.map((d, m) => (m === k ? v : d)) : q)))} />
                </td>
              ))}
              <td className="pl-1.5 whitespace-nowrap">
                <button type="button" className="btn h-6 px-1.5 text-[11px]" disabled={i === 0} aria-label={`Merge row ${i + 1} into the row above`} title="For a cell whose text wrapped onto a second line" onClick={() => onRows(mergeRowUp(rows, i))}>
                  Merge up
                </button>
                <button type="button" className="icon-btn align-middle" disabled={rows.length === 1} aria-label={`Delete row ${i + 1}`} onClick={() => onRows(rows.filter((_, j) => j !== i))}>
                  <Trash2 className="size-3.5" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
