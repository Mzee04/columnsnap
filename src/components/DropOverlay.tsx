import { useEffect, useRef, useState } from 'react';

/** Accepts a PDF dropped anywhere on the window. */
export function DropOverlay({ onFile }: { onFile: (f: File) => void }) {
  const [active, setActive] = useState(false);
  const depth = useRef(0);
  useEffect(() => {
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current++;
      setActive(true);
    };
    const over = (e: DragEvent) => hasFiles(e) && e.preventDefault();
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setActive(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current = 0;
      setActive(false);
      const file = e.dataTransfer?.files[0];
      if (file) onFile(file);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, [onFile]);
  if (!active) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-50 bg-white/85 p-6">
      <div className="flex size-full flex-col items-center justify-center rounded-lg border-2 border-dashed border-emerald-600">
        <p className="text-xl font-semibold">Drop the PDF to open it</p>
        <p className="mt-1 text-zinc-600">It stays on this computer.</p>
      </div>
    </div>
  );
}
