/** One text run. Coordinates are page points with the origin at the top left; `y` is the baseline. */
export interface TextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  /** Font size in page points. */
  height: number;
  bold?: boolean;
  /** Runs that are not horizontal (margin stamps, axis labels) are kept out of the column flow. */
  rotated?: boolean;
  /** PDF.js marks the last run of a line. Used only to rebuild the raw copy-paste text. */
  hasEOL?: boolean;
}

export interface PageInput {
  pageNumber: number;
  width: number;
  height: number;
  items: TextItem[];
  /** True when the page paints at least one raster image. */
  hasImages?: boolean;
  /** The page could not be read. Its other fields are placeholders. */
  failed?: boolean;
}

export type EngineMode = 'v1' | 'v2';
export type Side = 'left' | 'right' | 'span';
export type DetectedLayout = 'two-column' | 'one-column' | 'multi-column' | 'scanned' | 'empty';

export type BlockType =
  | 'heading'
  | 'body'
  | 'column-left'
  | 'column-right'
  | 'spanning'
  | 'footnote'
  | 'table-suspect'
  | 'figure-caption'
  | 'equation'
  | 'figure-text'
  | 'running-head'
  | 'margin-text';

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Gutter {
  x0: number;
  x1: number;
  center: number;
  /** Valley occupancy divided by column occupancy. 0 is a perfectly empty gutter. */
  valleyRatio: number;
}

export interface Block {
  id: string;
  page: number;
  type: BlockType;
  side: Side;
  bbox: Rect;
  /** Paragraph text with wrapped lines joined and soft hyphens repaired. */
  text: string;
  /** The visual lines the block was built from. */
  lines: string[];
  /** Cell text by row, for table suspects only. */
  rows?: string[][];
  headingLevel?: number;
  list?: 'bullet' | 'number';
  confidence: number;
  /** Why the block needs review. Present exactly when the block is flagged. */
  reason?: string;
  includedByDefault: boolean;
  dehyphenated: string[];
  /** First block of its column within a band, starting flush left: it may continue a paragraph. */
  mayContinue: boolean;
}

export interface RawPart {
  text: string;
  side: Side;
}

export interface RawLine {
  parts: RawPart[];
  /** The line mixes text from both columns. */
  crossesGutter: boolean;
}

export interface RawSegment extends Rect {
  side: Side;
  baseline: number;
}

export interface PageLayout {
  pageNumber: number;
  width: number;
  height: number;
  engine: EngineMode;
  layout: DetectedLayout;
  glyphCount: number;
  gutter: Gutter | null;
  histogram: number[];
  blocks: Block[];
  rawText: string;
  rawLines: RawLine[];
  /** Runs in file order, merged while they stay on one line and one side. */
  rawSegments: RawSegment[];
  rawGutterJumps: number;
  gutterJumpsFixed: number;
  dehyphenatedCount: number;
  /** v1 only: visual lines cut in two by the midpoint. */
  slicedLines: number;
  /** Page-level caveats shown to the reader. */
  notes: string[];
}
