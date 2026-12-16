import { useRef, useState } from 'react';
import { FileUp, Loader2 } from 'lucide-react';
import { Notice } from '@/components/ui';
import { cn } from '@/lib/utils';
import { isSupported } from '@/lib/gfx/deflate';

export function Intake({ busy, problem, onFiles }: {
  busy: string | null;
  problem: string | null;
  onFiles: (files: File[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const usable = isSupported();

  function take(list: FileList | null) {
    const files = Array.from(list ?? []);
    if (files.length) onFiles(files);
  }

  if (!usable) {
    return (
      <Notice tone="error">
        This browser is not supported. Use a current version of Chrome, Edge, Firefox or Safari.
      </Notice>
    );
  }

  return (
    <div className="grid gap-4">
      <div
        onDragOver={event => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={event => { event.preventDefault(); setDragging(false); take(event.dataTransfer.files); }}
        className={cn(
          'rounded-xl border border-dashed transition-colors',
          dragging ? 'border-accent bg-accent-dim/40' : 'border-line-bright bg-surface/60',
        )}
      >
        <input
          ref={input}
          type="file"
          multiple
          accept=".gfx,.ytd"
          className="sr-only"
          onChange={event => { take(event.target.files); event.target.value = ''; }}
        />
        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={() => input.current?.click()}
          className="flex w-full flex-col items-center gap-3 px-6 py-16 text-center disabled:opacity-60"
        >
          {busy ? (
            <>
              <Loader2 className="size-6 animate-spin text-muted" aria-hidden />
              <span className="text-sm text-foreground">{busy}</span>
            </>
          ) : (
            <>
              <FileUp className="size-6 text-muted" aria-hidden />
              <span className="text-sm text-foreground">Drop hud.gfx here, or click to pick it</span>
              <span className="max-w-sm text-xs leading-relaxed text-muted">
                Add hud.ytd too to preview Base Game icons.
              </span>
            </>
          )}
        </button>
      </div>

      {problem ? <Notice tone="error">{problem}</Notice> : null}
    </div>
  );
}
