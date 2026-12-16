import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Download, FileArchive, Plus, RotateCcw, Search, X } from 'lucide-react';
import { Button, Modal } from '@/components/ui';
import { cn, formatBytes } from '@/lib/utils';
import { attachYtd, open, pngFor, summarise, thumbnailFor } from '@/lib/gfx/project';
import { applyPlan, planAdd, planDelete, planDropUnused, planFix, planReplace, planUseCharacter, prepareImage } from '@/lib/gfx/ops';
import { zip } from '@/lib/zip';
import type { Fix, Plan, Project, Weapon } from '@/lib/gfx/types';
import { Compare } from './compare';
import { Editor } from './editor';
import { Intake } from './intake';
import { Problems } from './problems';
import { ThumbStore } from './thumbs';
import { WeaponDetail, type WeaponChanges } from './weapon-detail';
import { WeaponGrid } from './weapon-grid';
import { saveBlob } from './download';

const MAX_FILE_BYTES = 128 * 1024 * 1024;
const UNDO_DEPTH = 10;

const FILTERS = [
  { id: 'yours', label: 'Yours' },
  { id: 'game', label: 'Base Game' },
  { id: 'all', label: 'All' },
] as const;

type FilterId = (typeof FILTERS)[number]['id'];

type Step = (doc: unknown, index: unknown) => Plan | Promise<Plan>;

type Dialog =
  | { kind: 'none' }
  | { kind: 'detail'; weapon: Weapon }
  | { kind: 'add' }
  | { kind: 'compare'; name: string }
  | { kind: 'closing' };

function safeName(title: string, hash: number) {
  const cleaned = title.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._]+/, '');
  return cleaned || `INT${hash}`;
}

function matches(weapon: Weapon, filter: FilterId) {
  if (weapon.blank) return false;
  if (filter === 'yours') return weapon.kind === 'embedded';
  if (filter === 'game') return weapon.kind === 'atlas';
  return true;
}

export function WeaponWheelTool() {
  const [project, setProject] = useState<Project | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [history, setHistory] = useState<Uint8Array[]>([]);
  const [filter, setFilter] = useState<FilterId>('yours');
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState<Dialog>({ kind: 'none' });

  const store = useMemo(
    () => new ThumbStore(hash => thumbnailFor(project as Project, hash)),
    [project],
  );
  useEffect(() => () => store.clear(), [store]);

  const summary = useMemo(() => (project ? summarise(project) : null), [project]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const takeFiles = useCallback(async (files: File[]) => {
    setProblem(null);
    setBusy('Reading');

    try {
      let next: Project | null = null;
      const ordered = [...files].sort((a, b) => Number(/\.ytd$/i.test(a.name)) - Number(/\.ytd$/i.test(b.name)));

      for (const file of ordered) {
        if (file.size > MAX_FILE_BYTES) throw new Error(`${file.name} is too big (${formatBytes(file.size)}).`);
        const bytes = new Uint8Array(await file.arrayBuffer());
        const head = String.fromCharCode(...bytes.subarray(0, 4));

        if (head.startsWith('RSC7')) {
          const target: Project | null = next ?? project;
          if (!target) throw new Error('Add hud.gfx first.');
          await attachYtd(target, bytes, file.name);
          next = { ...target };
          continue;
        }

        await new Promise(resolve => setTimeout(resolve, 0));
        next = open(bytes, file.name);
      }

      if (!next) throw new Error('That is not a .gfx or .ytd file.');
      if (next.bytes !== project?.bytes) {
        setHistory([]);
        setDirty(false);
      }
      setProject(next);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'That file could not be read.';
      if (project) toast.error(message);
      else setProblem(message);
    } finally {
      setBusy(null);
    }
  }, [project]);

  const commit = useCallback(async (title: string, steps: Step[]) => {
    if (!project) return;
    setWorking(true);

    try {
      await new Promise(resolve => setTimeout(resolve, 0));
      let { bytes, doc, index } = project;
      for (const step of steps) {
        ({ bytes, doc, index } = applyPlan(doc, await step(doc, index)));
      }
      setHistory(previous => [...previous, project.bytes].slice(-UNDO_DEPTH));
      setProject({ ...project, bytes, doc, index });
      setDirty(true);
      setDialog({ kind: 'none' });
      toast.success(title);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'That change could not be made.');
    } finally {
      setWorking(false);
    }
  }, [project]);

  const undo = useCallback(() => {
    const previous = history[history.length - 1];
    if (!project || !previous) return;

    const restored = open(previous, project.fileName);
    restored.ytd = project.ytd;
    setProject(restored);
    setHistory(rest => rest.slice(0, -1));
    setDirty(history.length > 1);
    toast.success('Undone');
  }, [history, project]);

  const visible = useMemo(() => {
    if (!summary) return [];
    const needle = query.trim().toLowerCase();
    return summary.weapons.filter(weapon => matches(weapon, filter)
      && (!needle || weapon.title.toLowerCase().includes(needle)));
  }, [summary, filter, query]);

  if (!project || !summary) {
    return <Intake busy={busy} problem={problem} onFiles={takeFiles} />;
  }

  const counts = {
    yours: summary.weapons.filter(w => matches(w, 'yours')).length,
    game: summary.weapons.filter(w => matches(w, 'game')).length,
    all: summary.weapons.filter(w => matches(w, 'all')).length,
  };

  function saveGfx() {
    if (!project) return;
    saveBlob(new Blob([project.bytes as BlobPart], { type: 'application/octet-stream' }), project.fileName);
    setDirty(false);
  }

  async function savePngs() {
    if (!project || !visible.length) return;

    setWorking(true);
    try {
      const files: { name: string; bytes: Uint8Array }[] = [];
      const used = new Set<string>();

      for (let i = 0; i < visible.length; i++) {
        const weapon = visible[i];
        setBusy(`Saving ${i + 1} of ${visible.length}`);
        const base = safeName(weapon.title, weapon.hash);
        const name = used.has(`${base}.png`) ? `${base}-${weapon.hash}.png` : `${base}.png`;
        used.add(name);
        try {
          files.push({ name, bytes: await pngFor(project, weapon.hash) });
        } catch {}
      }

      if (!files.length) throw new Error('None of those could be saved.');
      saveBlob(new Blob([zip(files) as BlobPart], { type: 'application/zip' }), 'weapon-icons.zip');
      toast.success(`Saved ${files.length} icon${files.length === 1 ? '' : 's'}`);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Those could not be saved.');
    } finally {
      setBusy(null);
      setWorking(false);
    }
  }

  async function saveWeapon(weapon: Weapon, { name, image }: WeaponChanges) {
    if (!project) return;

    if (!name) {
      if (image) await commit(`Updated ${weapon.title}`, [(doc, index) => planReplace(doc, index, { hash: weapon.hash, image })]);
      return;
    }

    // There is no rename in the format, so re-add under the new name and drop the old one
    let icon = image;
    if (!icon) {
      try {
        icon = await prepareImage(new Blob([await pngFor(project, weapon.hash) as BlobPart]), { fit: false });
      } catch (error: unknown) {
        toast.error(error instanceof Error ? error.message : 'That icon could not be read.');
        return;
      }
    }
    const art = icon;
    await commit(`Renamed to ${name}`, [
      (doc, index) => planAdd(doc, index, { name, image: art, slots: weapon.slots }),
      (doc, index) => planDelete(doc, index, { hash: weapon.hash }),
    ]);
  }

  function fix(item: Fix) {
    void commit('Fixed', [(doc, index) => planFix(doc, index, item)]);
  }

  function closeFile() {
    if (dirty) {
      setDialog({ kind: 'closing' });
      return;
    }
    discard();
  }

  function discard() {
    setProject(null);
    setHistory([]);
    setDirty(false);
    setQuery('');
    setFilter('yours');
    setDialog({ kind: 'none' });
  }

  return (
    <div
      className="grid gap-5"
      onDragOver={event => event.preventDefault()}
      onDrop={event => {
        event.preventDefault();
        const files = Array.from(event.dataTransfer.files).filter(f => /\.(gfx|ytd)$/i.test(f.name));
        if (files.length) void takeFiles(files);
      }}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-line bg-surface px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="truncate font-mono text-xs text-foreground">
            {summary.fileName}{dirty ? <span className="text-tertiary"> •</span> : null}
          </p>
          <p className="mt-1 text-xs text-muted">
            {formatBytes(summary.fileBytes)}{summary.ytdName ? ` · ${summary.ytdName}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={undo} disabled={!history.length || working}>
            <RotateCcw className="size-3.5" aria-hidden />
            Undo
          </Button>
          <Button size="sm" onClick={closeFile} disabled={working}>
            <X className="size-3.5" aria-hidden />
            Close
          </Button>
          <Button size="sm" onClick={() => setDialog({ kind: 'add' })} disabled={working}>
            <Plus className="size-3.5" aria-hidden />
            Add icon
          </Button>
          <Button variant="primary" size="sm" onClick={saveGfx} disabled={working}>
            <Download className="size-3.5" aria-hidden />
            Download {summary.fileName}
          </Button>
        </div>
      </div>

      <Problems
        problems={summary.problems}
        onFix={fix}
        onCompare={name => setDialog({ kind: 'compare', name })}
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted" aria-hidden />
          <input
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Search"
            spellCheck={false}
            aria-label="Search weapons"
            className="w-full rounded-md border border-line-bright bg-surface-2 py-1.5 pl-8 pr-3 text-sm text-foreground placeholder:text-muted/70 focus:border-accent/60 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap gap-1">
          {FILTERS.map(each => (
            <button
              key={each.id}
              type="button"
              onClick={() => setFilter(each.id)}
              aria-pressed={filter === each.id}
              className={cn(
                'rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors',
                filter === each.id
                  ? 'border-accent/50 bg-accent-dim text-tertiary'
                  : 'border-line bg-surface-2 text-muted hover:border-line-bright hover:text-foreground',
              )}
            >
              {each.label} <span className="opacity-60">{counts[each.id]}</span>
            </button>
          ))}
        </div>

        <Button size="sm" onClick={savePngs} disabled={working || !visible.length}>
          <FileArchive className="size-3.5" aria-hidden />
          Save as PNGs
        </Button>
      </div>

      {filter === 'game' && !summary.ytdName ? (
        <p className="text-xs text-muted">Drop hud.ytd in to preview Base Game icons.</p>
      ) : null}

      {busy ? <p className="text-xs text-muted" aria-live="polite">{busy}</p> : null}

      <WeaponGrid
        weapons={visible}
        slots={summary.slots}
        store={store}
        onOpen={weapon => setDialog({ kind: 'detail', weapon })}
      />

      {dialog.kind === 'detail' ? (
        <WeaponDetail
          key={dialog.weapon.hash}
          weapon={dialog.weapon}
          project={project}
          weapons={summary.weapons}
          slots={summary.slots}
          working={working}
          onClose={() => setDialog({ kind: 'none' })}
          onSave={changes => void saveWeapon(dialog.weapon, changes)}
          onRemove={() => void commit(`Removed ${dialog.weapon.title}`, [
            (doc, index) => planDelete(doc, index, { hash: dialog.weapon.hash }),
          ])}
        />
      ) : null}

      {dialog.kind === 'add' ? (
        <Editor
          weapons={summary.weapons}
          slots={summary.slots}
          working={working}
          onClose={() => setDialog({ kind: 'none' })}
          onAdd={(name, image, slots) => void commit(`Added ${name}`, [
            (doc, index) => planAdd(doc, index, { name, image, slots }),
          ])}
        />
      ) : null}

      {dialog.kind === 'compare' ? (
        <Compare
          project={project}
          name={dialog.name}
          onClose={() => setDialog({ kind: 'none' })}
          onUse={(hash, characterId, others) => void commit(`Kept that image for ${dialog.name}`, [
            ...(hash !== null ? [(doc: unknown, index: unknown) => planUseCharacter(doc, index, { hash, characterId })] : []),
            (doc, index) => planDropUnused(doc, index, { characterIds: others }),
          ])}
        />
      ) : null}

      {dialog.kind === 'closing' ? (
        <Modal
          open
          onClose={() => setDialog({ kind: 'none' })}
          title="Close without downloading?"
          subtitle="Your changes will be lost."
          footer={
            <>
              <Button variant="ghost" size="sm" onClick={() => setDialog({ kind: 'none' })}>
                Cancel
              </Button>
              <Button variant="danger" size="sm" onClick={discard}>
                Discard
              </Button>
              <Button variant="primary" size="sm" onClick={() => { saveGfx(); discard(); }}>
                <Download className="size-3.5" aria-hidden />
                Download
              </Button>
            </>
          }
        >
          {null}
        </Modal>
      ) : null}
    </div>
  );
}
