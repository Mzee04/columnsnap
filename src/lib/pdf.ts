import { GlobalWorkerOptions, OPS, getDocument, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
// Bundled and served from this origin, so the app never depends on a CDN.
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { imageOps } from './pdfAdapter';

GlobalWorkerOptions.workerSrc = workerUrl;

const assets = `${import.meta.env.BASE_URL}pdfjs/`;
export const IMAGE_OPS = imageOps(OPS as unknown as Record<string, number>);

export const openPdf = (data: Uint8Array): Promise<PDFDocumentProxy> =>
  getDocument({
    data,
    // Exposes font names, which is how bold headings are recognised in embedded fonts.
    fontExtraProperties: true,
    standardFontDataUrl: `${assets}standard_fonts/`,
    cMapUrl: `${assets}cmaps/`,
    cMapPacked: true,
    wasmUrl: `${assets}wasm/`,
    iccUrl: `${assets}iccs/`,
  }).promise;

export function explainPdfError(error: unknown): string {
  const name = error instanceof Error ? error.name : '';
  if (name === 'PasswordException') return 'This PDF is password-protected. Remove the password and open it again.';
  if (name === 'InvalidPDFException') return 'This file is not a valid PDF, or it is damaged.';
  return `Could not open this PDF. ${error instanceof Error ? error.message : ''}`.trim();
}

export type { PDFDocumentProxy };
