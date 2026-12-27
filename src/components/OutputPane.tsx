import { Check, Copy, Download, Redo2, TriangleAlert, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Block, EngineMode, PageLayout } from '../lib/types';
import type { PageEdit } from '../lib/document';
import { toMarkdown, toPlainText, type Entry } from '../lib/compose';
import { saveAs } from '../lib/download';
import { LAYOUT_LABEL, scannedMessage } from '../lib/labels';
import { BlockInspector } from './BlockInspector';
import { CleanOutput } from './CleanOutput';
import { DiffView } from './DiffView';
import { Segmented } from './Segmented';

export type Tab = 'clean' | 'diff' | 'blocks';
export type Scope = 'page' | 'all';

interface Props {
  layout: PageLayout;
  layouts: PageLayout[];
  pageCount: number;
  engine: EngineMode;
  blocks: Block[];
  edit?: PageEdit;
  /** Output for the chosen scope. */
  entries: Entry[];
  /** Output for the current page only, used by the comparison. */
  pageEntries: Entry[];
  baseName: string;
  tab: Tab;
  scope: Scope;
  selected: string | null;
  onTab: (t: Tab) => void;
  onScope: (s: Scope) => void;
  onEngine: (e: EngineMode) => void;
  onSelect: (id: string | null) => void;
  onInclude: (id: string, on: boolean) => void;
  onMove: (id: string, by: -1 | 1) => void;
  onReset: () => void;
  onText: (id: string, text: string) => void;
  onRows: (id: string, rows: string[][]) => void;
  markers: boolean;
  onMarkers: (on: boolean) => void;
  /** Reading was stopped before the last page. */
  stopped: boolean;
  onStop: () => void;
  onResume: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  /** Whether there are edits and where they are kept, or null without any. */
  editStatus: string | null;
  onClearEdits: () => void;
  /** The reader asked to look at a block on the page. */
  onReview: () => void;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Clipboard API is unavailable on plain http and in some embedded views.
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}

function Stat({ label, value, note, tone = '' }: { label: string; value: ReactNode; note?: ReactNode; tone?: string }) {
  return (
    <div className="min-w-0 px-3 py-2">
      <dt className="text-[11px] leading-4 text-zinc-600">{label}</dt>
      <dd className={`font-mono text-[17px] leading-6 font-medium tabular-nums ${tone}`}>{value}</dd>
      {note && <dd className="text-[11px] leading-4 text-zinc-500">{note}</dd>}
    </div>
  );
}

function Notice({ tone, children }: { tone: 'amber' | 'red'; children: ReactNode }) {
  const color = tone === 'amber' ? 'border-amber-300 bg-amber-50 text-amber-950' : 'border-red-200 bg-red-50 text-red-900';
  return (
    <div role="status" className={`flex items-start gap-2 border-b px-4 py-2.5 ${color}`}>
      <TriangleAlert className={`mt-0.5 size-4 shrink-0 ${tone === 'amber' ? 'text-amber-600' : 'text-red-600'}`} aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

export function OutputPane(p: Props) {
  const { layout, layouts, pageCount, engine, entries, tab, scope, markers, stopped } = p;
  const [copied, setCopied] = useState<'md' | 'txt' | 'failed' | null>(null);
  const timer = useRef<number>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const loading = layouts.length < pageCount;
  const empty = entries.length === 0;
  const unreadable = layout.layout === 'scanned' || layout.layout === 'empty';
  const flags = p.blocks.filter((b) => b.reason);
  const flagged = flags.length;
  const nextFlag = () => {
    p.onReview();
    p.onSelect(flags[(flags.findIndex((b) => b.id === p.selected) + 1) % flagged].id);
  };
  const skipped = scope === 'all' ? layouts.filter((l) => l.layout === 'scanned').map((l) => l.pageNumber) : [];

  const copy = async (kind: 'md' | 'txt') => {
    const ok = await copyText(kind === 'md' ? toMarkdown(entries, { markers }) : toPlainText(entries, { markers }));
    setCopied(ok ? kind : 'failed');
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(null), 1800);
  };
  const download = () => {
    saveAs(`${toMarkdown(entries, { markers })}\n`, 'text/markdown;charset=utf-8', `${p.baseName}${scope === 'page' && pageCount > 1 ? `-p${layout.pageNumber}` : ''}.md`);
  };

  const tabs: [Tab, string][] = [
    ['clean', 'Clean Output'],
    ['diff', 'Raw vs Clean Diff'],
    ['blocks', 'Block Inspector'],
  ];

  const onTabKey = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    const next = tabs[(tabs.findIndex(([id]) => id === tab) + step + tabs.length) % tabs.length][0];
    p.onTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  };

  return (
    <section className="flex min-h-0 min-w-0 flex-col bg-white" aria-label="Output">
      <div className="flex flex-wrap items-center gap-2 border-b border-zinc-300 px-4 py-2.5">
        <button
          type="button"
          disabled={empty}
          onClick={() => copy('md')}
          className="inline-flex h-9 min-w-44 items-center justify-center gap-2 rounded-md bg-zinc-900 px-3 text-[13px] font-medium text-white hover:bg-zinc-700 disabled:bg-zinc-300"
        >
          {copied === 'md' ? <Check className="size-4 text-emerald-400" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
          {copied === 'md' ? 'Copied!' : 'Copy Clean Markdown'}
        </button>
        <button type="button" className="btn h-9 min-w-28 justify-center" disabled={empty} onClick={() => copy('txt')}>
          {copied === 'txt' ? 'Copied!' : 'Copy Plain Text'}
        </button>
        <button type="button" className="btn h-9" disabled={empty} onClick={download}>
          <Download className="size-3.5" aria-hidden="true" />
          Download .md
        </button>
        {pageCount > 1 && (
          <Segmented
            label="Pages to export"
            value={scope}
            onChange={p.onScope}
            options={[
              { value: 'page', label: 'This page' },
              { value: 'all', label: !loading ? 'All pages' : stopped ? `First ${layouts.length}` : `Reading ${layouts.length}/${pageCount}`, disabled: loading && !stopped },
            ]}
          />
        )}
        {loading && (
          <button type="button" className="btn h-9" onClick={stopped ? p.onResume : p.onStop}>
            {stopped ? 'Continue reading' : 'Stop reading'}
          </button>
        )}
        <span className="flex">
          <button type="button" className="icon-btn" aria-label="Undo" title="Undo" disabled={!p.canUndo} onClick={p.onUndo}>
            <Undo2 className="size-4" />
          </button>
          <button type="button" className="icon-btn" aria-label="Redo" title="Redo" disabled={!p.canRedo} onClick={p.onRedo}>
            <Redo2 className="size-4" />
          </button>
        </span>
        <span className="sr-only" aria-live="polite">{copied && copied !== 'failed' ? 'Copied to clipboard' : ''}</span>
        {copied === 'failed' && <span className="text-xs text-red-700">The browser blocked copying. Use Download instead.</span>}
      </div>

      {p.editStatus && (
        <p role="status" className="flex items-center gap-3 border-b border-zinc-300 bg-emerald-50 px-4 py-1.5 text-xs text-emerald-900">
          <span className="flex-1">{p.editStatus}</span>
          <button type="button" className="underline underline-offset-2 hover:text-zinc-950" title="Removes every edit to this document. You can undo it." onClick={p.onClearEdits}>
            Clear all edits
          </button>
        </p>
      )}

      <dl className="grid grid-cols-2 divide-x divide-zinc-200 border-b border-zinc-300 sm:grid-cols-4">
        {engine === 'v1' ? (
          <Stat label="Lines Cut in Half" value={layout.slicedLines} tone={layout.slicedLines ? 'text-red-600' : ''} />
        ) : (
          <Stat
            label="Gutter Jumps Fixed"
            value={layout.gutterJumpsFixed}
            tone={layout.gutterJumpsFixed ? 'text-emerald-700' : ''}
            note={(layout.gutter || layout.layout === 'multi-column') && layout.gutterJumpsFixed === 0 ? 'File order was already right' : undefined}
          />
        )}
        <Stat label="De-hyphenated Words" value={layout.dehyphenatedCount} />
        <Stat label="Flagged Blocks" value={flagged}
          tone={flagged ? 'text-amber-700' : ''}
          note={
            flagged > 0 && (
              <button type="button" className="underline underline-offset-2 hover:text-zinc-950" onClick={nextFlag}>
                Show next
              </button>
            )
          }
        />
        <Stat label="Detected Layout" value={LAYOUT_LABEL[layout.layout]} tone={layout.layout === 'scanned' ? 'text-amber-700' : ''} />
      </dl>

      <div className="flex items-end gap-1 border-b border-zinc-300 px-3 pt-1.5" role="tablist" aria-label="Output views">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-selected={tab === id}
            aria-controls="output-panel"
            tabIndex={tab === id ? 0 : -1}
            onKeyDown={onTabKey}
            onClick={() => p.onTab(id)}
            className={`-mb-px border-b-2 px-2.5 py-1.5 whitespace-nowrap ${tab === id ? 'border-zinc-900 font-medium' : 'border-transparent text-zinc-600 hover:text-zinc-950'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {layout.layout === 'scanned' && <Notice tone="amber">{scannedMessage(layout.pageNumber, layout.glyphCount)}</Notice>}
      {stopped && scope === 'all' && <Notice tone="amber">Reading was stopped. This is the first {layouts.length} of {pageCount} pages.</Notice>}
      {skipped.length > 0 && !(unreadable && layouts.length === 1) && (
        <Notice tone="amber">Not included because they are scanned: page{skipped.length > 1 ? 's' : ''} {skipped.join(', ')}.</Notice>
      )}
      {layout.notes.map((n) => (
        <Notice key={n} tone="amber">{n}</Notice>
      ))}
      {engine === 'v1' && !unreadable && (
        <Notice tone="red">
          v1 cuts every page at 50%{layout.slicedLines > 0 ? `, slicing ${layout.slicedLines} line${layout.slicedLines === 1 ? '' : 's'} on this one` : ''}. It is here for comparison.{' '}
          <button type="button" className="font-medium underline underline-offset-2" onClick={() => p.onEngine('v2')}>
            Back to v2
          </button>
        </Notice>
      )}

      <div id="output-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="min-h-0 flex-1 overflow-auto">
        {layout.layout === 'empty' && scope === 'page' ? (
          <p className="p-4 text-zinc-600">{layout.notes.length > 0 ? 'There is no text to show.' : `No text or images were found on page ${layout.pageNumber}.`}</p>
        ) : tab === 'clean' ? (
          empty ? (
            <p className="p-4 text-zinc-600">{unreadable ? 'There is no text to copy from this page.' : 'Every block on this page is excluded.'}</p>
          ) : (
            <CleanOutput entries={entries} markers={markers} onMarkers={p.onMarkers} />
          )
        ) : tab === 'diff' ? (
          <DiffView layout={layout} entries={p.pageEntries} />
        ) : (
          <BlockInspector blocks={p.blocks} edit={p.edit} selected={p.selected} onSelect={p.onSelect} onInclude={p.onInclude} onMove={p.onMove} onReset={p.onReset} onText={p.onText} onRows={p.onRows} />
        )}
      </div>
    </section>
  );
}
