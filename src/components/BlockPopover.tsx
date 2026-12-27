import { TriangleAlert, X } from 'lucide-react';
import type { Block, PageLayout } from '../lib/types';
import { BLOCK_LABEL } from '../lib/labels';

interface Props {
  block: Block;
  layout: PageLayout;
  included: boolean;
  scale: number;
  onInclude: (on: boolean) => void;
  onClose: () => void;
}

const WIDTH = 280;

export function BlockPopover({ block, layout, included, scale, onInclude, onClose }: Props) {
  const { bbox } = block;
  const above = bbox.y1 > layout.height * 0.72;
  const width = Math.min(WIDTH, layout.width * scale - 16);
  const left = Math.min(Math.max(8, bbox.x0 * scale), layout.width * scale - width - 8);
  return (
    <div
      role="dialog"
      aria-label="Block details"
      className="absolute z-10 rounded-md border border-zinc-300 bg-white p-3 text-xs leading-[1.45] shadow-lg"
      style={{ left, width, ...(above ? { bottom: (layout.height - bbox.y0) * scale + 6 } : { top: bbox.y1 * scale + 6 }) }}
    >
      <div className="mb-1.5 flex items-center gap-2">
        {block.reason && <TriangleAlert className="size-3.5 shrink-0 text-amber-600" aria-hidden="true" />}
        <span className="font-mono font-medium">{BLOCK_LABEL[block.type]}</span>
        <span className="font-mono text-zinc-500" title="Set by rule to rank what to check first. Not measured accuracy.">{Math.round(block.confidence * 100)}%</span>
        <button type="button" className="icon-btn -my-1 -mr-1 ml-auto" aria-label="Close" onClick={onClose}>
          <X className="size-3.5" />
        </button>
      </div>
      <p className="text-zinc-700">{block.reason ?? 'No concerns. This block follows the normal column flow.'}</p>
      <label className="mt-2.5 flex cursor-pointer items-center gap-2 border-t border-zinc-200 pt-2.5 font-medium">
        <input type="checkbox" className="size-3.5 accent-zinc-900" checked={included} onChange={(e) => onInclude(e.target.checked)} />
        Include in output
      </label>
    </div>
  );
}
