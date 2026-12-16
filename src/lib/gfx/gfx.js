
import { Buffer } from './buffer';
import { inflate, deflate } from './deflate';

const TAG = {
  END: 0,
  SHOW_FRAME: 1,
  DEFINE_SHAPE: 2,
  DEFINE_SHAPE2: 22,
  DEFINE_SHAPE3: 32,
  DEFINE_SHAPE4: 83,
  DEFINE_BITS_LOSSLESS: 20,
  DEFINE_BITS_LOSSLESS2: 36,
  PLACE_OBJECT2: 26,
  PLACE_OBJECT3: 70,
  DEFINE_SPRITE: 39,
  FRAME_LABEL: 43,
  REMOVE_OBJECT2: 28,
  EXPORT_ASSETS: 56,
  IMPORT_ASSETS2: 71,
  // 1009 is what this exporter emitted for external images; the spec name varies by GFx version
  GFX_EXPORTER_INFO: 1000,
  GFX_EXTERNAL_GRADIENT: 1003,
  GFX_COMPACTED_FONT: 1005,
  GFX_EXTERNAL_IMAGE: 1009,
};

const SHAPE_TAGS = [TAG.DEFINE_SHAPE, TAG.DEFINE_SHAPE2, TAG.DEFINE_SHAPE3, TAG.DEFINE_SHAPE4];
const BITMAP_TAGS = [TAG.DEFINE_BITS_LOSSLESS, TAG.DEFINE_BITS_LOSSLESS2];

const TWIP = 20;

class Reader {
  constructor(buf, pos = 0) { this.b = buf; this.p = pos; this.bit = 0; }

  u8() { return this.b[this.p++]; }
  u16() { const v = this.b.readUInt16LE(this.p); this.p += 2; return v; }
  u32() { const v = this.b.readUInt32LE(this.p); this.p += 4; return v; }

  /** Bit reads leave the cursor mid-byte; every byte read has to follow this. */
  align() { if (this.bit) { this.bit = 0; this.p += 1; } }

  ub(n) {
    let v = 0;
    for (let i = 0; i < n; i++) {
      v = (v * 2) + ((this.b[this.p] >> (7 - this.bit)) & 1);
      if (++this.bit === 8) { this.bit = 0; this.p += 1; }
    }
    return v;
  }

  sb(n) {
    if (!n) return 0;
    const v = this.ub(n);
    return v >= 2 ** (n - 1) ? v - 2 ** n : v;
  }

  rect() {
    this.align();
    const n = this.ub(5);
    const r = { xMin: this.sb(n), xMax: this.sb(n), yMin: this.sb(n), yMax: this.sb(n) };
    this.align();
    return r;
  }

  matrix() {
    this.align();
    let scaleX = 1, scaleY = 1, rotate0 = 0, rotate1 = 0;
    if (this.ub(1)) { const n = this.ub(5); scaleX = this.sb(n) / 65536; scaleY = this.sb(n) / 65536; }
    if (this.ub(1)) { const n = this.ub(5); rotate0 = this.sb(n) / 65536; rotate1 = this.sb(n) / 65536; }
    const n = this.ub(5);
    const translateX = this.sb(n), translateY = this.sb(n);
    this.align();
    return { scaleX, scaleY, rotate0, rotate1, translateX, translateY };
  }

  stringZ() {
    const start = this.p;
    while (this.b[this.p] !== 0) this.p += 1;
    const value = this.b.toString('utf8', start, this.p);
    this.p += 1;
    return value;
  }
}

class Writer {
  constructor() { this.bytes = []; this.cur = 0; this.n = 0; }

  u8(v) { this.align(); this.bytes.push(v & 0xff); return this; }
  u16(v) { this.align(); this.bytes.push(v & 0xff, (v >> 8) & 0xff); return this; }

  ub(value, bits) {
    for (let i = bits - 1; i >= 0; i--) {
      this.cur = (this.cur << 1) | ((value >>> i) & 1);
      if (++this.n === 8) { this.bytes.push(this.cur & 0xff); this.cur = 0; this.n = 0; }
    }
    return this;
  }

  sb(value, bits) {
    if (!bits) return this;
    return this.ub(value < 0 ? value + 2 ** bits : value, bits);
  }

  align() {
    if (this.n) { this.bytes.push((this.cur << (8 - this.n)) & 0xff); this.cur = 0; this.n = 0; }
    return this;
  }

  bytesOf() { this.align(); return Buffer.from(this.bytes); }
}

/** Narrowest SB[n] that holds the values, matching the original exporter. */
function signedBits(...values) {
  let bits = 0;
  for (const value of values) {
    const v = Math.trunc(value);
    let n = 1;
    while (v < -(2 ** (n - 1)) || v > 2 ** (n - 1) - 1) n += 1;
    if (v !== 0) bits = Math.max(bits, n);
  }
  return bits;
}

function parse(buffer) {
  if (buffer.length < 12) throw new Error('That file is too short to be a .gfx.');

  const signature = buffer.toString('ascii', 0, 3);
  if (signature === 'CFX' || signature === 'CWS') {
    throw new Error('That .gfx is compressed. This tool only handles uncompressed GFX files, which is what GTA V ships.');
  }
  if (signature !== 'GFX' && signature !== 'FWS') {
    throw new Error(`Not a .gfx. It should start with "GFX", and this one starts with "${signature}".`);
  }

  const version = buffer[3];
  const declaredLength = buffer.readUInt32LE(4);

  const reader = new Reader(buffer, 8);
  const frameSize = reader.rect();
  const frameRate = reader.u16() / 256;
  const frameCount = reader.u16();
  const headerEnd = reader.p;

  const tags = [];
  let pos = headerEnd;
  while (pos < buffer.length) {
    const start = pos;
    const code = buffer.readUInt16LE(pos);
    pos += 2;
    const tag = code >> 6;
    let length = code & 0x3f;
    let longForm = false;
    if (length === 0x3f) { length = buffer.readUInt32LE(pos); pos += 4; longForm = true; }

    const dataStart = pos;
    if (dataStart + length > buffer.length) {
      throw new Error(`This .gfx is truncated. A tag at ${start} claims ${length} bytes that are not there.`);
    }

    tags.push({
      tag,
      longForm,
      dataStart,
      length,
      raw: buffer.subarray(start, dataStart + length),
    });

    pos = dataStart + length;
    if (tag === TAG.END) break;
  }

  return {
    signature,
    version,
    declaredLength,
    actualLength: buffer.length,
    frameSize,
    frameRate,
    frameCount,
    header: buffer.subarray(0, headerEnd),
    tags,
    trailing: buffer.subarray(pos),
  };
}

function build(doc) {
  const out = Buffer.concat([
    Buffer.from(doc.header),
    ...doc.tags.map(t => t.raw),
    Buffer.from(doc.trailing || []),
  ]);
  out.writeUInt32LE(out.length, 4);
  return out;
}

function makeTag(tag, data, forceLong = false) {
  const long = forceLong || data.length >= 0x3f;
  if (!long) {
    const head = Buffer.alloc(2);
    head.writeUInt16LE((tag << 6) | data.length);
    return { tag, longForm: false, length: data.length, raw: Buffer.concat([head, data]) };
  }
  const head = Buffer.alloc(6);
  head.writeUInt16LE((tag << 6) | 0x3f);
  head.writeUInt32LE(data.length, 2);
  return { tag, longForm: true, length: data.length, raw: Buffer.concat([head, data]) };
}

function tagData(tag) {
  return tag.raw.subarray(tag.longForm ? 6 : 2);
}

const DEFINITION_TAGS = [...SHAPE_TAGS, ...BITMAP_TAGS, TAG.DEFINE_SPRITE];

function characterOf(tag) {
  return DEFINITION_TAGS.includes(tag.tag) ? tagData(tag).readUInt16LE(0) : null;
}

function readExports(tag) {
  const reader = new Reader(tagData(tag), 0);
  const count = reader.u16();
  const entries = [];
  for (let i = 0; i < count; i++) entries.push({ id: reader.u16(), name: reader.stringZ() });
  return entries;
}

function writeExports(entries) {
  const writer = new Writer();
  writer.u16(entries.length);
  for (const entry of entries) {
    writer.u16(entry.id);
    for (const byte of Buffer.from(entry.name, 'utf8')) writer.u8(byte);
    writer.u8(0);
  }
  return makeTag(TAG.EXPORT_ASSETS, writer.bytesOf());
}

function readBitmapHeader(tag) {
  const data = tagData(tag);
  return {
    id: data.readUInt16LE(0),
    format: data[2],
    width: data.readUInt16LE(3),
    height: data.readUInt16LE(5),
    withAlpha: tag.tag === TAG.DEFINE_BITS_LOSSLESS2,
  };
}

function readExternalImage(tag) {
  const reader = new Reader(tagData(tag), 0);
  const id = reader.u16();
  const reserved = reader.u16();
  const format = reader.u16();
  const width = reader.u16();
  const height = reader.u16();
  const readString = () => {
    const n = reader.u8();
    const value = reader.b.toString('utf8', reader.p, reader.p + n);
    reader.p += n;
    return value;
  };
  return { id, reserved, format, width, height, exportName: readString(), fileName: readString() };
}

function readShape(tag) {
  const data = tagData(tag);
  const reader = new Reader(data, 0);
  const id = reader.u16();
  const bounds = reader.rect();

  if (tag.tag === TAG.DEFINE_SHAPE4) { reader.rect(); reader.u8(); }
  const hasAlpha = tag.tag === TAG.DEFINE_SHAPE3 || tag.tag === TAG.DEFINE_SHAPE4;

  let count = reader.u8();
  if (count === 0xff && tag.tag !== TAG.DEFINE_SHAPE) count = reader.u16();

  const fills = [];
  for (let i = 0; i < count; i++) {
    const type = reader.u8();
    if (type === 0x00) {
      reader.p += hasAlpha ? 4 : 3;
      fills.push({ type: 'solid' });
    } else if (type === 0x10 || type === 0x12 || type === 0x13) {
      reader.matrix();
      reader.align();
      reader.ub(2); reader.ub(2);
      const stops = reader.ub(4);
      reader.align();
      reader.p += stops * (1 + (hasAlpha ? 4 : 3));
      if (type === 0x13) reader.p += 2;
      fills.push({ type: 'gradient' });
    } else if (type >= 0x40 && type <= 0x43) {
      fills.push({ type: 'bitmap', bitmapId: reader.u16(), matrix: reader.matrix() });
    } else {
      return { id, bounds, fills, partial: true };
    }
  }

  let edges = null;
  try { edges = readEdges(reader, tag.tag, hasAlpha); } catch {}
  return { id, bounds, fills, edges, partial: false };
}

/** Outline segments in twips, each tagged with the fill styles on either side. */
function readEdges(reader, tagType, hasAlpha) {
  let lines = reader.u8();
  if (lines === 0xff && tagType !== TAG.DEFINE_SHAPE) lines = reader.u16();
  for (let i = 0; i < lines; i++) {
    reader.u16();
    if (tagType !== TAG.DEFINE_SHAPE4) { reader.p += hasAlpha ? 4 : 3; continue; }
    reader.ub(2);
    const join = reader.ub(2);
    const hasFill = reader.ub(1);
    reader.ub(11);
    reader.align();
    if (join === 2) reader.u16();
    if (hasFill) return null;
    reader.p += 4;
  }

  reader.align();
  const fillBits = reader.ub(4);
  const lineBits = reader.ub(4);
  const edges = [];
  let x = 0, y = 0, fill0 = 0, fill1 = 0;

  const push = (x1, y1) => {
    if (fill0 || fill1) edges.push({ x0: x, y0: y, x1, y1, fill0, fill1 });
    x = x1; y = y1;
  };

  for (;;) {
    if (!reader.ub(1)) {
      const flags = reader.ub(5);
      if (!flags) break;
      if (flags & 0x10) return null;
      if (flags & 0x01) { const n = reader.ub(5); x = reader.sb(n); y = reader.sb(n); }
      if (flags & 0x02) fill0 = reader.ub(fillBits);
      if (flags & 0x04) fill1 = reader.ub(fillBits);
      if (flags & 0x08) reader.ub(lineBits);
    } else if (reader.ub(1)) {
      const n = reader.ub(4) + 2;
      let dx = 0, dy = 0;
      if (reader.ub(1)) { dx = reader.sb(n); dy = reader.sb(n); }
      else if (reader.ub(1)) dy = reader.sb(n);
      else dx = reader.sb(n);
      push(x + dx, y + dy);
    } else {
      const n = reader.ub(4) + 2;
      const cx = x + reader.sb(n), cy = y + reader.sb(n);
      const ax = cx + reader.sb(n), ay = cy + reader.sb(n);
      const sx = x, sy = y;
      for (let t = 1; t <= 4; t++) {
        const s = t / 4, r = 1 - s;
        push(r * r * sx + 2 * r * s * cx + s * s * ax, r * r * sy + 2 * r * s * cy + s * s * ay);
      }
    }
  }
  return edges;
}

function readSprite(tag) {
  const data = tagData(tag);
  const spriteId = data.readUInt16LE(0);
  const frameCount = data.readUInt16LE(2);
  const children = [];
  let pos = 4;
  let hasEnd = false;

  while (pos < data.length) {
    const start = pos;
    const code = data.readUInt16LE(pos);
    pos += 2;
    const inner = code >> 6;
    let length = code & 0x3f;
    let longForm = false;
    if (length === 0x3f) { length = data.readUInt32LE(pos); pos += 4; longForm = true; }
    if (inner === TAG.END) { hasEnd = true; break; }
    if (pos + length > data.length) break;
    children.push({ tag: inner, longForm, length, raw: data.subarray(start, pos + length) });
    pos += length;
  }
  return { spriteId, frameCount, children, hasEnd, longForm: tag.longForm };
}

function writeSprite({ spriteId, frameCount, children, hasEnd, longForm = false }) {
  const head = Buffer.alloc(4);
  head.writeUInt16LE(spriteId, 0);
  head.writeUInt16LE(frameCount, 2);
  const parts = [head, ...children.map(c => c.raw)];
  if (hasEnd) parts.push(Buffer.alloc(2));
  // Short-header sprites stay short so an untouched one rebuilds byte for byte
  return makeTag(TAG.DEFINE_SPRITE, Buffer.concat(parts), longForm);
}

/** Frame labels, not exported names, decide whether a weapon has an icon in game. */
function readFrames(tag) {
  const sprite = readSprite(tag);
  const frames = [];
  let current = null;
  let frameIndex = 0;

  const flush = () => {
    if (current) frames.push(current);
    current = null;
  };

  sprite.children.forEach((child, childIndex) => {
    if (child.tag === TAG.FRAME_LABEL) {
      flush();
      const data = child.raw.subarray(child.longForm ? 6 : 2);
      let end = 0;
      while (end < data.length && data[end] !== 0) end += 1;
      current = {
        label: data.toString('utf8', 0, end),
        frameIndex,
        labelAt: childIndex,
        places: [],
      };
    } else if ((child.tag === TAG.PLACE_OBJECT2 || child.tag === TAG.PLACE_OBJECT3) && current) {
      const place = readPlace(child);
      if (place.characterId != null) current.places.push({ ...place, at: childIndex });
    } else if (child.tag === TAG.SHOW_FRAME) {
      flush();
      frameIndex += 1;
    }
  });
  flush();

  return { ...sprite, frames };
}

function readPlace(child) {
  const data = child.raw.subarray(child.longForm ? 6 : 2);
  const reader = new Reader(data, 0);
  const flags = reader.u8();
  const flags2 = child.tag === TAG.PLACE_OBJECT3 ? reader.u8() : 0;
  const depth = reader.u16();
  if (child.tag === TAG.PLACE_OBJECT3 && (flags2 & 0x08 || ((flags2 & 0x10) && (flags & 0x02)))) reader.stringZ();

  const characterOffset = reader.p;
  const characterId = (flags & 0x02) ? reader.u16() : null;
  const matrixOffset = reader.p;
  const matrix = (flags & 0x04) ? reader.matrix() : null;
  return {
    depth, characterId, matrix, characterOffset, flags,
    matrixOffset, matrixEnd: matrix ? reader.p : matrixOffset,
  };
}

function replacePlaceCharacter(child, characterId) {
  const headerLength = child.longForm ? 6 : 2;
  const raw = Buffer.from(child.raw);
  const place = readPlace(child);
  if (place.characterId == null) throw new Error('That placement has no character to swap.');
  raw.writeUInt16LE(characterId, headerLength + place.characterOffset);
  return { ...child, raw };
}

/** Spliced, not rebuilt: most of these tags carry a ratio or name after the matrix. */
function replacePlaceMatrix(child, matrix) {
  const place = readPlace(child);
  if (!place.matrix) return child;

  const body = child.raw.subarray(child.longForm ? 6 : 2);
  const writer = new Writer();
  writeMatrix(writer, matrix);

  return makeTag(child.tag, Buffer.concat([
    body.subarray(0, place.matrixOffset),
    writer.bytesOf(),
    body.subarray(place.matrixEnd),
  ]), child.longForm);
}

function makeFrameLabelTag(label) {
  return makeTag(TAG.FRAME_LABEL, Buffer.concat([Buffer.from(label, 'utf8'), Buffer.alloc(1)]), true);
}

function makePlaceTag(characterId, depth, matrix) {
  const writer = new Writer();
  writer.u8(matrix ? 0x06 : 0x02);
  writer.u16(depth);
  writer.u16(characterId);
  if (matrix) writeMatrix(writer, matrix);
  return makeTag(TAG.PLACE_OBJECT2, writer.bytesOf());
}

function makeRemoveTag(depth) {
  const writer = new Writer();
  writer.u16(depth);
  return makeTag(TAG.REMOVE_OBJECT2, writer.bytesOf());
}

function makeShowFrameTag() {
  return makeTag(TAG.SHOW_FRAME, Buffer.alloc(0));
}

function writeMatrix(writer, { scaleX = 1, scaleY = 1, translateX = 0, translateY = 0 }) {
  const sx = Math.round(scaleX * 65536);
  const sy = Math.round(scaleY * 65536);
  const scaleBits = signedBits(sx, sy);
  writer.ub(1, 1);
  writer.ub(scaleBits, 5);
  writer.sb(sx, scaleBits); writer.sb(sy, scaleBits);
  writer.ub(0, 1);
  const translateBits = signedBits(Math.round(translateX), Math.round(translateY));
  writer.ub(translateBits, 5);
  writer.sb(Math.round(translateX), translateBits);
  writer.sb(Math.round(translateY), translateBits);
  writer.align();
}

function readSpriteChildren(tag) {
  const data = tagData(tag);
  const children = [];
  const reader = new Reader(data, 4);

  while (reader.p < data.length) {
    const code = data.readUInt16LE(reader.p);
    reader.p += 2;
    const inner = code >> 6;
    let length = code & 0x3f;
    if (length === 0x3f) { length = data.readUInt32LE(reader.p); reader.p += 4; }
    const start = reader.p;
    if (inner === TAG.END || start + length > data.length) break;

    if (inner === TAG.PLACE_OBJECT2 || inner === TAG.PLACE_OBJECT3) {
      const place = new Reader(data, start);
      const flags = place.u8();
      const flags2 = inner === TAG.PLACE_OBJECT3 ? place.u8() : 0;
      place.u16();
      if (inner === TAG.PLACE_OBJECT3 && (flags2 & 0x08 || ((flags2 & 0x10) && (flags & 0x02)))) place.stringZ();
      if (flags & 0x02) children.push(place.u16());
    }

    reader.p = start + length;
  }
  return children;
}

async function decodeBitmap(tag) {
  const header = readBitmapHeader(tag);
  if (header.format !== 5) {
    throw new Error(`Bitmap ${header.id} is stored as format ${header.format}, which this tool can't read. Only 32-bit (format 5) images are supported.`);
  }

  const pixelCap = 4096 * 4096;
  if (header.width * header.height > pixelCap) {
    throw new Error(`Bitmap ${header.id} claims to be ${header.width} by ${header.height}, which is not an icon.`);
  }

  const raw = Buffer.from(await inflate(tagData(tag).subarray(7), pixelCap * 4));
  const pixels = header.width * header.height;
  if (raw.length < pixels * 4) {
    throw new Error(`Bitmap ${header.id} unpacked to ${raw.length} bytes, short of the ${pixels * 4} its ${header.width} by ${header.height} size needs.`);
  }

  const rgba = Buffer.alloc(pixels * 4);
  for (let i = 0; i < pixels; i++) {
    const a = raw[i * 4];
    const r = raw[i * 4 + 1], g = raw[i * 4 + 2], b = raw[i * 4 + 3];
    if (a === 0) continue;
    if (a === 255) {
      rgba[i * 4] = r; rgba[i * 4 + 1] = g; rgba[i * 4 + 2] = b;
    } else {
      rgba[i * 4] = Math.min(255, Math.round((r * 255) / a));
      rgba[i * 4 + 1] = Math.min(255, Math.round((g * 255) / a));
      rgba[i * 4 + 2] = Math.min(255, Math.round((b * 255) / a));
    }
    rgba[i * 4 + 3] = a;
  }
  return { ...header, rgba };
}

async function encodeBitmap(id, rgba, width, height) {
  const pixels = width * height;
  if (rgba.length !== pixels * 4) {
    throw new Error(`That image is ${rgba.length / 4} pixels, not the ${pixels} its ${width} by ${height} size needs.`);
  }

  const argb = Buffer.alloc(pixels * 4);
  for (let i = 0; i < pixels; i++) {
    const a = rgba[i * 4 + 3];
    argb[i * 4] = a;
    if (a === 255) {
      argb[i * 4 + 1] = rgba[i * 4];
      argb[i * 4 + 2] = rgba[i * 4 + 1];
      argb[i * 4 + 3] = rgba[i * 4 + 2];
    } else if (a !== 0) {
      argb[i * 4 + 1] = Math.round((rgba[i * 4] * a) / 255);
      argb[i * 4 + 2] = Math.round((rgba[i * 4 + 1] * a) / 255);
      argb[i * 4 + 3] = Math.round((rgba[i * 4 + 2] * a) / 255);
    }
  }

  const head = Buffer.alloc(7);
  head.writeUInt16LE(id, 0);
  head[2] = 5;
  head.writeUInt16LE(width, 3);
  head.writeUInt16LE(height, 5);

  return makeTag(TAG.DEFINE_BITS_LOSSLESS2, Buffer.concat([head, Buffer.from(await deflate(argb))]), true);
}

/** Bitmap fills are in pixels, everything else in twips, hence the scale of 20. */
function makeShapeTag(shapeId, bitmapId, width, height) {
  const w = width * TWIP, h = height * TWIP;
  const writer = new Writer();

  writer.u16(shapeId);

  const boundsBits = signedBits(0, w, 0, h);
  writer.ub(boundsBits, 5);
  writer.sb(0, boundsBits); writer.sb(w, boundsBits);
  writer.sb(0, boundsBits); writer.sb(h, boundsBits);
  writer.align();

  writer.u8(1);
  writer.u8(0x40);
  writer.u16(bitmapId);

  const scale = 20 * 65536;
  const scaleBits = signedBits(scale);
  writer.ub(1, 1);
  writer.ub(scaleBits, 5);
  writer.sb(scale, scaleBits); writer.sb(scale, scaleBits);
  writer.ub(0, 1);
  writer.ub(0, 5);
  writer.align();

  writer.u8(0);
  writer.ub(1, 4);
  writer.ub(0, 4);

  writer.ub(0, 1);
  writer.ub(0b00011, 5);
  writer.ub(0, 5);
  writer.ub(1, 1);

  for (const [dx, dy] of [[w, 0], [0, h], [-w, 0], [0, -h]]) {
    const bits = Math.max(2, signedBits(dx, dy));
    writer.ub(1, 1);
    writer.ub(1, 1);
    writer.ub(bits - 2, 4);
    writer.ub(1, 1);
    writer.sb(dx, bits); writer.sb(dy, bits);
  }

  writer.ub(0, 6);
  return makeTag(TAG.DEFINE_SHAPE, writer.bytesOf());
}

/** No End tag inside the sprite, matching the icons already in the file. */
function makeSpriteTag(spriteId, shapeId) {
  const place = makeTag(TAG.PLACE_OBJECT2, (() => {
    const w = new Writer();
    w.u8(0x02);
    w.u16(1);
    w.u16(shapeId);
    return w.bytesOf();
  })());

  const head = Buffer.alloc(4);
  head.writeUInt16LE(spriteId, 0);
  head.writeUInt16LE(1, 2);
  return makeTag(TAG.DEFINE_SPRITE, Buffer.concat([head, place.raw]));
}

const ICON_PREFIX = /^(WEAPON|VEHICLE_WEAPON|PLAYER_VEHICLE|GADGET|WAPON)_/;

function index(doc) {
  const exportsByName = new Map();
  const exportEntries = [];
  const bitmaps = new Map();
  const shapes = new Map();
  const sprites = new Map();
  const external = new Map();
  const imported = new Map();

  doc.tags.forEach((tag, tagIndex) => {
    if (tag.tag === TAG.EXPORT_ASSETS) {
      for (const entry of readExports(tag)) exportEntries.push({ ...entry, tagIndex });
    } else if (BITMAP_TAGS.includes(tag.tag)) {
      bitmaps.set(readBitmapHeader(tag).id, { ...readBitmapHeader(tag), tagIndex });
    } else if (tag.tag === TAG.GFX_EXTERNAL_IMAGE) {
      const image = readExternalImage(tag);
      external.set(image.id, { ...image, tagIndex });
    } else if (tag.tag === TAG.IMPORT_ASSETS2) {
      const reader = new Reader(tagData(tag), 0);
      const from = reader.stringZ();
      reader.p += 2;
      const count = reader.u16();
      for (let i = 0; i < count; i++) imported.set(reader.u16(), { name: reader.stringZ(), from });
    }
  });

  const collect = (tags) => {
    for (const tag of tags) {
      if (SHAPE_TAGS.includes(tag.tag)) {
        try { const shape = readShape(tag); shapes.set(shape.id, { ...shape, tagIndex: tag.tagIndex }); } catch {}
      } else if (tag.tag === TAG.DEFINE_SPRITE) {
        const data = tagData(tag);
        sprites.set(data.readUInt16LE(0), { children: readSpriteChildren(tag), tagIndex: tag.tagIndex });
        collect(nestedTags(tag));
      }
    }
  };
  collect(doc.tags.map((tag, tagIndex) => Object.assign(tag, { tagIndex })));

  for (const entry of exportEntries) {
    if (!exportsByName.has(entry.name)) exportsByName.set(entry.name, []);
    exportsByName.get(entry.name).push(entry);
  }

  const icons = exportEntries
    .filter(entry => ICON_PREFIX.test(entry.name))
    .map(entry => describeIcon(entry, { bitmaps, shapes, sprites, external, imported }));

  const containers = new Map();
  for (const [name, id] of [...exportsByName].map(([n, list]) => [n, list[0].id])) {
    if (!CONTAINER_NAMES.test(name) || !sprites.has(id)) continue;
    const tagIndex = sprites.get(id).tagIndex;
    const tag = doc.tags[tagIndex];
    if (!tag || tag.tag !== TAG.DEFINE_SPRITE) continue;
    containers.set(name, { name, spriteId: id, tagIndex, ...readFrames(tag) });
  }

  const highestId = Math.max(
    0,
    ...exportEntries.map(e => e.id),
    ...[...bitmaps.keys()], ...[...shapes.keys()], ...[...sprites.keys()],
    ...[...external.keys()], ...[...imported.keys()],
  );

  const tables = { bitmaps, shapes, sprites, external, imported };
  const weapons = collectWeapons(containers, tables);

  return {
    exportEntries, exportsByName, bitmaps, shapes, sprites, external, imported,
    icons, containers, weapons, highestId,
  };
}

const CONTAINER_NAMES = /^(MASTER_WEAPONS|SLOT_WEAPONS_\d+)$/;
const HASH_LABEL = /^INT(-?\d+)$/;

function collectWeapons(containers, tables) {
  const byHash = new Map();

  for (const container of containers.values()) {
    const slot = container.name === 'MASTER_WEAPONS' ? null : container.name;
    for (const frame of container.frames) {
      const match = HASH_LABEL.exec(frame.label.trim());
      if (!match) continue;
      const hash = Number(match[1]) | 0;

      if (!byHash.has(hash)) byHash.set(hash, { hash, label: `INT${hash}`, slots: [], inMaster: false, places: [], icon: null });
      const weapon = byHash.get(hash);

      if (slot) weapon.slots.push(slot);
      else weapon.inMaster = true;

      for (const place of frame.places) {
        weapon.places.push({ container: container.name, characterId: place.characterId, matrix: place.matrix, frameIndex: frame.frameIndex });
      }
    }
  }

  for (const weapon of byHash.values()) {
    for (const place of weapon.places) {
      const found = followToImage(place.characterId, tables);
      if (found) { weapon.icon = { ...found, characterId: place.characterId }; break; }
    }
    weapon.blank = !weapon.icon;
  }

  return [...byHash.values()];
}

function followToImage(characterId, tables) {
  const entry = { id: characterId, name: '', tagIndex: -1 };
  const described = describeIcon(entry, tables);
  return described.kind === 'broken' ? null : described;
}

function nestedTags(tag) {
  const data = tagData(tag);
  const out = [];
  let pos = 4;
  while (pos < data.length) {
    const code = data.readUInt16LE(pos);
    pos += 2;
    const inner = code >> 6;
    let length = code & 0x3f;
    let longForm = false;
    if (length === 0x3f) { length = data.readUInt32LE(pos); pos += 4; longForm = true; }
    if (inner === TAG.END || pos + length > data.length) break;
    out.push({ tag: inner, longForm, length, raw: data.subarray(pos - (longForm ? 6 : 2), pos + length), tagIndex: tag.tagIndex });
    pos += length;
  }
  return out;
}

function describeIcon(entry, tables) {
  const { bitmaps, shapes, sprites, external, imported } = tables;
  const chain = [];

  const walk = (id, depth) => {
    if (depth > 8 || chain.includes(id)) return null;
    chain.push(id);
    if (shapes.has(id)) {
      const shape = shapes.get(id);
      const fill = shape.fills.find(f => f.type === 'bitmap');
      if (fill) return { shape, fill };
    }
    for (const child of sprites.get(id)?.children || []) {
      const found = walk(child, depth + 1);
      if (found) return found;
    }
    return null;
  };

  const found = walk(entry.id, 0);
  const base = {
    name: entry.name,
    characterId: entry.id,
    exportTagIndex: entry.tagIndex,
    spriteId: sprites.has(entry.id) ? entry.id : null,
  };

  if (!found) {
    return {
      ...base,
      kind: 'broken',
      reason: imported.has(entry.id)
        ? `points at "${imported.get(entry.id).name}", which is imported from ${imported.get(entry.id).from}`
        : sprites.has(entry.id) || shapes.has(entry.id)
          ? 'resolves to a symbol with no image in it'
          : `points at character ${entry.id}, which nothing in this file defines`,
    };
  }

  const { shape, fill } = found;
  const width = Math.round((shape.bounds.xMax - shape.bounds.xMin) / TWIP);
  const height = Math.round((shape.bounds.yMax - shape.bounds.yMin) / TWIP);

  if (bitmaps.has(fill.bitmapId)) {
    const bitmap = bitmaps.get(fill.bitmapId);
    return {
      ...base,
      kind: 'embedded',
      bitmapId: fill.bitmapId,
      shapeId: shape.id,
      width: bitmap.width,
      height: bitmap.height,
      drawnWidth: width,
      drawnHeight: height,
      bitmapTagIndex: bitmap.tagIndex,
      shapeTagIndex: shape.tagIndex,
    };
  }

  if (external.has(fill.bitmapId)) {
    const atlas = external.get(fill.bitmapId);
    return {
      ...base,
      kind: 'atlas',
      shapeId: shape.id,
      atlas: atlas.exportName,
      atlasFile: atlas.fileName,
      atlasWidth: atlas.width,
      atlasHeight: atlas.height,
      matrix: fill.matrix,
      bounds: shape.bounds,
      outline: outlineOf(shape, fill),
      width,
      height,
    };
  }

  return { ...base, kind: 'broken', reason: `resolves to a shape filling from image ${fill.bitmapId}, which this file does not define` };
}

/** Sheet icons overlap their neighbours' boxes, so the shape's own outline is what cuts them out. */
function outlineOf(shape, fill) {
  const style = shape.fills.indexOf(fill) + 1;
  if (!shape.edges) return null;
  const outline = shape.edges
    .filter(e => (e.fill0 === style) !== (e.fill1 === style))
    .map(e => [e.x0, e.y0, e.x1, e.y1]);
  return outline.length >= 3 ? outline : null;
}

export {
  TAG,
  TWIP,
  parse,
  build,
  index,
  characterOf,
  tagData,
  readExports,
  writeExports,
  writeSprite,
  replacePlaceCharacter,
  replacePlaceMatrix,
  decodeBitmap,
  encodeBitmap,
  makeShapeTag,
  makeSpriteTag,
  makeFrameLabelTag,
  makePlaceTag,
  makeRemoveTag,
  makeShowFrameTag,
};
