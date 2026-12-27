import { ChevronLeft, ChevronRight, FileUp, ShieldCheck } from 'lucide-react';
import { useRef } from 'react';

export interface Sample {
  id: string;
  label: string;
  file: string;
}

interface Props {
  samples: Sample[];
  /** Sample id, or null when the reader's own file is open. */
  active: string | null;
  /** The reader's own files. */
  files: { id: string; name: string }[];
  current: string | null;
  /** Progress of an export of every file, such as "2/5". */
  exporting: string | null;
  page: number;
  pageCount: number;
  onSample: (s: Sample) => void;
  onFiles: (f: File[]) => void;
  onSwitch: (id: string) => void;
  onExport: () => void;
  onCancelExport: () => void;
  onPage: (page: number) => void;
}

export function TopBar({ samples, active, files, current, exporting, page, pageCount, onSample, onFiles, onSwitch, onExport, onCancelExport, onPage }: Props) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-zinc-300 bg-white px-4 py-2">
      <h1 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
        <svg viewBox="0 0 24 24" className="size-6" aria-hidden="true">
          <rect width="24" height="24" rx="4" fill="#18181b" />
          <path d="M5 7h5M5 11h5M5 15h5" stroke="#fff" strokeWidth="2" />
          <path d="M14 7h5M14 11h5M14 15h5" stroke="#10b981" strokeWidth="2" />
        </svg>
        ColumnSnap
      </h1>

      <div className="flex flex-wrap items-center gap-2">
        <div className="segmented" role="group" aria-label="Sample documents">
          {samples.map((s) => (
            <button key={s.id} type="button" aria-pressed={active === s.id} onClick={() => onSample(s)}>
              {s.label}
            </button>
          ))}
        </div>
        <button type="button" className="btn" onClick={() => input.current?.click()}>
          <FileUp className="size-3.5" aria-hidden="true" />
          Drop / Open PDF
        </button>
        <input
          ref={input}
          type="file"
          multiple
          accept="application/pdf,.pdf"
          className="hidden"
          aria-label="Open PDFs from this computer"
          onChange={(e) => {
            const chosen = [...(e.target.files ?? [])];
            if (chosen.length > 0) onFiles(chosen);
            e.target.value = '';
          }}
        />
        {files.length === 1 && current === files[0].id && (
          <span className="max-w-52 truncate font-mono text-xs text-zinc-600" title={files[0].name}>
            {files[0].name}
          </span>
        )}
        {(files.length > 1 || (files.length === 1 && current !== files[0].id)) && (
          <select
            aria-label="Open files"
            className="h-8 max-w-56 truncate rounded-md border border-zinc-300 bg-white px-2 font-mono text-xs"
            value={files.some((f) => f.id === current) ? current! : ''}
            onChange={(e) => e.target.value && onSwitch(e.target.value)}
          >
            {!files.some((f) => f.id === current) && <option value="">Your files ({files.length})</option>}
            {files.map((f, i) => (
              <option key={f.id} value={f.id}>
                {files.length > 1 ? `${i + 1}. ` : ''}{f.name}
              </option>
            ))}
          </select>
        )}
        {files.length > 1 && (
          <button type="button" className="btn" onClick={exporting ? onCancelExport : onExport}>
            {exporting ? `Cancel export (${exporting})` : `Export ${files.length} files (.zip)`}
          </button>
        )}
      </div>

      <nav className="flex items-center gap-0.5" aria-label="Pages">
        <button type="button" className="icon-btn" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          <ChevronLeft className="size-4" />
        </button>
        <span className="min-w-12 text-center font-mono text-xs tabular-nums">
          {page} / {pageCount || 1}
        </span>
        <button type="button" className="icon-btn" aria-label="Next page" disabled={page >= pageCount} onClick={() => onPage(page + 1)}>
          <ChevronRight className="size-4" />
        </button>
      </nav>

      <span className="flex items-center gap-1.5 text-xs whitespace-nowrap text-zinc-600 sm:ml-auto" title="The PDF is read by code running in this tab. It is never sent anywhere.">
        <ShieldCheck className="size-3.5 text-emerald-600" aria-hidden="true" />
        100% Local · 0 bytes uploaded
      </span>
    </header>
  );
}
