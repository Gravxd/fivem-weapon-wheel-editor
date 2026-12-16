import * as gfx from './gfx';
import * as images from './images';
import { signedHash, isVehicleWeapon } from './weapon-names';

const ICON_DEPTH = 1;
const MAX_CHARACTER_ID = 0xfffe;

export function normaliseName(input) {
  const name = String(input || '').trim().toUpperCase().replace(/\s+/g, '_');
  if (!name) throw new Error('An icon needs a name, the weapon it belongs to.');
  if (!/^[A-Z0-9_]+$/.test(name)) {
    throw new Error(`"${name}" has characters a weapon name cannot have. Use letters, numbers and underscores.`);
  }
  if (name.length > 120) throw new Error('That name is too long to be a weapon name.');
  return name;
}

export async function prepareImage(file, { fit = true } = {}) {
  const loaded = await images.loadImage(file);
  const original = { width: loaded.width, height: loaded.height };

  if (!original.width || !original.height) throw new Error('That image has no pixels in it.');
  if (original.width > 8192 || original.height > 8192) {
    throw new Error(`That image is ${original.width} by ${original.height}, which is too big to put in a .gfx.`);
  }

  let { rgba, width, height } = loaded;
  const source = images.artBounds(rgba, width, height);
  const recommended = images.recommendCanvas(source.width, source.height);
  const resized = fit && !(width === recommended.width && height === recommended.height);
  let art = { width: source.width, height: source.height };

  if (resized) {
    const trimmed = images.crop(rgba, width, height, source);
    const padded = images.padInto(trimmed.rgba, trimmed.width, trimmed.height, recommended.width, recommended.height);
    rgba = padded.rgba; width = padded.width; height = padded.height;
    art = { width: recommended.drawnWidth, height: recommended.drawnHeight };
  }

  let opaque = true;
  for (let i = 3; i < rgba.length; i += 4) { if (rgba[i] !== 255) { opaque = false; break; } }

  return { rgba, width, height, original, art, recommended, resized, opaque, name: file.name || 'image' };
}

function placementFor(container, index, width, height, art) {
  const widths = [];
  for (const frame of container.frames) {
    for (const place of frame.places) {
      if (!place.matrix) continue;
      const icon = index.icons.find(i => i.spriteId === place.characterId);
      if (icon?.width) widths.push(Math.abs(icon.width * place.matrix.scaleX));
    }
  }
  widths.sort((a, b) => a - b);
  const target = widths.length ? widths[Math.floor(widths.length / 2)] : width;

  const visible = art?.width || width;
  const scale = Math.max(0.02, Math.min(4, target / visible));

  return {
    scaleX: scale,
    scaleY: scale,
    translateX: -Math.round((width * gfx.TWIP * scale) / 2),
    translateY: -Math.round((height * gfx.TWIP * scale) / 2),
    effectiveWidth: Math.round(visible * scale),
  };
}

function appendFrames(container, entries) {
  const children = [...container.children];
  for (const entry of entries) {
    children.push(
      gfx.makeRemoveTag(ICON_DEPTH),
      gfx.makeFrameLabelTag(entry.label),
      gfx.makePlaceTag(entry.characterId, ICON_DEPTH, entry.matrix),
      gfx.makeShowFrameTag(),
    );
  }
  return gfx.writeSprite({
    ...container,
    frameCount: container.frameCount + entries.length,
    children,
  });
}

function appendFrame(container, label, characterId, matrix) {
  return appendFrames(container, [{ label, characterId, matrix }]);
}

function fillFrame(container, label, characterId, matrix) {
  const frame = container.frames.find(f => f.label.trim() === label);
  if (!frame) throw new Error(`${container.name} has no frame labelled ${label}.`);
  if (frame.places.length) throw new Error(`${label} in ${container.name} already draws something.`);

  const children = [...container.children];
  children.splice(frame.labelAt + 1, 0, gfx.makePlaceTag(characterId, ICON_DEPTH, matrix));

  const showAt = children.findIndex((c, i) => i > frame.labelAt && c.tag === gfx.TAG.SHOW_FRAME);
  if (showAt !== -1) children.splice(showAt + 1, 0, gfx.makeRemoveTag(ICON_DEPTH));

  return gfx.writeSprite({ ...container, children });
}

/** Size alone is not enough: a stale matrix can match the width yet sit off to one side. */
function offsetOfFrame(container, label, width, height) {
  const frame = container.frames.find(f => f.label.trim() === label);
  for (const place of frame?.places || []) {
    if (!place.matrix) continue;
    return {
      x: place.matrix.scaleX * ((width * gfx.TWIP) / 2) + place.matrix.translateX,
      y: place.matrix.scaleY * ((height * gfx.TWIP) / 2) + place.matrix.translateY,
    };
  }
  return null;
}

function setFrames(container, label, characterId, matrix) {
  const frames = container.frames.filter(f => f.label.trim() === label);
  if (!frames.length) throw new Error(`${container.name} has no frame labelled ${label}.`);

  const children = [...container.children];
  for (const frame of frames) {
    for (const place of frame.places) {
      children[place.at] = gfx.replacePlaceMatrix(
        gfx.replacePlaceCharacter(children[place.at], characterId),
        matrix,
      );
    }
  }

  const empty = frames.filter(f => !f.places.length).sort((a, b) => b.labelAt - a.labelAt);
  for (const frame of empty) {
    const showAt = children.findIndex((child, i) => i > frame.labelAt && child.tag === gfx.TAG.SHOW_FRAME);
    if (showAt !== -1) children.splice(showAt + 1, 0, gfx.makeRemoveTag(ICON_DEPTH));
    children.splice(frame.labelAt + 1, 0, gfx.makePlaceTag(characterId, ICON_DEPTH, matrix));
  }

  return gfx.writeSprite({ ...container, children });
}

function emptyFrame(container, label) {
  const frames = container.frames.filter(f => f.label.trim() === label);
  if (!frames.length) return null;
  const drop = new Set(frames.flatMap(f => f.places.map(p => p.at)));
  if (!drop.size) return null;
  const children = container.children.filter((_, i) => !drop.has(i));
  return gfx.writeSprite({ ...container, children });
}

function freeIds(index, count) {
  const out = [];
  let next = index.highestId + 1;
  const taken = new Set([
    ...index.exportEntries.map(e => e.id),
    ...index.bitmaps.keys(), ...index.shapes.keys(),
    ...index.sprites.keys(), ...index.external.keys(), ...index.imported.keys(),
  ]);
  while (out.length < count) {
    if (next > MAX_CHARACTER_ID) throw new Error('This .gfx has run out of character ids, which should not be possible. It may be damaged.');
    if (!taken.has(next)) out.push(next);
    next += 1;
  }
  return out;
}

function endIndex(doc) {
  const at = doc.tags.findIndex(t => t.tag === gfx.TAG.END);
  return at === -1 ? doc.tags.length : at;
}

function expectAt(doc, at, characterId) {
  const tag = doc.tags[at];
  if (!tag || gfx.characterOf(tag) !== characterId) {
    throw new Error(`This .gfx is laid out in a way this cannot edit safely. Character ${characterId} is not a tag of its own.`);
  }
  return { tag: tag.tag, id: characterId };
}

/** Four tags make the picture; only a frame labelled with the hash puts it on the wheel. */
export async function planAdd(doc, index, { name: rawName, image, slots = [] }) {
  const name = normaliseName(rawName);
  const hash = signedHash(name);

  const existing = index.weapons.find(w => w.hash === hash);
  if (existing && !existing.blank) {
    throw new Error(`${name} already has an icon in this file. Replace it instead of adding it again.`);
  }

  if (!index.containers.has('MASTER_WEAPONS')) {
    throw new Error('This file has no MASTER_WEAPONS container in it.');
  }

  const [bitmapId, shapeId, spriteId] = freeIds(index, 3);
  const bitmapTag = await gfx.encodeBitmap(bitmapId, image.rgba, image.width, image.height);
  const at = endIndex(doc);

  const wanted = isVehicleWeapon(name)
    ? ['MASTER_WEAPONS']
    : ['MASTER_WEAPONS', ...slots.filter(s => index.containers.has(s))];

  const steps = [
    `Add a ${image.width} by ${image.height} image to the file`,
    `Add the shape and sprite that draw it, as characters ${shapeId} and ${spriteId}`,
  ];
  const edits = [{
    at,
    insert: [
      bitmapTag,
      gfx.makeShapeTag(shapeId, bitmapId, image.width, image.height),
      gfx.makeSpriteTag(spriteId, shapeId),
      gfx.writeExports([{ id: spriteId, name }]),
    ],
  }];

  for (const containerName of [...new Set(wanted)]) {
    const container = index.containers.get(containerName);
    const placement = placementFor(container, index, image.width, image.height, image.art);
    const label = `INT${hash}`;
    const already = container.frames.find(f => f.label.trim() === label);

    steps.push(already
      ? `Fill the empty ${label} frame already in ${containerName}, at ${placement.effectiveWidth}px wide`
      : `Add frame ${label} to ${containerName}, drawing it ${placement.effectiveWidth}px wide`);

    edits.push({
      at: container.tagIndex,
      replace: already
        ? fillFrame(container, label, spriteId, placement)
        : appendFrame(container, label, spriteId, placement),
      expect: expectAt(doc, container.tagIndex, container.spriteId),
    });
  }

  steps.push(`Export the sprite as ${name} as well, so it is findable by name`);

  return {
    kind: 'add', name, hash, title: `Add ${name}`,
    preview: { width: image.width, height: image.height },
    steps,
    warnings: [
      ...(isVehicleWeapon(name)
        ? ['A vehicle weapon, so it gets the held icon only. The wheel is for what is in your hands.']
        : slots.length ? []
          : ['No wheel segment picked, so this shows as the icon for the weapon you are holding but not on the wheel itself.']),
      ...sizeNotes(image),
      `The hash is worked out from the name, so ${name} has to be exactly what the weapon is called in your meta.`,
    ],
    edits,
  };
}

export async function planReplace(doc, index, { hash, image }) {
  const weapon = index.weapons.find(w => w.hash === (hash | 0));
  if (!weapon) throw new Error('That weapon is not in this file any more.');

  const label = weapon.label;
  const title = titleOf(index, weapon);
  const icon = weapon.icon;
  const sharers = sharesImage(index, weapon);

  if (icon && icon.kind === 'embedded' && !sharers) {
    const bitmapTag = await gfx.encodeBitmap(icon.bitmapId, image.rgba, image.width, image.height);
    const sizeChanged = image.width !== icon.width || image.height !== icon.height;

    const steps = [`Swap the image behind ${title} for a ${image.width} by ${image.height} one`];
    const edits = [{
      at: icon.bitmapTagIndex, replace: bitmapTag,
      expect: expectAt(doc, icon.bitmapTagIndex, icon.bitmapId),
    }];

    if (sizeChanged) {
      steps.push(`Resize the shape drawing it from ${icon.width} by ${icon.height} to match`);
      edits.push({
        at: icon.shapeTagIndex,
        replace: gfx.makeShapeTag(icon.shapeId, icon.bitmapId, image.width, image.height),
        expect: expectAt(doc, icon.shapeTagIndex, icon.shapeId),
      });
    }

    /* Checked even when the size is unchanged: a frame can already sit off centre. */
    for (const container of index.containers.values()) {
      if (!container.frames.some(f => f.label.trim() === label)) continue;

      const off = offsetOfFrame(container, label, image.width, image.height);
      const centred = off && Math.abs(off.x) <= gfx.TWIP && Math.abs(off.y) <= gfx.TWIP;
      if (!sizeChanged && centred) continue;

      const placement = placementFor(container, index, image.width, image.height, image.art);
      steps.push(centred || !off
        ? `Re-centre it in ${container.name}, drawing it ${placement.effectiveWidth}px wide`
        : `Re-centre it in ${container.name}, which was sitting ${Math.round(Math.max(Math.abs(off.x), Math.abs(off.y)) / gfx.TWIP)}px off`);
      edits.push({
        at: container.tagIndex,
        replace: setFrames(container, label, icon.characterId, placement),
        expect: expectAt(doc, container.tagIndex, container.spriteId),
      });
    }

    return {
      kind: 'replace', name: title, hash: weapon.hash, title: `Replace ${title}`,
      preview: { width: image.width, height: image.height },
      steps,
      warnings: sizeNotes(image),
      edits,
    };
  }

  if (!index.containers.has('MASTER_WEAPONS')) {
    throw new Error('This file has no MASTER_WEAPONS container in it.');
  }

  const [bitmapId, shapeId, spriteId] = freeIds(index, 3);
  const bitmapTag = await gfx.encodeBitmap(bitmapId, image.rgba, image.width, image.height);
  const at = endIndex(doc);

  const steps = [`Add a ${image.width} by ${image.height} image to the file`];
  const edits = [{
    at,
    insert: [bitmapTag, gfx.makeShapeTag(shapeId, bitmapId, image.width, image.height), gfx.makeSpriteTag(spriteId, shapeId)],
  }];

  let touched = 0;
  for (const container of index.containers.values()) {
    const frame = container.frames.find(f => f.label.trim() === label);
    if (!frame) continue;

    const placement = placementFor(container, index, image.width, image.height, image.art);
    steps.push(frame.places.length
      ? `Point ${label} in ${container.name} at it, ${placement.effectiveWidth}px wide`
      : `Fill the empty ${label} frame in ${container.name}, at ${placement.effectiveWidth}px wide`);

    edits.push({
      at: container.tagIndex,
      replace: setFrames(container, label, spriteId, placement),
      expect: expectAt(doc, container.tagIndex, container.spriteId),
    });
    touched += 1;
  }

  if (!touched) throw new Error(`Nothing in this file has a frame labelled ${label}.`);

  return {
    kind: icon ? 'override' : 'fill',
    name: title, hash: weapon.hash,
    title: icon ? `Override ${title}` : `Give ${title} an icon`,
    preview: { width: image.width, height: image.height },
    steps,
    warnings: [
      ...(icon?.kind === 'atlas'
        ? [`${title} uses one of the game's own icons from the ${icon.atlas} sheet. The sheet is left exactly as it is and simply stops being used for this weapon.`]
        : []),
      ...(sharers ? [`This image is shared with ${sharers.join(', ')}, so ${title} is given its own copy rather than changing theirs.`] : []),
      ...sizeNotes(image),
    ],
    edits,
  };
}

/** The frame keeps its label: deleting it would renumber every later frame. */
export function planDelete(doc, index, { hash }) {
  const weapon = index.weapons.find(w => w.hash === (hash | 0));
  if (!weapon) throw new Error('That weapon is not in this file any more.');
  if (weapon.blank) throw new Error(`${weapon.label} already has no icon.`);

  const title = titleOf(index, weapon);
  const steps = [];
  const edits = [];

  for (const container of index.containers.values()) {
    const emptied = emptyFrame(container, weapon.label);
    if (!emptied) continue;
    steps.push(`Empty the ${weapon.label} frame in ${container.name}, leaving the label`);
    edits.push({
      at: container.tagIndex, replace: emptied,
      expect: expectAt(doc, container.tagIndex, container.spriteId),
    });
  }
  if (!edits.length) throw new Error(`Nothing in this file draws anything on the ${weapon.label} frames.`);

  const icon = weapon.icon;
  if (icon?.kind === 'embedded') {
    const chain = unusedAfterDelete(index, weapon);
    if (chain.kept.length) steps.push(`Leave ${chain.kept.join(' and ')} in place, ${chain.because}`);
    if (chain.drops.length) {
      steps.push(`Remove the ${icon.width} by ${icon.height} image and what draws it`);
      edits.push({
        dropTags: chain.drops.map(d => d.at),
        expect: chain.drops.map(d => expectAt(doc, d.at, d.id)),
      });
    }
    for (const exported of chain.exports) {
      steps.push(`Remove the ${exported.name} symbol, which named the sprite being taken out`);
      edits.push({ dropExport: { name: exported.name, characterId: exported.id } });
    }
  } else if (icon?.kind === 'atlas') {
    steps.push(`Leave the ${icon.atlas} sheet alone, this only stops this weapon using it`);
  }

  return {
    kind: 'delete', name: title, hash: weapon.hash, title: `Remove ${title}'s icon`,
    steps,
    warnings: [`${title} will show nothing on the wheel${icon?.kind === 'atlas' ? ", including the game's own icon for it" : ''}.`],
    edits,
  };
}

/** The wheel stops at the first matching label, so a duplicate silently shadows it. */
export function planUseCharacter(doc, index, { hash, characterId }) {
  const weapon = index.weapons.find(w => w.hash === (hash | 0));
  if (!weapon) throw new Error('That weapon is not in this file any more.');

  const label = weapon.label;
  const steps = [];
  const edits = [];

  const chosen = index.weapons.find(w => w.icon?.characterId === characterId)?.icon
    || index.icons.find(i => i.characterId === characterId);

  for (const container of index.containers.values()) {
    const frames = container.frames.filter(f => f.label.trim() === label && f.places.length);
    if (!frames.length) continue;
    if (frames.every(f => f.places.every(p => p.characterId === characterId))) continue;

    const placement = placementFor(container, index, chosen?.width || 128, chosen?.height || 128, null);
    steps.push(frames.length > 1
      ? `Point both ${label} frames in ${container.name} at character ${characterId}, ${placement.effectiveWidth}px wide`
      : `Point ${label} in ${container.name} at character ${characterId}, ${placement.effectiveWidth}px wide`);
    edits.push({
      at: container.tagIndex,
      replace: setFrames(container, label, characterId, placement),
      expect: expectAt(doc, container.tagIndex, container.spriteId),
    });
  }

  if (!edits.length) throw new Error('Everything already draws that one, so there is nothing to change.');

  return {
    kind: 'repoint', name: titleOf(index, weapon), hash: weapon.hash,
    title: `Use character ${characterId} for ${titleOf(index, weapon)}`,
    steps,
    warnings: ['The image that stops being used stays in the file. Nothing will draw it after this, so it costs only the space it takes.'],
    edits,
  };
}

/** MASTER_WEAPONS drives the held icon; a wedge frame alone does not. */
export function planGiveHeldIcons(doc, index) {
  const master = index.containers.get('MASTER_WEAPONS');
  if (!master) throw new Error('This file has no MASTER_WEAPONS container in it.');

  const missing = index.weapons.filter(w => w.slots.length && !w.inMaster && !w.blank && w.icon);
  if (!missing.length) throw new Error('Everything on the wheel already has a held icon.');

  const entries = missing.map(weapon => ({
    label: weapon.label,
    characterId: weapon.icon.characterId,
    matrix: placementFor(master, index, weapon.icon.width || 128, weapon.icon.height || 128, null),
  }));

  const names = missing.slice(0, 3).map(w => titleOf(index, w));

  return {
    kind: 'held-icons', name: 'held icons', hash: null,
    title: `Give ${missing.length} weapon${missing.length === 1 ? '' : 's'} a held icon`,
    steps: [
      `Add ${missing.length} frame${missing.length === 1 ? '' : 's'} to MASTER_WEAPONS, one per weapon`,
      `Each one draws the icon that weapon already uses on the wheel, at about ${entries[0].matrix.effectiveWidth}px wide`,
      `Starting with ${names.join(', ')}`,
    ],
    warnings: ['No new images. These frames point at the icons already in the file, so the size barely changes.'],
    edits: [{
      at: master.tagIndex,
      replace: appendFrames(master, entries),
      expect: expectAt(doc, master.tagIndex, master.spriteId),
    }],
  };
}

export function planFix(doc, index, fix) {
  if (fix?.kind === 'drop-export') {
    const found = index.exportEntries.some(e => e.name === fix.name && e.id === fix.characterId);
    if (!found) throw new Error(`${fix.name} is no longer in the file the way it was.`);
    return {
      kind: 'fix', name: fix.name, hash: null, title: `Remove the duplicate ${fix.name} entry`,
      steps: [`Remove the entry naming character ${fix.characterId} as ${fix.name}`],
      warnings: [],
      edits: [{ dropExport: { name: fix.name, characterId: fix.characterId } }],
    };
  }

  if (fix?.kind === 'give-held-icons') return planGiveHeldIcons(doc, index);

  if (fix?.kind === 'drop-orphans') {
    const used = new Set();
    for (const shape of index.shapes.values()) {
      for (const fill of shape.fills) if (fill.type === 'bitmap') used.add(fill.bitmapId);
    }
    const orphans = [...index.bitmaps.values()].filter(b => !used.has(b.id));
    if (!orphans.length) throw new Error('There are no unused images left to remove.');

    const bytes = orphans.reduce((sum, b) => sum + doc.tags[b.tagIndex].raw.length, 0);
    return {
      kind: 'fix', name: 'unused images', hash: null,
      title: `Remove ${orphans.length} unused image${orphans.length === 1 ? '' : 's'}`,
      steps: [`Remove ${orphans.length} image${orphans.length === 1 ? '' : 's'} nothing draws, saving about ${Math.round(bytes / 1024)} KB`],
      warnings: [],
      edits: [{
        dropTags: orphans.map(b => b.tagIndex),
        expect: orphans.map(b => expectAt(doc, b.tagIndex, b.id)),
      }],
    };
  }

  throw new Error('That fix is not one this tool knows how to carry out.');
}

function unusedAfterDelete(index, weapon) {
  const icon = weapon.icon;
  const spriteId = icon.characterId;
  const drops = [];
  const kept = [];
  const exports_ = [];
  const at = (id, map) => ({ at: map.get(id).tagIndex, id });

  const otherFrames = [];
  for (const container of index.containers.values()) {
    for (const frame of container.frames) {
      if (frame.label.trim() === weapon.label) continue;
      if (frame.places.some(p => p.characterId === spriteId)) otherFrames.push(frame.label.trim());
    }
  }

  const containerIds = new Set([...index.containers.values()].map(c => c.spriteId));
  const placedElsewhere = [...index.sprites].some(([id, s]) =>
    !containerIds.has(id) && id !== spriteId && s.children.includes(spriteId));

  if (otherFrames.length || placedElsewhere) {
    return {
      drops: [], exports: [],
      kept: ['the image and what draws it'],
      because: otherFrames.length
        ? `${otherFrames.slice(0, 3).join(', ')} still ${otherFrames.length === 1 ? 'draws' : 'draw'} it`
        : 'something else in the file still places it',
    };
  }

  if (index.sprites.has(spriteId)) drops.push(at(spriteId, index.sprites));
  for (const e of index.exportEntries) if (e.id === spriteId) exports_.push({ name: e.name, id: e.id });

  const shapeId = icon.shapeId;
  const shapeElsewhere = [...index.sprites].some(([id, s]) => id !== spriteId && s.children.includes(shapeId));
  if (shapeElsewhere) kept.push('the shape');
  else if (index.shapes.has(shapeId)) drops.push(at(shapeId, index.shapes));

  const bitmapId = icon.bitmapId;
  const bitmapElsewhere = [...index.shapes].some(([id, s]) =>
    !(id === shapeId && !shapeElsewhere)
    && s.fills.some(f => f.type === 'bitmap' && f.bitmapId === bitmapId));
  if (bitmapElsewhere) kept.push('the image');
  else if (index.bitmaps.has(bitmapId)) drops.push(at(bitmapId, index.bitmaps));

  const sharers = index.weapons
    .filter(w => w.hash !== weapon.hash && w.icon?.bitmapId === bitmapId)
    .map(w => titleOf(index, w));

  return {
    drops, exports: exports_, kept,
    because: sharers.length
      ? `${sharers.slice(0, 3).join(', ')} still draw the same image`
      : 'something else in the file uses it',
  };
}

function sharesImage(index, weapon) {
  if (!weapon.icon || weapon.icon.kind !== 'embedded') return null;
  const others = index.weapons
    .filter(w => w.hash !== weapon.hash && w.icon?.bitmapId === weapon.icon.bitmapId)
    .map(w => titleOf(index, w));
  return others.length ? others : null;
}

function titleOf(index, weapon) {
  const symbol = index.exportEntries.find(e => e.id === weapon.icon?.characterId)?.name;
  return weapon.name || symbol || weapon.label;
}

function sizeNotes(image) {
  if (!image.resized) return [];
  return [`Going in at ${image.width} by ${image.height} rather than ${image.original.width} by ${image.original.height}. It was trimmed to the artwork and padded to a power of two, which is about as much detail as the wheel can show.`];
}

/** Re-parses the result: a .gfx that fails to load takes the whole HUD down. */
export function applyPlan(doc, plan) {
  const tags = [...doc.tags];
  const drops = new Set();
  const inserts = new Map();

  for (const edit of plan.edits) {
    if (edit.replace) {
      assertTagIs(tags, edit.at, edit.expect);
      tags[edit.at] = edit.replace;
    } else if (edit.insert) {
      if (!inserts.has(edit.at)) inserts.set(edit.at, []);
      inserts.get(edit.at).push(...edit.insert);
    } else if (edit.dropTags) {
      edit.dropTags.forEach((at, i) => { assertTagIs(tags, at, edit.expect[i]); drops.add(at); });
    } else if (edit.dropExport) {
      applyExportEdit(tags, drops, edit.dropExport);
    }
  }

  const rebuilt = [];
  tags.forEach((tag, i) => {
    if (inserts.has(i)) rebuilt.push(...inserts.get(i));
    if (!drops.has(i)) rebuilt.push(tag);
  });
  if (inserts.has(tags.length)) rebuilt.push(...inserts.get(tags.length));

  const bytes = gfx.build({ ...doc, tags: rebuilt });

  const nextDoc = gfx.parse(bytes);
  if (nextDoc.declaredLength !== bytes.length) {
    throw new Error('The rebuilt file disagrees with itself about its own length. Nothing was changed.');
  }
  if (nextDoc.tags[nextDoc.tags.length - 1].tag !== gfx.TAG.END) {
    throw new Error('The rebuilt file does not end where a .gfx should. Nothing was changed.');
  }
  const nextIndex = gfx.index(nextDoc);
  assertPlanLanded(plan, nextIndex);

  return { bytes, doc: nextDoc, index: nextIndex };
}

function assertTagIs(tags, at, expect) {
  const tag = tags[at];
  if (!expect || !tag || tag.tag !== expect.tag || gfx.characterOf(tag) !== expect.id) {
    throw new Error('This .gfx no longer matches the preview made of it. Nothing was changed.');
  }
}

function applyExportEdit(tags, drops, target) {
  const at = tags.findIndex((tag, i) =>
    tag.tag === gfx.TAG.EXPORT_ASSETS
    && !drops.has(i)
    && gfx.readExports(tag).some(e => e.name === target.name && e.id === target.characterId));
  if (at === -1) return;

  const kept = gfx.readExports(tags[at]).filter(e => !(e.name === target.name && e.id === target.characterId));
  if (!kept.length) drops.add(at);
  else tags[at] = gfx.writeExports(kept);
}

function assertPlanLanded(plan, index) {
  const weapon = index.weapons.find(w => w.hash === (plan.hash | 0));

  if (['add', 'replace', 'override', 'fill'].includes(plan.kind)) {
    if (!weapon) throw new Error(`The rebuilt file has no frame for ${plan.name}. Nothing was changed.`);
    if (!weapon.icon) throw new Error(`${plan.name} came back with a frame but nothing on it. Nothing was changed.`);
    if (plan.preview && weapon.icon.kind === 'embedded'
      && (weapon.icon.width !== plan.preview.width || weapon.icon.height !== plan.preview.height)) {
      throw new Error(`${plan.name} came back the wrong size. Nothing was changed.`);
    }
    if (plan.kind === 'add' && !weapon.inMaster) {
      throw new Error(`${plan.name} did not end up in MASTER_WEAPONS. Nothing was changed.`);
    }
  }

  if (plan.kind === 'delete' && weapon && !weapon.blank) {
    throw new Error(`${plan.name} still has an icon in the rebuilt file. Nothing was changed.`);
  }
}

/** Removes icons that nothing places any more, along with their names and any image left unused. */
export function planDropUnused(doc, index, { characterIds }) {
  const containers = [...index.containers.values()];
  const containerIds = new Set(containers.map(c => c.spriteId));
  const placed = id => containers.some(c => c.frames.some(f => f.places.some(p => p.characterId === id)))
    || [...index.sprites].some(([sid, s]) => !containerIds.has(sid) && sid !== id && s.children.includes(id));

  const drops = [];
  const dropped = new Set();
  const names = [];
  const drop = (id, map) => { drops.push({ at: map.get(id).tagIndex, id }); dropped.add(id); };

  for (const id of characterIds) {
    if (placed(id)) continue;
    for (const e of index.exportEntries) if (e.id === id) names.push({ name: e.name, characterId: e.id });
    if (index.sprites.has(id)) drop(id, index.sprites);

    const icon = index.icons.find(i => i.characterId === id);
    if (icon?.kind !== 'embedded') continue;
    const shapeUsed = [...index.sprites].some(([sid, s]) => !dropped.has(sid) && s.children.includes(icon.shapeId));
    if (shapeUsed || !index.shapes.has(icon.shapeId)) continue;
    drop(icon.shapeId, index.shapes);

    const bitmapUsed = [...index.shapes].some(([sid, s]) =>
      !dropped.has(sid) && s.fills.some(f => f.type === 'bitmap' && f.bitmapId === icon.bitmapId));
    if (!bitmapUsed && index.bitmaps.has(icon.bitmapId)) drop(icon.bitmapId, index.bitmaps);
  }

  const edits = names.map(n => ({ dropExport: n }));
  if (drops.length) edits.push({ dropTags: drops.map(d => d.at), expect: drops.map(d => expectAt(doc, d.at, d.id)) });

  return {
    kind: 'fix', name: 'unused icons', hash: null, title: 'Remove unused icons',
    steps: [], warnings: [], edits,
  };
}
