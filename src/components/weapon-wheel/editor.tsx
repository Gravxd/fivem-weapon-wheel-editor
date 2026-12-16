import { useRef, useState } from 'react';
import { Loader2, Plus } from 'lucide-react';
import { Button, Modal, Notice } from '@/components/ui';
import { cn } from '@/lib/utils';
import { prepareImage } from '@/lib/gfx/ops';
import { isVehicleWeapon } from '@/lib/gfx/weapon-names';
import type { PreparedImage, SlotInfo, Weapon } from '@/lib/gfx/types';
import { ImageDrop } from './image-drop';
import { cleanName, nameProblem } from './name';

export function Editor({ weapons, slots, working, onAdd, onClose }: {
  weapons: Weapon[];
  slots: SlotInfo[];
  working: boolean;
  onAdd: (name: string, image: PreparedImage, slots: string[]) => void;
  onClose: () => void;
}) {
  const attempt = useRef(0);
  const [name, setName] = useState('');
  const [image, setImage] = useState<PreparedImage | null>(null);
  const [wedges, setWedges] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  const nameError = name ? nameProblem(name, weapons) : null;
  const vehicle = isVehicleWeapon(cleanName(name));

  async function pick(file: File) {
    if (!name) {
      const guess = file.name.replace(/\.[^.]+$/, '').toUpperCase().replace(/[^A-Z0-9_]+/g, '_');
      if (/WEAPON_/.test(guess)) setName(guess);
    }

    setProblem(null);
    const mine = (attempt.current += 1);
    try {
      const result = await prepareImage(file);
      if (attempt.current === mine) setImage(result);
    } catch (error: unknown) {
      if (attempt.current !== mine) return;
      setImage(null);
      setProblem(error instanceof Error ? error.message : 'That image could not be read.');
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Add icon"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => image && onAdd(cleanName(name), image, vehicle ? [] : wedges)}
            disabled={!image || !name || Boolean(nameError) || working}
          >
            {working ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Plus className="size-3.5" aria-hidden />}
            Add
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        <ImageDrop image={image} onFile={pick} />

        <div>
          <label className="text-xs font-medium text-foreground">
            Name
            <input
              value={name}
              onChange={event => setName(event.target.value.toUpperCase())}
              spellCheck={false}
              autoComplete="off"
              placeholder="WEAPON_SOMETHING"
              aria-invalid={Boolean(nameError)}
              className="mt-1.5 block w-full rounded-md border border-line-bright bg-surface-2 px-3 py-2 font-mono text-sm text-foreground placeholder:text-muted/60 focus:border-accent/60 focus:outline-none aria-invalid:border-red-700"
            />
          </label>
          {nameError ? <p className="mt-1.5 text-xs text-red-300">{nameError}</p> : null}
        </div>

        {!vehicle ? (
          <fieldset>
            <legend className="text-xs font-medium text-foreground">Wheel slot</legend>
            <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {slots.map(slot => (
                <label
                  key={slot.name}
                  className={cn(
                    'flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-2 text-xs transition-colors',
                    wedges.includes(slot.name)
                      ? 'border-accent/50 bg-accent-dim text-tertiary'
                      : 'border-line bg-surface-2 text-muted hover:border-line-bright',
                  )}
                >
                  <input
                    type="checkbox"
                    checked={wedges.includes(slot.name)}
                    onChange={event => setWedges(current => (
                      event.target.checked
                        ? [...current, slot.name]
                        : current.filter(each => each !== slot.name)
                    ))}
                    className="size-3.5 accent-accent"
                  />
                  <span className="truncate">{slot.label}</span>
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}

        {problem ? <Notice tone="error">{problem}</Notice> : null}
      </div>
    </Modal>
  );
}
