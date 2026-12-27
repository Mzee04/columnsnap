import { useMemo } from 'react';
import type { Block, PageLayout } from '../lib/types';
import { isIncluded, type PageEdit } from '../lib/document';

export type OverlayMode = 'both' | 'green' | 'red' | 'off';

const RED = '#ef4444';
const GREEN = '#10b981';
const AMBER = '#f59e0b';
const GREY = '#a1a1aa';
const BADGE = 6.2;

const badge = (b: Block) => ({ x: Math.max(BADGE + 1, b.bbox.x0 - BADGE - 3), y: b.bbox.y0 + BADGE - 0.5 });

/** Connects two badges along the margins and the gutter, so the arrow does not cross the text. */
function flowPath(a: Block, b: Block, layout: PageLayout): string {
  const from = badge(a);
  const to = badge(b);
  const end = to.y - BADGE - 0.5;
  const start = `M${from.x} ${from.y + BADGE}`;
  if (end > from.y + BADGE) {
    if (Math.abs(from.x - to.x) < 4) return `${start}L${to.x} ${end}`;
    const turn = Math.max(from.y + BADGE + 1, end - 4);
    return `${start}V${turn}H${to.x}V${end}`;
  }
  const lane = layout.gutter && layout.engine === 'v2' ? layout.gutter.x0 + 2.5 : to.x - BADGE - 2;
  return `${start}V${Math.max(a.bbox.y1 + 4.5, from.y + BADGE + 1)}H${lane}V${end - 6}H${to.x}V${end}`;
}

interface Props {
  layout: PageLayout;
  blocks: Block[];
  edit?: PageEdit;
  mode: OverlayMode;
  /** Off: only the arrows into and out of the selected block. */
  arrows: boolean;
  selected: string | null;
  onSelect: (id: string | null) => void;
}

/** The red path: along each stored line, then on to wherever the file goes next. */
function RawPath({ layout, faint, arrows }: { layout: PageLayout; faint: boolean; arrows: boolean }) {
  const { along, moves, jumps } = useMemo(() => {
    const segs = layout.rawSegments;
    // Just under the text, so the page stays readable.
    const y = (i: number) => (segs[i].baseline + 1.8).toFixed(1);
    const out = { along: '', moves: '', jumps: [] as string[] };
    segs.forEach((s, i) => {
      out.along += `M${s.x0.toFixed(1)} ${y(i)}H${s.x1.toFixed(1)}`;
      const next = segs[i + 1];
      if (!next) return;
      const d = `M${s.x1.toFixed(1)} ${y(i)}L${next.x0.toFixed(1)} ${y(i + 1)}`;
      if (s.side !== 'span' && next.side !== 'span' && s.side !== next.side) out.jumps.push(d);
      else out.moves += d;
    });
    return out;
  }, [layout]);
  return (
    <g fill="none" stroke={RED} pointerEvents="none" opacity={faint ? 0.75 : 1}>
      <path d={along} strokeWidth={0.8} strokeDasharray="3 2.4" opacity={0.55} />
      {arrows && <path d={moves} strokeWidth={0.7} strokeDasharray="2 2.4" opacity={0.35} />}
      {arrows && jumps.map((d, i) => (
        <path key={i} d={d} strokeWidth={1.1} strokeDasharray="4 2" markerEnd="url(#red-arrow)" />
      ))}
    </g>
  );
}

export function Overlay({ layout, blocks, edit, mode, arrows, selected, onSelect }: Props) {
  if (mode === 'off') return null;
  const green = mode !== 'red';
  const active = blocks.filter((b) => isIncluded(b, edit));
  const number = new Map(active.map((b, i) => [b.id, i + 1]));

  return (
    <svg className="absolute inset-0 size-full" viewBox={`0 0 ${layout.width} ${layout.height}`} role="group" aria-label="Reading order overlay">
      <defs>
        {[['red-arrow', RED], ['green-arrow', GREEN]].map(([id, fill]) => (
          <marker key={id} id={id} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="4.5" markerHeight="4.5" orient="auto-start-reverse">
            <path d="M0 0L8 4L0 8z" fill={fill} />
          </marker>
        ))}
      </defs>

      {green &&
        blocks.map((b) => {
          const on = number.has(b.id);
          const color = !on ? GREY : b.reason ? AMBER : GREEN;
          const pad = 1.5;
          return (
            <rect
              key={b.id}
              data-block={b.id}
              x={b.bbox.x0 - pad}
              y={b.bbox.y0 - pad}
              width={b.bbox.x1 - b.bbox.x0 + 2 * pad}
              height={b.bbox.y1 - b.bbox.y0 + 2 * pad}
              rx={1.5}
              fill={color}
              fillOpacity={selected === b.id ? 0.24 : on ? 0.09 : 0.05}
              stroke={color}
              strokeWidth={selected === b.id ? 1.8 : 0.8}
              strokeDasharray={on ? undefined : '3 2'}
              className="cursor-pointer hover:[fill-opacity:0.2]"
              role="button"
              tabIndex={0}
              aria-label={`${on ? `Block ${number.get(b.id)}` : 'Excluded block'}, ${b.type}${b.reason ? ', needs review' : ''}: ${b.text.slice(0, 60)}`}
              onClick={() => onSelect(selected === b.id ? null : b.id)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                onSelect(selected === b.id ? null : b.id);
              }}
            />
          );
        })}

      {mode !== 'green' && <RawPath layout={layout} faint={mode === 'both'} arrows={arrows} />}

      {green && (
        <g pointerEvents="none">
          {active.slice(1).map((b, i) => (arrows || selected === b.id || selected === active[i].id) && (
            <path key={b.id} d={flowPath(active[i], b, layout)} fill="none" stroke={GREEN} strokeWidth={1.4} strokeLinejoin="round" markerEnd="url(#green-arrow)" />
          ))}
          {active.map((b) => {
            const { x, y } = badge(b);
            return (
              <g key={b.id}>
                <circle cx={x} cy={y} r={BADGE} fill={b.reason ? AMBER : '#047857'} stroke="#fff" strokeWidth={0.8} />
                <text x={x} y={y + 2.5} textAnchor="middle" fontSize={7} fontWeight={600} fill={b.reason ? '#18181b' : '#fff'}>
                  {number.get(b.id)}
                </text>
              </g>
            );
          })}
        </g>
      )}
    </svg>
  );
}
