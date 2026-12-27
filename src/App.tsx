import { X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { EngineMode } from './lib/types';
import { compose } from './lib/compose';
import { analyzeDocument, finalBlocks, moveBlock, orderBlocks, type PageEdit } from './lib/document';
import { usePdfDocument } from './hooks/usePdfDocument';
import { DropOverlay } from './components/DropOverlay';
import { OutputPane, type Scope, type Tab } from './components/OutputPane';
import type { OverlayMode } from './components/Overlay';
import { PdfPane } from './components/PdfPane';
import { TopBar, type Sample } from './components/TopBar';

const SAMPLES: Sample[] = [
  { id: 'paper', label: 'Paper (2-Col)', file: '01-two-column-paper.pdf' },
  { id: 'report', label: 'Report + Table', file: '02-asymmetric-report-table.pdf' },
  { id: 'scan', label: 'Scanned PDF', file: '03-scanned-image-only.pdf' },
];

async function fetchSample(file: string): Promise<ArrayBuffer> {
  const res = await fetch(`${import.meta.env.BASE_URL}samples/${file}`);
  if (!res.ok) throw new Error(`The sample could not be loaded (${res.status}).`);
  return res.arrayBuffer();
}

export function App() {
  const { doc, error, opening, open, setError } = usePdfDocument();
  const [page, setPage] = useState(1);
  const [engine, setEngine] = useState<EngineMode>('v2');
  const [overlay, setOverlay] = useState<OverlayMode>('both');
  const [tab, setTab] = useState<Tab>('clean');
  const [scope, setScope] = useState<Scope>('page');
  const [selected, setSelected] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, PageEdit>>({});

  const openSample = useCallback((s: Sample) => void open(s.file, () => fetchSample(s.file)), [open]);
  const openFile = useCallback(
    (f: File) => {
      if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) setError(`"${f.name}" is not a PDF.`);
      else void open(f.name, () => f.arrayBuffer());
    },
    [open, setError],
  );
  useEffect(() => openSample(SAMPLES[0]), [openSample]);

  // Everything tied to one document starts over when another is opened.
  const [docKey, setDocKey] = useState(0);
  if (doc && doc.key !== docKey) {
    setDocKey(doc.key);
    setPage(1);
    setScope('page');
    setSelected(null);
    setEdits({});
  }

  const pageCount = doc?.proxy.numPages ?? 0;
  const go = useCallback(
    (n: number) => {
      setPage(Math.min(Math.max(1, n), Math.max(1, pageCount)));
      setSelected(null);
    },
    [pageCount],
  );
  const changeEngine = (e: EngineMode) => {
    setEngine(e);
    setSelected(null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelected(null);
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.role === 'tab'))) return;
      if (e.key === 'ArrowLeft') go(page - 1);
      if (e.key === 'ArrowRight') go(page + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, page]);

  const layouts = useMemo(() => (doc ? analyzeDocument(doc.pages, engine) : []), [doc, engine]);
  const layout = layouts[page - 1] ?? null;
  const editKey = (n: number) => `${engine}-${n}`;
  const edit = edits[editKey(page)];
  const blocks = useMemo(() => (layout ? orderBlocks(layout.blocks, edit) : []), [layout, edit]);
  const pageEntries = useMemo(() => (layout ? compose(finalBlocks(layout, edit)) : []), [layout, edit]);
  const entries = useMemo(
    () => (scope === 'page' ? pageEntries : compose(layouts.flatMap((l) => finalBlocks(l, edits[`${engine}-${l.pageNumber}`])))),
    [scope, pageEntries, layouts, edits, engine],
  );

  const change = (update: (e: PageEdit) => PageEdit) => setEdits((all) => ({ ...all, [editKey(page)]: update(all[editKey(page)] ?? { included: {} }) }));
  const include = (id: string, on: boolean) => change((e) => ({ ...e, included: { ...e.included, [id]: on } }));
  const move = (id: string, by: -1 | 1) => change((e) => ({ ...e, order: moveBlock(blocks, id, by) }));
  const reset = () =>
    setEdits((all) => {
      const { [editKey(page)]: _, ...rest } = all;
      return rest;
    });

  const active = SAMPLES.find((s) => s.file === doc?.name)?.id ?? (doc ? null : 'paper');

  return (
    <div className="flex min-h-full flex-col lg:h-dvh">
      <TopBar samples={SAMPLES} active={active} fileName={doc?.name ?? ''} page={page} pageCount={pageCount} onSample={openSample} onFile={openFile} onPage={go} />
      {error && (
        <div role="alert" className="flex items-center gap-3 border-b border-red-200 bg-red-50 px-4 py-2 text-red-900">
          <span className="flex-1">{error}</span>
          <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => setError(null)}>
            <X className="size-4" />
          </button>
        </div>
      )}
      <main className="grid min-h-0 flex-1 grid-cols-1 divide-zinc-300 max-lg:divide-y lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:divide-x" aria-busy={opening}>
        <PdfPane
          proxy={doc?.proxy ?? null}
          pageNumber={page}
          layout={layout}
          blocks={blocks}
          edit={edit}
          overlay={overlay}
          engine={engine}
          selected={selected}
          onOverlay={setOverlay}
          onEngine={changeEngine}
          onSelect={setSelected}
          onInclude={include}
        />
        {layout ? (
          <OutputPane
            layout={layout}
            layouts={layouts}
            pageCount={pageCount}
            engine={engine}
            blocks={blocks}
            edit={edit}
            entries={entries}
            pageEntries={pageEntries}
            baseName={(doc?.name ?? 'document').replace(/\.pdf$/i, '')}
            tab={tab}
            scope={scope}
            selected={selected}
            onTab={setTab}
            onScope={setScope}
            onEngine={changeEngine}
            onSelect={setSelected}
            onInclude={include}
            onMove={move}
            onReset={reset}
          />
        ) : (
          <section className="bg-white p-4 text-zinc-600">{doc ? `Reading page ${page} of ${pageCount}` : error ? 'No document is open.' : 'Opening the sample'}</section>
        )}
      </main>
      <DropOverlay onFile={openFile} />
    </div>
  );
}
