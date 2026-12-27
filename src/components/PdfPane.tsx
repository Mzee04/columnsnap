import { Minus, Plus } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RenderTask } from 'pdfjs-dist';
import type { Block, EngineMode, PageLayout } from '../lib/types';
import type { PDFDocumentProxy } from '../lib/pdf';
import { isIncluded, type PageEdit } from '../lib/document';
import { BlockPopover } from './BlockPopover';
import { Overlay, type OverlayMode } from './Overlay';
import { Segmented } from './Segmented';

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
const MAX_PIXELS = 24_000_000;

interface Props {
  proxy: PDFDocumentProxy | null;
  pageNumber: number;
  layout: PageLayout | null;
  blocks: Block[];
  edit?: PageEdit;
  overlay: OverlayMode;
  arrows: boolean;
  onArrows: (on: boolean) => void;
  engine: EngineMode;
  selected: string | null;
  onOverlay: (m: OverlayMode) => void;
  onEngine: (m: EngineMode) => void;
  onSelect: (id: string | null) => void;
  onInclude: (id: string, on: boolean) => void;
}

/** Current devicePixelRatio, updated when the window moves to another screen or the browser zooms. */
function useDevicePixelRatio(): number {
  const [dpr, setDpr] = useState(() => window.devicePixelRatio || 1);
  useEffect(() => {
    const query = matchMedia(`(resolution: ${dpr}dppx)`);
    const update = () => setDpr(window.devicePixelRatio || 1);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [dpr]);
  return dpr;
}

/** Says what the colours mean, showing only the ones on screen. */
function Legend({ overlay, arrows, onArrows }: Pick<Props, 'overlay' | 'arrows' | 'onArrows'>) {
  const line = (color: string, dashed = false) => <span className={`inline-block w-5 border-t-2 ${dashed ? 'border-dashed' : ''} ${color}`} aria-hidden="true" />;
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-0.5 border-b border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-700">
      {overlay !== 'green' && <span className="flex items-center gap-1.5">{line('border-red-500', true)} Order stored in the file</span>}
      {overlay !== 'red' && <span className="flex items-center gap-1.5">{line('border-emerald-500')} Recovered reading order</span>}
      {overlay !== 'red' && <span className="flex items-center gap-1.5"><span className="inline-block size-3 rounded-xs border border-amber-500 bg-amber-100" aria-hidden="true" /> Worth checking, click for the reason</span>}
      <label className="flex cursor-pointer items-center gap-1.5 lg:ml-auto" title="When off, only the arrows of the selected block are drawn.">
        <input type="checkbox" className="size-3.5 accent-zinc-900" checked={arrows} onChange={(e) => onArrows(e.target.checked)} />
        Arrows
      </label>
    </div>
  );
}

export function PdfPane(props: Props) {
  const { proxy, pageNumber, layout, blocks, edit, overlay, arrows, onArrows, engine, selected, onOverlay, onEngine, onSelect, onInclude } = props;
  const scroller = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [paneWidth, setPaneWidth] = useState(0);
  const [zoom, setZoom] = useState<number | null>(null);
  const [renderError, setRenderError] = useState(false);
  const dpr = useDevicePixelRatio();

  useLayoutEffect(() => {
    const el = scroller.current!;
    const measure = () => setPaneWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const fit = layout && paneWidth ? Math.max(0.3, (paneWidth - 32) / layout.width) : 1;
  const scale = zoom ?? fit;
  const width = layout?.width;
  const height = layout?.height;

  useEffect(() => {
    if (!proxy || !width || !height || !paneWidth) return;
    let task: RenderTask | null = null;
    let cancelled = false;
    // Drawn off screen and swapped in when finished, so resizing never flashes a blank page.
    const run = async () => {
      const page = await proxy.getPage(pageNumber);
      if (cancelled) return;
      const density = Math.min(dpr, Math.sqrt(MAX_PIXELS / (width * height * scale * scale)));
      const viewport = page.getViewport({ scale: scale * density });
      const buffer = document.createElement('canvas');
      buffer.width = Math.round(viewport.width);
      buffer.height = Math.round(viewport.height);
      task = page.render({ canvas: buffer, viewport });
      await task.promise;
      const target = canvas.current;
      if (cancelled || !target) return;
      target.width = buffer.width;
      target.height = buffer.height;
      target.getContext('2d')!.drawImage(buffer, 0, 0);
      setRenderError(false);
    };
    run().catch((e: unknown) => {
      if (cancelled || (e instanceof Error && e.name === 'RenderingCancelledException')) return;
      console.error(e);
      setRenderError(true);
    });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [proxy, pageNumber, width, height, scale, dpr, paneWidth]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [proxy, pageNumber]);

  const visible = paneWidth > 0;
  // Bring a block chosen in the inspector into view. On a phone the window scrolls, not the pane.
  useEffect(() => {
    if (!selected || !visible) return;
    const target = scroller.current?.querySelector(`[data-block="${selected}"]`);
    const box = target?.getBoundingClientRect();
    const pane = scroller.current?.getBoundingClientRect();
    if (box && pane && (box.top < Math.max(pane.top, 60) || box.top > Math.min(pane.bottom, innerHeight) - 60)) {
      target!.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
    }
  }, [selected, visible]);

  const step = (dir: 1 | -1) => {
    const next = dir > 0 ? ZOOMS.find((z) => z > scale + 0.01) : ZOOMS.findLast((z) => z < scale - 0.01);
    if (next) setZoom(next);
  };
  const chosen = overlay === 'both' || overlay === 'green' ? blocks.find((b) => b.id === selected) : undefined;

  return (
    <section className="flex min-h-0 min-w-0 flex-col" aria-label="PDF page">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-zinc-300 bg-white px-3 py-2">
        <Segmented
          label="Overlay mode"
          value={overlay}
          onChange={onOverlay}
          options={[
            { value: 'both', label: 'Both (Red vs Green)' },
            { value: 'green', label: 'Green (Fixed)' },
            { value: 'red', label: 'Red (Raw Broken)' },
            { value: 'off', label: 'Off' },
          ]}
        />
        <Segmented
          label="Engine mode"
          value={engine}
          onChange={onEngine}
          options={[
            { value: 'v2', label: 'v2 Clustering', title: 'Default. Finds the real gutter from where the text sits.' },
            { value: 'v1', label: 'v1 Naive 50/50 Split', title: 'For comparison. Cuts the page at half its width.' },
          ]}
        />
      </div>

      {overlay !== 'off' && <Legend overlay={overlay} arrows={arrows} onArrows={onArrows} />}
      <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={scroller} className="min-h-0 flex-1 overflow-auto bg-zinc-200 [scrollbar-gutter:stable]">
        {layout && (
          <div className="w-fit min-w-full p-4">
            <div className="relative mx-auto border border-zinc-300 bg-white" style={{ width: layout.width * scale + 2, height: layout.height * scale + 2 }}>
              <canvas ref={canvas} className="absolute inset-0 size-full" aria-label={`Page ${pageNumber} of the PDF`} role="img" />
              <Overlay layout={layout} blocks={blocks} edit={edit} mode={overlay} arrows={arrows} selected={selected} onSelect={onSelect} />
              {engine === 'v1' && overlay !== 'off' && layout.blocks.length > 0 && (
                <div className="pointer-events-none absolute inset-y-0 left-1/2 border-l-2 border-dashed border-red-500" aria-hidden="true">
                  <span className="absolute top-1.5 left-1.5 rounded-sm bg-red-600 px-1.5 py-0.5 font-mono text-[11px] whitespace-nowrap text-white">cut at 50%</span>
                </div>
              )}
              {chosen && (
                <BlockPopover
                  block={chosen}
                  layout={layout}
                  scale={scale}
                  included={isIncluded(chosen, edit)}
                  onInclude={(on) => onInclude(chosen.id, on)}
                  onClose={() => onSelect(null)}
                />
              )}
              {renderError && <p className="absolute inset-x-0 top-1/3 text-center text-red-700">This page could not be drawn. Its text was still read.</p>}
            </div>
          </div>
        )}
      </div>
        <div className="absolute right-5 bottom-4 flex items-center rounded-md border border-zinc-300 bg-white p-0.5 shadow-sm">
          <button type="button" className="icon-btn" aria-label="Zoom out" disabled={scale <= ZOOMS[0]} onClick={() => step(-1)}>
            <Minus className="size-3.5" />
          </button>
          <button type="button" className="h-7 min-w-14 rounded px-1 font-mono text-xs tabular-nums hover:bg-zinc-100" title="Fit to width" onClick={() => setZoom(null)}>
            {zoom === null ? 'Fit' : `${Math.round(scale * 100)}%`}
          </button>
          <button type="button" className="icon-btn" aria-label="Zoom in" disabled={scale >= ZOOMS[ZOOMS.length - 1]} onClick={() => step(1)}>
            <Plus className="size-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
}
