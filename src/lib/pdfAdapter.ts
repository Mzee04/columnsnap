import type { PDFPageProxy } from 'pdfjs-dist';
import type { PageInput, TextItem } from './types';

interface PdfTextItem {
  str: string;
  transform: number[];
  width: number;
  fontName: string;
  hasEOL: boolean;
}

/** Operator codes that paint a raster image (PDF.js `OPS`). Passed in so this module works with any build. */
export function imageOps(OPS: Record<string, number>): Set<number> {
  return new Set(Object.keys(OPS).filter((k) => /^paint.*Image/.test(k)).map((k) => OPS[k]));
}

function isBold(page: PDFPageProxy, fontName: string): boolean {
  if (!page.commonObjs.has(fontName)) return false;
  const font = page.commonObjs.get(fontName) as { name?: string; bold?: boolean; black?: boolean } | null;
  return Boolean(font?.bold || font?.black || /bold|black|heavy|semibold|demi|-medi|cmbx|cmssbx|\.b$/i.test(font?.name ?? ''));
}

/** Reads one page into plain data. Coordinates go through the viewport, so page rotation and crop are applied. */
export async function readPage(page: PDFPageProxy, paintsImage: ReadonlySet<number>): Promise<PageInput> {
  const viewport = page.getViewport({ scale: 1 });
  // The operator list also resolves the fonts, which is how their names become available.
  const [content, ops] = await Promise.all([page.getTextContent(), page.getOperatorList()]);
  const bold = new Map<string, boolean>();
  const items: TextItem[] = [];
  for (const raw of content.items) {
    if (!('str' in raw)) continue;
    const it = raw as PdfTextItem;
    const [a, b, c, d, e, f] = it.transform;
    const [x, y] = viewport.convertToViewportPoint(e, f);
    const [ox, oy] = viewport.convertToViewportPoint(e + a, f + b);
    const angle = Math.atan2(oy - y, ox - x);
    if (!bold.has(it.fontName)) bold.set(it.fontName, isBold(page, it.fontName));
    items.push({
      str: it.str,
      x,
      y,
      width: it.width,
      height: Math.hypot(c, d) || Math.hypot(a, b),
      bold: bold.get(it.fontName),
      rotated: Math.abs(angle) > 0.09,
      hasEOL: it.hasEOL,
    });
  }
  return { pageNumber: page.pageNumber, width: viewport.width, height: viewport.height, items, hasImages: ops.fnArray.some((fn) => paintsImage.has(fn)) };
}
