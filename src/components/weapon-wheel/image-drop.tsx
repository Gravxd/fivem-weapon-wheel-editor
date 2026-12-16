import { useMemo, useRef, useState, type ReactNode } from 'react';
import { ImagePlus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { toDataUrl } from '@/lib/gfx/images';
import type { PreparedImage } from '@/lib/gfx/types';

const ACCEPT = 'image/png,image/webp,image/jpeg,image/gif,image/bmp';

/** Shows `current` (or the picked image) with its size in the corner; click or drop to swap it. */
export function ImageDrop({ image, current, onFile }: {
  image: PreparedImage | null;
  current?: { url: string | null; width: number | null; height: number | null; fallback?: ReactNode };
  onFile: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const picked = useMemo(
    () => (image ? toDataUrl(image.rgba, image.width, image.height) : null),
    [image],
  );
  const url = picked ?? current?.url ?? null;
  const width = image?.width ?? current?.width;
  const height = image?.height ?? current?.height;

  return (
    <button
      type="button"
      onClick={() => input.current?.click()}
      onDragOver={event => { event.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={event => {
        event.preventDefault();
        setDragging(false);
        const file = event.dataTransfer.files[0];
        if (file) onFile(file);
      }}
      className={cn(
        'checkerboard group relative flex h-52 w-full items-center justify-center overflow-hidden rounded-lg border transition-colors',
        dragging ? 'border-accent' : 'border-line hover:border-line-bright',
      )}
    >
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        onChange={event => {
          const file = event.target.files?.[0];
          if (file) onFile(file);
          event.target.value = '';
        }}
      />

      {url ? (
        <img src={url} alt="" className="max-h-48 max-w-full object-contain" draggable={false} />
      ) : current?.fallback ?? (
        <span className="flex flex-col items-center gap-2 text-sm text-foreground">
          <ImagePlus className="size-5 text-muted" aria-hidden />
          Drop an image here, or click to pick one
        </span>
      )}

      {url && width && height ? (
        <span className="absolute bottom-2 right-2 rounded bg-background/80 px-1.5 py-0.5 font-mono text-[11px] font-medium text-foreground/80">
          {width}×{height}
        </span>
      ) : null}

      {url ? (
        <span className="absolute inset-0 flex items-center justify-center bg-background/60 text-xs text-foreground opacity-0 transition-opacity group-hover:opacity-100">
          Click or drop to change image
        </span>
      ) : null}
    </button>
  );
}
