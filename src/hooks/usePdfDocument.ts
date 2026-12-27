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

/** Opens a PDF and reads its pages in order. A file that fails to open leaves the current one in place. */
export function usePdfDocument() {
  const [doc, setDoc] = useState<OpenDocument | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const latest = useRef(0);
  const current = useRef<PDFDocumentProxy | null>(null);

  const open = useCallback(async (name: string, getBytes: () => Promise<ArrayBuffer>): Promise<boolean> => {
    const key = ++latest.current;
    const stale = () => key !== latest.current;
    setOpening(true);
    setError(null);
    let proxy: PDFDocumentProxy | null = null;
    try {
      proxy = await openPdf(new Uint8Array(await getBytes()));
      const pages: PageInput[] = [];
      let shown = 0;
      for (let n = 1; n <= proxy.numPages; n++) {
        if (stale()) break;
        const page = await proxy.getPage(n);
        pages.push(await readPage(page, IMAGE_OPS));
        if (stale()) break;
        // Show the first page at once, then update in batches to keep long documents responsive.
        if (n === 1 || n === proxy.numPages || performance.now() - shown > 400) {
          if (n === 1) {
            void current.current?.loadingTask.destroy();
            current.current = proxy;
            setOpening(false);
          }
          shown = performance.now();
          setDoc({ key, name, proxy, pages: [...pages] });
        }
      }
      if (stale()) {
        if (current.current !== proxy) void proxy.loadingTask.destroy();
        return false;
      }
      return true;
    } catch (e) {
      if (proxy && current.current !== proxy) void proxy.loadingTask.destroy();
      if (stale()) return false;
      setError(explainPdfError(e));
      setOpening(false);
      return false;
    }
  }, []);

  return { doc, error, opening, open, setError };
}
