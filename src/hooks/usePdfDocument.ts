import { useCallback, useRef, useState } from 'react';
import type { PageInput } from '../lib/types';
import { IMAGE_OPS, explainPdfError, openPdf, type PDFDocumentProxy } from '../lib/pdf';
import { readPage } from '../lib/pdfAdapter';

export interface OpenDocument {
  /** Changes with every opened file, so per-document state can be reset. */
  key: number;
  name: string;
  proxy: PDFDocumentProxy;
  pages: PageInput[];
}

/**
 * Opens a PDF and reads its pages in order. The document on screen is replaced only once the new one
 * has shown its first page, so a file that fails to open does not disturb one that is still loading.
 */
export function usePdfDocument() {
  const [doc, setDoc] = useState<OpenDocument | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const attempts = useRef(0);
  const shown = useRef<{ key: number; proxy: PDFDocumentProxy } | null>(null);

  const open = useCallback(async (name: string, getBytes: () => Promise<ArrayBuffer>): Promise<void> => {
    const key = ++attempts.current;
    const newest = () => key === attempts.current;
    setOpening(true);
    setError(null);
    let proxy: PDFDocumentProxy | null = null;
    try {
      proxy = await openPdf(new Uint8Array(await getBytes()));
      const pages: PageInput[] = [await readOrMark(proxy, 1)];
      // A document chosen later is already on screen.
      if (shown.current && shown.current.key > key) return void proxy.loadingTask.destroy();
      void shown.current?.proxy.loadingTask.destroy();
      shown.current = { key, proxy };
      if (newest()) setOpening(false);
      setDoc({ key, name, proxy, pages: [...pages] });

      let updated = performance.now();
      for (let n = 2; n <= proxy.numPages; n++) {
        const page = await readOrMark(proxy, n);
        if (shown.current.key !== key) return;
        pages.push(page);
        // Batched, to keep long documents responsive.
        if (n === proxy.numPages || performance.now() - updated > 400) {
          updated = performance.now();
          setDoc({ key, name, proxy, pages: [...pages] });
        }
      }
    } catch (e) {
      if (proxy && shown.current?.proxy !== proxy) void proxy.loadingTask.destroy();
      if (!newest()) return;
      setError(explainPdfError(e));
      setOpening(false);
    }
  }, []);

  return { doc, error, opening, open, setError };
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
