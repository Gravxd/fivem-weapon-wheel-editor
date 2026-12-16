import { useEffect, useMemo, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { Badge, Button, Modal } from '@/components/ui';
import { formatBytes } from '@/lib/utils';
import { describeDuplicate, previewForCharacter } from '@/lib/gfx/project';
import type { Duplicate, DuplicateEntry, Project } from '@/lib/gfx/types';

type Shot = { url: string; width: number; height: number };

function Entry({ entry, shot, canKeep, onKeep }: {
  entry: DuplicateEntry;
  shot: Shot | null | undefined;
  canKeep: boolean;
  onKeep: () => void;
}) {
  const showing = entry.placedBy.some(place => place.reached);

  return (
    <div className="flex flex-col overflow-hidden rounded-lg border border-line bg-surface-2">
      <div className="checkerboard relative flex h-40 items-center justify-center border-b border-line">
        {entry.kind === 'broken' ? (
          <p className="px-4 text-center text-xs text-muted">No image</p>
        ) : shot ? (
          <img src={shot.url} alt="" className="max-h-36 max-w-full object-contain" />
        ) : shot === null ? (
          <p className="px-4 text-center text-xs text-muted">No preview</p>
        ) : (
          <Loader2 className="size-4 animate-spin text-muted/60" aria-hidden />
        )}
        {entry.width && entry.height ? (
          <span className="absolute bottom-2 right-2 rounded bg-background/80 px-1.5 py-0.5 font-mono text-[11px] font-medium text-foreground/80">
            {entry.width}×{entry.height}
          </span>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2 p-3">
        {showing ? <Badge tone="accent">Showing in game</Badge> : <Badge>Not showing</Badge>}
        {entry.bytes ? <span className="text-xs text-muted">{formatBytes(entry.bytes)}</span> : null}
        {canKeep ? (
          <Button variant="primary" size="sm" onClick={onKeep} className="ml-auto">
            <Check className="size-3.5" aria-hidden />
            Keep this one
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function Compare({ project, name, onUse, onClose }: {
  project: Project;
  name: string;
  onUse: (hash: number | null, characterId: number, others: number[]) => void;
  onClose: () => void;
}) {
  const [shots, setShots] = useState<Record<number, Shot | null>>({});
  const duplicate: Duplicate = useMemo(() => describeDuplicate(project, name), [project, name]);

  useEffect(() => {
    let live = true;
    const made: string[] = [];

    Promise.all(duplicate.entries.map(async entry => {
      if (entry.kind === 'broken') return;
      try {
        const shot = await previewForCharacter(project, entry.characterId);
        made.push(shot.url);
        if (live) setShots(current => ({ ...current, [entry.characterId]: shot }));
      } catch {
        if (live) setShots(current => ({ ...current, [entry.characterId]: null }));
      }
    }));

    return () => {
      live = false;
      for (const url of made) URL.revokeObjectURL(url);
    };
  }, [project, duplicate]);

  const entries = duplicate.entries;
  const targetHash = entries.find(entry => entry.hash !== null)?.hash ?? null;

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={<span className="font-mono">{name}</span>}
      subtitle="This weapon has more than one image. Keep one and the others stop being used."
      footer={<Button variant="ghost" size="sm" onClick={onClose}>Close</Button>}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {entries.map(entry => {
          const others = entries.map(e => e.characterId).filter(id => id !== entry.characterId);
          const needsRepoint = targetHash !== null && entries.some(e => e.characterId !== entry.characterId && e.placedBy.length > 0);
          return (
            <Entry
              key={entry.characterId}
              entry={entry}
              shot={shots[entry.characterId]}
              canKeep={entry.kind !== 'broken' && entries.length > 1}
              onKeep={() => onUse(needsRepoint ? targetHash : null, entry.characterId, others)}
            />
          );
        })}
      </div>
    </Modal>
  );
}
