import { X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { EngineMode } from './lib/types';
import { compose, toMarkdown } from './lib/compose';
import { analyzeDocument, documentBlocks, documentVocabulary, editKey, finalBlocks, moveBlock, orderBlocks, type DocumentEdits, type PageEdit } from './lib/document';
import { saveAs } from './lib/download';
import { record, redo, startHistory, undo, type History } from './lib/history';
import { loadEdits, saveEdits } from './lib/savedEdits';
import { zip } from './lib/zip';
import { readAllPages, usePdfDocument, type SourceFile } from './hooks/usePdfDocument';
import { DropOverlay } from './components/DropOverlay';
import { OutputPane, type Scope, type Tab } from './components/OutputPane';
import type { OverlayMode } from './components/Overlay';
import { PdfPane } from './components/PdfPane';
import { Segmented } from './components/Segmented';
import { TopBar, type Sample } from './components/TopBar';

const SAMPLES: Sample[] = [
  { id: 'paper', label: 'Paper (2-Col)', file: '01-two-column-paper.pdf' },
  { id: 'report', label: 'Report + Table', file: '02-asymmetric-report-table.pdf' },
  { id: 'scan', label: 'Scanned PDF', file: '03-scanned-image-only.pdf' },
];

/** Above this, reading can take long enough, or enough memory, to be worth asking first. */
const LARGE_FILE = 60 * 1024 * 1024;
const megabytes = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;
const NO_EDITS = startHistory<DocumentEdits>({});

async function fetchSample(file: string): Promise<ArrayBuffer> {
  const res = await fetch(`${import.meta.env.BASE_URL}samples/${file}`);
  if (!res.ok) throw new Error(`The sample could not be loaded (${res.status}).`);
  return res.arrayBuffer();
}

/** Shows its content only after a moment, so quick work never flashes a message. */
function Late({ children }: { children: ReactNode }) {
  const [due, setDue] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setDue(true), 500);
    return () => clearTimeout(timer);
  }, []);
  return due ? children : null;
}

export function App() {
  const { doc, error, opening, open, cancelOpening, stop, resume, setError } = usePdfDocument();
  const [page, setPage] = useState(1);
  const [engine, setEngine] = useState<EngineMode>('v2');
  const [overlay, setOverlay] = useState<OverlayMode>('both');
  const [arrows, setArrows] = useState(true);
  /** Which half is shown on a screen too narrow for both. */
  const [view, setView] = useState<'pdf' | 'text'>('pdf');
  const [tab, setTab] = useState<Tab>('clean');
  const [scope, setScope] = useState<Scope>('page');
  const [selected, setSelected] = useState<string | null>(null);
  const [markers, setMarkers] = useState(true);
  /** Changes to every document opened so far, by contents, so switching files does not lose them. */
  const [histories, setHistories] = useState<Record<string, History<DocumentEdits>>>({});
  const [files, setFiles] = useState<SourceFile[]>([]);
  const [large, setLarge] = useState<File[] | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const exportRun = useRef(0);
  const nextId = useRef(1);

  const openSample = useCallback((s: Sample) => void open({ id: s.id, name: s.file, sample: true, getBytes: () => fetchSample(s.file) }), [open]);
  const addFiles = useCallback(
    (chosen: File[]) => {
      const added = chosen.map((f) => ({ id: `file-${nextId.current++}`, name: f.name, getBytes: () => f.arrayBuffer() }));
      setLarge(null);
      setFiles((all) => [...all, ...added]);
      void open(added[0]);
    },
    [open],
  );
  const openFiles = useCallback(
    (chosen: File[]) => {
      const pdfs = chosen.filter((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
      const other = chosen.filter((f) => !pdfs.includes(f));
      if (pdfs.some((f) => f.size > LARGE_FILE)) setLarge(pdfs);
      else if (pdfs.length > 0) addFiles(pdfs);
      if (other.length > 0) setError(`Not a PDF: ${other.map((f) => f.name).join(', ')}.`);
    },
    [addFiles, setError],
  );
  useEffect(() => openSample(SAMPLES[0]), [openSample]);

  // Everything tied to one document starts over when another is opened.
  const [docKey, setDocKey] = useState(0);
  if (doc && doc.key !== docKey) {
    setDocKey(doc.key);
    setPage(1);
    setScope('page');
    setSelected(null);
    const { fingerprint } = doc;
    if (fingerprint && !histories[fingerprint]) setHistories((all) => ({ ...all, [fingerprint]: startHistory(loadEdits(fingerprint)) }));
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

  const fingerprint = doc?.fingerprint ?? null;
  const id = fingerprint ?? doc?.id ?? '';
  const history = histories[id] ?? NO_EDITS;
  const edits = history.present;
  const [saveFailed, setSaveFailed] = useState(false);
  useEffect(() => {
    if (fingerprint) setSaveFailed(!saveEdits(fingerprint, edits));
  }, [fingerprint, edits]);
  const editStatus =
    Object.keys(edits).length === 0 ? null
    : !fingerprint ? 'Edited, kept until you reload'
    : saveFailed ? 'Edited, but this browser would not save it'
    : history.past.length === 0 && history.future.length === 0 ? 'Your earlier edits were restored'
    : 'Edits saved in this browser';
  const step = useCallback(
    (move: (h: History<DocumentEdits>) => History<DocumentEdits>) => setHistories((all) => (all[id] ? { ...all, [id]: move(all[id]) } : all)),
    [id],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelected(null);
      const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && (e.target as HTMLInputElement).type !== 'checkbox';
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !typing && /^[zy]$/i.test(e.key)) {
        e.preventDefault();
        step(e.shiftKey || e.key.toLowerCase() === 'y' ? redo : undo);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.role === 'tab'))) return;
      if (e.key === 'ArrowLeft') go(page - 1);
      if (e.key === 'ArrowRight') go(page + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, page, step]);

  const layouts = useMemo(() => (doc ? analyzeDocument(doc.pages, engine, doc.pages.length === doc.proxy.numPages || doc.stopped) : []), [doc, engine]);
  const vocabulary = useMemo(() => documentVocabulary(layouts), [layouts]);
  const layout = layouts[page - 1] ?? null;
  const key = editKey(engine, page);
  const edit = edits[key];
  const blocks = useMemo(() => (layout ? orderBlocks(layout.blocks, edit) : []), [layout, edit]);
  const pageEntries = useMemo(() => (layout ? compose(finalBlocks(layout, edit), vocabulary) : []), [layout, edit, vocabulary]);
  const entries = useMemo(
    () => (scope === 'page' ? pageEntries : compose(documentBlocks(layouts, edits), vocabulary)),
    [scope, pageEntries, layouts, edits, vocabulary],
  );

  const setEdits = (update: (all: DocumentEdits) => DocumentEdits) =>
    setHistories((all) => {
      const h = all[id] ?? NO_EDITS;
      return { ...all, [id]: record(h, update(h.present)) };
    });
  const change = (update: (e: PageEdit) => PageEdit) => setEdits((all) => ({ ...all, [key]: update(all[key] ?? { included: {} }) }));
  const include = (block: string, on: boolean) => change((e) => ({ ...e, included: { ...e.included, [block]: on } }));
  const move = (block: string, by: -1 | 1) => change((e) => ({ ...e, order: moveBlock(blocks, block, by) }));
  const correctText = (block: string, text: string) => change((e) => ({ ...e, text: { ...e.text, [block]: text } }));
  const correctRows = (block: string, rows: string[][]) => change((e) => ({ ...e, rows: { ...e.rows, [block]: rows } }));
  const reset = () =>
    setEdits((all) => {
      const { [key]: _, ...rest } = all;
      return rest;
    });

  const exportAll = async () => {
    const run = ++exportRun.current;
    const going = () => run === exportRun.current;
    const done: { name: string; text: string }[] = [];
    const failed: string[] = [];
    const empty: string[] = [];
    for (const [i, file] of files.entries()) {
      setExporting(`${i + 1}/${files.length}`);
      try {
        const read = await readAllPages(file, going);
        if (!read) return;
        const { pages, fingerprint: from } = read;
        const saved = histories[from ?? file.id]?.present ?? (from ? loadEdits(from) : {});
        const all = analyzeDocument(pages, engine);
        const text = toMarkdown(compose(documentBlocks(all, saved), documentVocabulary(all)), { markers });
        if (text.trim()) done.push({ name: `${file.name.replace(/\.pdf$/i, '')}.md`, text: `${text}\n` });
        else empty.push(file.name);
      } catch {
        failed.push(file.name);
      }
      if (!going()) return;
    }
    setExporting(null);
    if (done.length > 0) saveAs(zip(done), 'application/zip', 'columnsnap.zip');
    const problems = [failed.length > 0 && `Could not be opened: ${failed.join(', ')}.`, empty.length > 0 && `No text to export: ${empty.join(', ')}.`].filter(Boolean);
    if (problems.length > 0) setError(problems.join(' '));
  };
  const cancelExport = () => {
    exportRun.current++;
    setExporting(null);
  };

  const active = SAMPLES.find((s) => s.id === doc?.id)?.id ?? (doc ? null : 'paper');

  return (
    <div className="flex min-h-full flex-col lg:h-dvh">
      <TopBar samples={SAMPLES} active={active} files={files} current={doc?.id ?? null} exporting={exporting} page={page} pageCount={pageCount} onSample={openSample} onFiles={openFiles} onSwitch={(f) => void open(files.find((q) => q.id === f)!)} onExport={() => void exportAll()} onCancelExport={cancelExport} onPage={go} />
      {large && (
        <div role="alertdialog" aria-label="Large file" className="flex flex-wrap items-center gap-2 border-b border-amber-300 bg-amber-50 px-4 py-2 text-amber-950">
          <span className="flex-1">
            {large.filter((f) => f.size > LARGE_FILE).map((f) => `${f.name} is ${megabytes(f.size)}`).join('. ')}. A file this large can be slow to open and may run out of memory in this tab.
          </span>
          <button type="button" className="btn" onClick={() => addFiles(large)}>Open anyway</button>
          <button type="button" className="btn" onClick={() => setLarge(null)}>Cancel</button>
        </div>
      )}
      {opening && doc && (
        <Late key={opening}>
        <div role="status" className="flex items-center gap-3 border-b border-zinc-300 bg-zinc-50 px-4 py-2">
          <span className="min-w-0 flex-1 truncate">Opening {opening}</span>
          <button type="button" className="btn" onClick={cancelOpening}>Cancel</button>
        </div>
        </Late>
      )}
      {error && (
        <div role="alert" className="flex items-center gap-3 border-b border-red-200 bg-red-50 px-4 py-2 text-red-900">
          <span className="flex-1">{error}</span>
          <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => setError(null)}>
            <X className="size-4" />
          </button>
        </div>
      )}
      <div className="sticky top-0 z-20 border-b border-zinc-300 bg-zinc-50 px-3 py-2 lg:hidden">
        <Segmented
          label="View"
          fill
          value={view}
          onChange={setView}
          options={[
            { value: 'pdf', label: 'PDF page' },
            { value: 'text', label: 'Recovered text' },
          ]}
        />
      </div>
      <main className="grid min-h-0 flex-1 grid-cols-1 divide-zinc-300 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:divide-x" aria-busy={opening !== null}>
        <div className={`flex min-h-0 min-w-0 flex-col ${view === 'pdf' ? '' : 'max-lg:hidden'}`}>
        <PdfPane
          proxy={doc?.proxy ?? null}
          pageNumber={page}
          layout={layout}
          blocks={blocks}
          edit={edit}
          overlay={overlay}
          arrows={arrows}
          onArrows={setArrows}
          engine={engine}
          selected={selected}
          onOverlay={setOverlay}
          onEngine={changeEngine}
          onSelect={setSelected}
          onInclude={include}
        />
        </div>
        <div className={`flex min-h-0 min-w-0 flex-col bg-white ${view === 'text' ? '' : 'max-lg:hidden'}`}>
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
            onText={correctText}
            onRows={correctRows}
            markers={markers}
            onMarkers={setMarkers}
            stopped={doc?.stopped ?? false}
            onStop={stop}
            onResume={resume}
            canUndo={history.past.length > 0}
            canRedo={history.future.length > 0}
            onUndo={() => step(undo)}
            onRedo={() => step(redo)}
            editStatus={editStatus}
            onClearEdits={() => setEdits(() => ({}))}
            onReview={() => setView('pdf')}
          />
        ) : (
          <section className="bg-white p-4 text-zinc-600">{doc ? `Reading page ${page} of ${pageCount}` : error ? 'No document is open.' : 'Opening the sample'}</section>
        )}
        </div>
      </main>
      <DropOverlay onFiles={openFiles} />
    </div>
  );
}
