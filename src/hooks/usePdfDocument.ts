import { useCallback, useRef, useState } from 'react';
import type { PageInput } from '../lib/types';
import { IMAGE_OPS, explainPdfError, openPdf, type PDFDocumentProxy } from '../lib/pdf';
import { prepareDocument } from '../lib/document';
import { readPage } from '../lib/pdfAdapter';
import { fingerprintOf } from '../lib/savedEdits';

export interface SourceFile {
  id: string;
  name: string;
  getBytes: () => Promise<ArrayBuffer>;
  /** Bundled samples start clean on every visit, so edits to them are not saved. */
  sample?: boolean;
}

export interface OpenDocument {
  key: number;
  /** Id of the file it came from. */
  id: string;
  name: string;
  /** Identifies the file's contents, or null when edits to it are not saved. */
  fingerprint: string | null;
  proxy: PDFDocumentProxy;
  /** Pages read so far, in order. */
  pages: PageInput[];
  /** The reader stopped before the last page. */
  stopped: boolean;
}

/**
 * Opens a PDF and reads its pages in order. The document on screen is replaced only once the new one
 * has shown its first page, so a file that fails to open does not disturb one that is still loading.
 */
export function usePdfDocument() {
  const [doc, setDoc] = useState<OpenDocument | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const attempts = useRef(0);
  const cancelled = useRef(0);
  const shown = useRef<OpenDocument | null>(null);
  /** Changes whenever reading should end: another document is shown, or the reader pressed Stop. */
  const reading = useRef(0);

  const show = (d: OpenDocument) => {
    shown.current = d;
    setDoc(d);
  };

  const readRest = useCallback(async (from: OpenDocument): Promise<void> => {
    const run = ++reading.current;
    const { proxy, key } = from;
    const pages = [...from.pages];
    let updated = performance.now();
    if (from.stopped) show({ ...from, stopped: false });
    for (let n = pages.length + 1; n <= proxy.numPages; n++) {
      const page = await readOrMark(proxy, n);
      if (shown.current?.key !== key) return;
      const stopped = run !== reading.current;
      if (!stopped) pages.push(page);
      // Batched, to keep long documents responsive.
      const last = stopped || n === proxy.numPages;
      if (last) {
        await prepareDocument(pages, 'v2');
        if (shown.current?.key !== key) return;
      }
      if (last || performance.now() - updated > 400) {
        updated = performance.now();
        show({ ...shown.current, pages: [...pages], stopped });
      }
      if (stopped) return;
    }
  }, []);

  const open = useCallback(
    async (file: SourceFile): Promise<void> => {
      const key = ++attempts.current;
      const newest = () => key === attempts.current;
      setOpening(file.name);
      setError(null);
      let proxy: PDFDocumentProxy | null = null;
      try {
        const bytes = await file.getBytes();
        // Hashed first: PDF.js takes the bytes over.
        const fingerprint = file.sample ? null : await fingerprintOf(bytes);
        proxy = await openPdf(new Uint8Array(bytes));
        const pages: PageInput[] = [await readOrMark(proxy, 1)];
        // Cancelled, or a document chosen later is already on screen.
        if (key < cancelled.current || (shown.current && shown.current.key > key)) return void proxy.loadingTask.destroy();
        void shown.current?.proxy.loadingTask.destroy();
        const next: OpenDocument = { key, id: file.id, name: file.name, fingerprint, proxy, pages, stopped: false };
        show(next);
        if (newest()) setOpening(null);
        await readRest(next);
      } catch (e) {
        if (proxy && shown.current?.proxy !== proxy) void proxy.loadingTask.destroy();
        if (!newest()) return;
        setError(`${file.name}: ${explainPdfError(e)}`);
        setOpening(null);
      }
    },
    [readRest],
  );

  /** Gives up on a file that has not appeared yet. The document on screen stays. */
  const cancelOpening = useCallback(() => {
    cancelled.current = ++attempts.current;
    setOpening(null);
  }, []);
  /** Stops after the current page. The pages already read stay usable. */
  const stop = useCallback(() => void reading.current++, []);
  const resume = useCallback(() => {
    if (shown.current?.stopped) void readRest(shown.current);
  }, [readRest]);

  return { doc, error, opening, open, cancelOpening, stop, resume, setError };
}

/** Reads one page. A damaged page is marked as such instead of ending the whole document. */
async function readOrMark(proxy: PDFDocumentProxy, n: number): Promise<PageInput> {
  try {
    return await readPage(await proxy.getPage(n), IMAGE_OPS);
  } catch (e) {
    console.warn(`Page ${n} could not be read.`, e);
    return { pageNumber: n, width: 612, height: 792, items: [], failed: true };
  }
}

/** Reads a whole file without showing it, for exporting several at once. */
export async function readAllPages(file: SourceFile, keepGoing: () => boolean): Promise<{ pages: PageInput[]; fingerprint: string | null } | null> {
  const bytes = await file.getBytes();
  const fingerprint = await fingerprintOf(bytes);
  const proxy = await openPdf(new Uint8Array(bytes));
  try {
    const pages: PageInput[] = [];
    for (let n = 1; n <= proxy.numPages; n++) {
      if (!keepGoing()) return null;
      pages.push(await readOrMark(proxy, n));
    }
    await prepareDocument(pages, 'v2');
    return { pages, fingerprint };
  } finally {
    void proxy.loadingTask.destroy();
  }
}
