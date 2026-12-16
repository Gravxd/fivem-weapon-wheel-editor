/** Keyed by weapon hash, not symbol name: the two sets only partly overlap. */
import { Buffer } from './buffer';
import * as gfx from './gfx';
import * as images from './images';
import { buildTable, signedHash, describeSlot } from './weapon-names';
import { readYtd, decodeTexture } from './ytd';

const COMFORTABLE_WIDTH = 600;
const COMFORTABLE_HEIGHT = 320;
const THUMB_WIDTH = 190;

export function open(input, fileName = 'hud.gfx') {
  const bytes = Buffer.from(input);
  const doc = gfx.parse(bytes);
  return { bytes, doc, index: gfx.index(doc), fileName, atlases: new Map(), ytd: null };
}

function nameTable(index) {
  const table = buildTable();
  for (const exported of index.exportEntries) {
    const key = signedHash(exported.name);
    if (!table.has(key)) table.set(key, { name: exported.name, source: 'symbol' });
  }
  return table;
}

export function summarise(project) {
  const { doc, index } = project;
  const table = nameTable(index);
  const shared = new Map();
  for (const w of index.weapons) if (w.icon) shared.set(w.icon.characterId, (shared.get(w.icon.characterId) || 0) + 1);
  // A sprite drawn by several weapons is named after one of them, so its name says nothing about the rest
  const symbolOf = id => (shared.get(id) > 1 ? null : index.exportEntries.find(e => e.id === id)?.name || null);

  const weapons = index.weapons.map(weapon => {
    const known = table.get(weapon.hash);
    const icon = weapon.icon;
    const symbol = icon ? symbolOf(icon.characterId) : null;

    return {
      hash: weapon.hash,
      label: weapon.label,
      name: known?.name || null,
      nameSource: known?.source || null,
      symbol,
      title: known?.name || symbol || weapon.label,
      slots: [...new Set(weapon.slots)].sort(),
      inMaster: weapon.inMaster,
      blank: weapon.blank,
      kind: icon ? icon.kind : 'blank',
      width: icon?.width || null,
      height: icon?.height || null,
      atlas: icon?.atlas || null,
      bytes: icon?.kind === 'embedded' ? doc.tags[icon.bitmapTagIndex].raw.length : 0,
      oversized: icon?.kind === 'embedded'
        && (icon.width > COMFORTABLE_WIDTH || icon.height > COMFORTABLE_HEIGHT),
    };
  }).sort((a, b) => a.title.localeCompare(b.title));

  // Per image, not per weapon: shared images would be counted twice
  const counted = new Set();
  let embeddedBytes = 0;
  for (const icon of index.icons) {
    if (icon.kind !== 'embedded' || counted.has(icon.bitmapId)) continue;
    counted.add(icon.bitmapId);
    embeddedBytes += doc.tags[icon.bitmapTagIndex].raw.length;
  }

  const slots = [...index.containers.values()]
    .filter(c => c.name !== 'MASTER_WEAPONS')
    .map(c => {
      const examples = c.frames
        .map(f => table.get(Number(f.label.trim().slice(3)) | 0))
        .filter(Boolean).map(n => n.name).slice(0, 3);
      return { name: c.name, frames: c.frames.length, ...describeSlot(c.name), examples };
    })
    .sort((a, b) => a.slot - b.slot);

  return {
    fileName: project.fileName,
    ytdName: project.ytd?.fileName || null,
    fileBytes: project.bytes.length,
    embeddedBytes,
    counts: {
      total: weapons.length,
      named: weapons.filter(w => w.name).length,
      custom: weapons.filter(w => w.kind === 'embedded').length,
      vanilla: weapons.filter(w => w.kind === 'atlas').length,
      blank: weapons.filter(w => w.blank).length,
      onWheel: weapons.filter(w => w.slots.length).length,
    },
    slots,
    weapons,
    problems: findProblems(project, weapons),
  };
}

function findProblems(project, weapons) {
  const { doc, index } = project;
  const problems = [];
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  const byName = new Map();
  for (const icon of index.icons) {
    if (icon.kind === 'broken') continue;
    if (!byName.has(icon.name)) byName.set(icon.name, []);
    byName.get(icon.name).push(icon);
  }
  for (const [name, group] of byName) {
    if (group.length < 2) continue;
    problems.push({
      id: `duplicate:${name}`,
      severity: 'warn',
      title: `${name} has ${group.length} images`,
      detail: 'Compare them and keep the right one.',
      compare: name,
    });
  }

  for (const container of index.containers.values()) {
    const seen = new Map();
    for (const frame of container.frames) {
      const label = frame.label.trim();
      if (!seen.has(label)) seen.set(label, []);
      seen.get(label).push(frame);
    }
    for (const [label, frames] of seen) {
      if (frames.length < 2) continue;
      const drawn = new Set(frames.flatMap(f => f.places.map(pl => pl.characterId)));
      if (drawn.size < 2) continue;

      const weapon = weapons.find(w => w.label === label);
      const title = weapon?.title || label;
      if (problems.some(p => p.compare === (weapon?.symbol || title))) continue;
      const where = container.name === 'MASTER_WEAPONS' ? 'held icons' : describeSlot(container.name).label;
      problems.push({
        id: `shadowed:${container.name}:${label}`,
        severity: 'warn',
        title: `${title} is in ${where} ${frames.length} times`,
        detail: 'Only the first one shows in game.',
        compare: weapon?.symbol || title,
        hash: weapon?.hash ?? null,
      });
    }
  }

  const used = new Set();
  for (const shape of index.shapes.values()) {
    for (const fill of shape.fills) if (fill.type === 'bitmap') used.add(fill.bitmapId);
  }
  const orphans = [...index.bitmaps.values()].filter(b => !used.has(b.id));
  if (orphans.length) {
    const bytes = orphans.reduce((sum, b) => sum + doc.tags[b.tagIndex].raw.length, 0);
    problems.push({
      id: 'orphans',
      severity: 'info',
      title: `${plural(orphans.length, 'unused image')} (${Math.round(bytes / 1024)} KB)`,
      detail: 'Nothing uses them. Removing them makes the file smaller.',
      fix: { kind: 'drop-orphans', label: 'Remove' },
    });
  }

  const order = { error: 0, warn: 1, info: 2 };
  return problems.sort((a, b) => order[a.severity] - order[b.severity]);
}

export function describeDuplicate(project, name) {
  const { index } = project;
  const table = nameTable(index);
  const key = String(name).toLowerCase();

  const characters = new Set();
  for (const icon of index.icons) {
    if (icon.name.toLowerCase() === key) characters.add(icon.characterId);
  }
  for (const container of index.containers.values()) {
    for (const frame of container.frames) {
      const known = table.get(Number(frame.label.trim().slice(3)) | 0);
      const symbol = index.exportEntries.find(e =>
        frame.places.some(p => p.characterId === e.id))?.name;
      if (known?.name.toLowerCase() !== key && symbol?.toLowerCase() !== key) continue;
      for (const place of frame.places) characters.add(place.characterId);
    }
  }

  const entries = [...characters].sort((a, b) => a - b).map(characterId => {
    const icon = index.icons.find(i => i.characterId === characterId)
      || index.weapons.find(w => w.icon?.characterId === characterId)?.icon
      || { kind: 'broken', reason: 'is not defined anywhere in this file', characterId };

    const placedBy = [];
    for (const container of index.containers.values()) {
      const labels = new Map();
      container.frames.forEach(frame => {
        const label = frame.label.trim();
        if (!labels.has(label)) labels.set(label, frame);
      });
      for (const frame of container.frames) {
        if (!frame.places.some(p => p.characterId === characterId)) continue;
        const label = frame.label.trim();
        placedBy.push({
          container: container.name,
          label,
          wheel: container.name !== 'MASTER_WEAPONS',
          reached: labels.get(label) === frame,
          hash: /^INT(-?\d+)$/.test(label) ? Number(label.slice(3)) | 0 : null,
        });
      }
    }

    return {
      characterId,
      kind: icon.kind,
      reason: icon.reason ?? null,
      width: icon.width ?? null,
      height: icon.height ?? null,
      atlas: icon.atlas ?? null,
      bytes: icon.kind === 'embedded' ? project.doc.tags[icon.bitmapTagIndex].raw.length : 0,
      exported: index.exportEntries.some(e => e.id === characterId && e.name.toLowerCase() === key),
      placedBy,
      onWheel: placedBy.some(p => p.wheel && p.reached),
      whenHeld: placedBy.some(p => !p.wheel && p.reached),
      hash: placedBy.find(p => p.hash !== null)?.hash ?? null,
    };
  });

  return { name, entries };
}

export async function attachYtd(project, bytes, fileName) {
  project.ytd = { dict: await readYtd(bytes), fileName };
  project.atlases.clear();
  return project;
}

export async function pixelsFor(project, hash) {
  const weapon = project.index.weapons.find(w => w.hash === (hash | 0));
  if (!weapon) throw new Error(`Nothing in this file is labelled INT${hash}.`);
  if (!weapon.icon) throw new Error('That frame has no icon on it.');

  const icon = weapon.icon;
  if (icon.kind === 'embedded') {
    const decoded = await gfx.decodeBitmap(project.doc.tags[icon.bitmapTagIndex]);
    return { rgba: decoded.rgba, width: decoded.width, height: decoded.height, kind: 'embedded' };
  }
  return { ...cropAtlas(project, icon), kind: 'atlas' };
}

/** Draws the icon the way the game does: through the fill matrix, which can flip or rotate it on the sheet. */
function cropAtlas(project, icon) {
  if (!project.ytd) throw new Error(`${icon.atlas} lives in hud.ytd, which has not been added.`);
  const { scaleX, scaleY, rotate0, rotate1, translateX, translateY } = icon.matrix;
  const det = scaleX * scaleY - rotate0 * rotate1;
  if (!det || !icon.atlasWidth || !icon.atlasHeight) {
    throw new Error('That icon has a fill which cannot be mapped back to the sheet.');
  }

  const key = icon.atlas.toLowerCase();
  if (!project.atlases.has(key)) project.atlases.set(key, decodeTexture(project.ytd.dict, icon.atlas));
  const atlas = project.atlases.get(key);

  // The .ytd ships the sheet at a different size to the one the .gfx declares
  const kx = atlas.width / icon.atlasWidth;
  const ky = atlas.height / icon.atlasHeight;
  const step = Math.sqrt(Math.abs(det) / (kx * ky));

  const { xMin, yMin, xMax, yMax } = icon.bounds;
  const width = Math.max(1, Math.round((xMax - xMin) / step));
  const height = Math.max(1, Math.round((yMax - yMin) / step));
  const rgba = new Uint8Array(width * height * 4);

  for (let y = 0; y < height; y++) {
    const dy = yMin + (y + 0.5) * step - translateY;
    for (let x = 0; x < width; x++) {
      const dx = xMin + (x + 0.5) * step - translateX;
      const sx = Math.floor(((scaleY * dx - rotate1 * dy) / det) * kx);
      const sy = Math.floor(((-rotate0 * dx + scaleX * dy) / det) * ky);
      if (sx < 0 || sy < 0 || sx >= atlas.width || sy >= atlas.height) continue;
      const from = (sy * atlas.width + sx) * 4;
      rgba.set(atlas.rgba.subarray(from, from + 4), (y * width + x) * 4);
    }
  }

  if (icon.outline) {
    const edges = icon.outline.map(([ax, ay, bx, by]) => [
      (ax - xMin) / step, (ay - yMin) / step, (bx - xMin) / step, (by - yMin) / step,
    ]);
    maskOutside(rgba, width, height, edges);
  }
  return { rgba, width, height };
}

/** Clears every pixel outside the outline, filled even-odd along each row. */
function maskOutside(rgba, width, height, edges) {
  for (let y = 0; y < height; y++) {
    const cy = y + 0.5;
    const xs = [];
    for (const [ax, ay, bx, by] of edges) {
      if ((ay <= cy) !== (by <= cy)) xs.push(ax + ((cy - ay) / (by - ay)) * (bx - ax));
    }
    xs.sort((a, b) => a - b);

    let inside = false, next = 0;
    for (let x = 0; x < width; x++) {
      while (next < xs.length && xs[next] <= x + 0.5) { inside = !inside; next += 1; }
      if (!inside) rgba[(y * width + x) * 4 + 3] = 0;
    }
  }
}

export async function pixelsForCharacter(project, characterId) {
  const icon = project.index.icons.find(i => i.characterId === characterId)
    || project.index.weapons.find(w => w.icon?.characterId === characterId)?.icon;
  if (!icon || icon.kind === 'broken') throw new Error(`Character ${characterId} has no image behind it.`);

  if (icon.kind === 'embedded') {
    const decoded = await gfx.decodeBitmap(project.doc.tags[icon.bitmapTagIndex]);
    return { rgba: decoded.rgba, width: decoded.width, height: decoded.height, kind: 'embedded' };
  }
  return { ...cropAtlas(project, icon), kind: 'atlas' };
}

export async function previewForCharacter(project, characterId) {
  const image = await pixelsForCharacter(project, characterId);
  const shown = images.fitWithin(image.rgba, image.width, image.height, 600, 340);
  return { url: images.toPngUrl(shown.rgba, shown.width, shown.height), width: image.width, height: image.height };
}

export async function thumbnailFor(project, hash) {
  const image = await pixelsFor(project, hash);
  const thumb = images.fitWithin(image.rgba, image.width, image.height, THUMB_WIDTH, 130);
  return images.toPngUrl(thumb.rgba, thumb.width, thumb.height);
}

export async function previewFor(project, hash) {
  const image = await pixelsFor(project, hash);
  const shown = images.fitWithin(image.rgba, image.width, image.height, 900, 500);
  return {
    url: images.toPngUrl(shown.rgba, shown.width, shown.height),
    width: image.width,
    height: image.height,
    source: image.kind,
  };
}

export async function pngFor(project, hash) {
  const image = await pixelsFor(project, hash);
  return images.toPngBytes(image.rgba, image.width, image.height);
}
