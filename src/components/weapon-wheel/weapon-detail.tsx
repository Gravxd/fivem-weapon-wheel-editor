import { useEffect, useRef, useState } from 'react';
import { Download, Loader2, Save, Trash2 } from 'lucide-react';
import { Button, Modal, Notice } from '@/components/ui';
import { previewFor, pngFor } from '@/lib/gfx/project';
import { prepareImage } from '@/lib/gfx/ops';
import type { PreparedImage, Project, SlotInfo, Weapon } from '@/lib/gfx/types';
import { saveBlob } from './download';
import { ImageDrop } from './image-drop';
import { cleanName, nameProblem } from './name';

export type WeaponChanges = { name: string | null; image: PreparedImage | null };

export function WeaponDetail({ weapon, project, weapons, slots, working, onSave, onRemove, onClose }: {
  weapon: Weapon;
  project: Project;
  weapons: Weapon[];
  slots: SlotInfo[];
  working: boolean;
  onSave: (changes: WeaponChanges) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const attempt = useRef(0);
  const [preview, setPreview] = useState<{ url: string; width: number; height: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [image, setImage] = useState<PreparedImage | null>(null);
  const [name, setName] = useState(weapon.title);
  const [problem, setProblem] = useState<string | null>(null);

  const renamable = weapon.kind !== 'atlas';
  const renamed = renamable && cleanName(name) !== weapon.title;
  const nameError = renamed ? nameProblem(name, weapons, weapon.hash) : null;
  const changed = renamed || Boolean(image);
  const wedges = weapon.slots.map(s => slots.find(each => each.name === s)?.label ?? s);

  useEffect(() => {
    if (weapon.blank) return;
    let url: string | null = null;
    let live = true;
    setFailed(false);

    previewFor(project, weapon.hash)
      .then(result => {
        url = result.url;
        if (live) setPreview(result);
        else URL.revokeObjectURL(result.url);
      })
      .catch(() => { if (live) setFailed(true); });

    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [project, weapon]);

  async function pick(file: File) {
    setProblem(null);
    const mine = (attempt.current += 1);
    try {
      const result = await prepareImage(file);
      if (attempt.current === mine) setImage(result);
    } catch (error: unknown) {
      if (attempt.current === mine) setProblem(error instanceof Error ? error.message : 'That image could not be read.');
    }
  }

  async function savePng() {
    try {
      const bytes = await pngFor(project, weapon.hash);
      saveBlob(new Blob([bytes as BlobPart], { type: 'image/png' }), `${weapon.title}.png`);
    } catch (error: unknown) {
      setProblem(error instanceof Error ? error.message : 'That icon could not be saved.');
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={<span className="font-mono">{weapon.title}</span>}
      subtitle={[weapon.kind === 'atlas' ? 'Base Game' : null, ...wedges].filter(Boolean).join(' · ') || undefined}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={savePng} disabled={weapon.blank || working} className="mr-auto">
            <Download className="size-3.5" aria-hidden />
            Save PNG
          </Button>
          <Button variant="danger" size="sm" onClick={onRemove} disabled={weapon.blank || working}>
            <Trash2 className="size-3.5" aria-hidden />
            Remove
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => onSave({ name: renamed ? cleanName(name) : null, image })}
            disabled={!changed || Boolean(nameError) || working}
          >
            {working ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Save className="size-3.5" aria-hidden />}
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <ImageDrop
          image={image}
          onFile={pick}
          current={{
            url: preview?.url ?? null,
            width: preview?.width ?? null,
            height: preview?.height ?? null,
            fallback: failed ? <span className="text-xs text-muted">No preview</span> : undefined,
          }}
        />

        <div>
          <label className="text-xs font-medium text-foreground">
            Name
            <input
              value={name}
              onChange={event => setName(event.target.value.toUpperCase())}
              disabled={!renamable}
              spellCheck={false}
              autoComplete="off"
              aria-invalid={Boolean(nameError)}
              className="mt-1.5 block w-full rounded-md border border-line-bright bg-surface-2 px-3 py-2 font-mono text-sm text-foreground focus:border-accent/60 focus:outline-none disabled:opacity-60 aria-invalid:border-red-700"
            />
          </label>
          {nameError ? <p className="mt-1.5 text-xs text-red-300">{nameError}</p> : null}
        </div>

        {problem ? <Notice tone="error">{problem}</Notice> : null}
      </div>
    </Modal>
  );
}
