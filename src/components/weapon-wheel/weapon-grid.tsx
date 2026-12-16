import { memo, useCallback, useEffect, useSyncExternalStore } from 'react';
import { Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui';
import type { SlotInfo, Weapon } from '@/lib/gfx/types';
import type { ThumbStore } from './thumbs';

const NO_THUMB = undefined;

function useThumb(store: ThumbStore, hash: number) {
  return useSyncExternalStore(
    useCallback(notify => store.subscribe(hash, notify), [store, hash]),
    useCallback(() => store.get(hash), [store, hash]),
    () => NO_THUMB,
  );
}

const WeaponCard = memo(function WeaponCard({ weapon, store, slots, onOpen }: {
  weapon: Weapon;
  store: ThumbStore;
  slots: SlotInfo[];
  onOpen: (weapon: Weapon) => void;
}) {
  const thumb = useThumb(store, weapon.hash);
  const wedges = weapon.slots.map(name => slots.find(s => s.name === name)?.label ?? name);

  return (
    <button
      type="button"
      onClick={() => onOpen(weapon)}
      className="group flex flex-col overflow-hidden rounded-lg border border-line bg-surface text-left transition-colors hover:border-line-bright hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <span className="checkerboard relative flex h-28 items-center justify-center overflow-hidden border-b border-line">
        {thumb?.url ? (
          <img src={thumb.url} alt="" className="max-h-24 max-w-full object-contain" draggable={false} />
        ) : thumb?.error ? (
          <span className="px-3 text-center text-[10px] leading-tight text-muted">No preview</span>
        ) : (
          <Loader2 className="size-4 animate-spin text-muted/50" aria-hidden />
        )}
        {weapon.kind === 'embedded' && weapon.width && weapon.height ? (
          <span className="absolute bottom-1.5 right-1.5 rounded bg-background/80 px-1 font-mono text-[10px] font-medium text-foreground/80">
            {weapon.width}×{weapon.height}
          </span>
        ) : null}
      </span>

      <span className="flex min-w-0 flex-1 flex-col gap-1.5 p-2.5">
        <span className="truncate font-mono text-xs font-semibold text-foreground" title={weapon.title}>
          {weapon.title}
        </span>
        {wedges.length ? (
          <span className="flex flex-wrap gap-1">
            {wedges.map(label => <Badge key={label}>{label}</Badge>)}
          </span>
        ) : null}
      </span>
    </button>
  );
});

export function WeaponGrid({ weapons, slots, store, onOpen }: {
  weapons: Weapon[];
  slots: SlotInfo[];
  store: ThumbStore;
  onOpen: (weapon: Weapon) => void;
}) {
  useEffect(() => {
    store.want(weapons.map(w => w.hash));
  }, [store, weapons]);

  if (!weapons.length) {
    return (
      <p className="rounded-lg border border-dashed border-line px-4 py-10 text-center text-sm text-muted">
        Nothing here.
      </p>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {weapons.map(weapon => (
        <WeaponCard key={weapon.hash} weapon={weapon} store={store} slots={slots} onOpen={onOpen} />
      ))}
    </div>
  );
}
