import type { BlockType, DetectedLayout } from './types';

export const BLOCK_LABEL: Record<BlockType, string> = {
  heading: 'heading',
  body: 'body',
  'column-left': 'column-left',
  'column-right': 'column-right',
  spanning: 'spanning',
  footnote: 'footnote',
  'table-suspect': 'table-suspect',
  'figure-caption': 'figure-caption',
  equation: 'equation',
  'figure-text': 'figure-text',
  'running-head': 'running-head',
  'margin-text': 'margin-text',
};

export const LAYOUT_LABEL: Record<DetectedLayout, string> = {
  'two-column': '2-Column',
  'one-column': '1-Column',
  'multi-column': '3+ / Unclear',
  scanned: 'Scanned',
  empty: 'No content',
};

export const scannedMessage = (page: number, glyphs: number): string =>
  `Scanned or image-only PDF detected on page ${page} (${glyphs} embedded text glyph${glyphs === 1 ? '' : 's'}). ColumnSnap repairs embedded PDF text layers and does not run OCR.`;
