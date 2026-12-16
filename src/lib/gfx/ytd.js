import { Buffer } from './buffer';
import { inflateRaw } from './deflate';

const MAGIC_RSC7 = 0x37435352;
const SEG_SYSTEM = 0x5;
const SEG_GRAPHICS = 0x6;

const DICT_TEXTURES = 48;
const TEX_NAME = 40;
const TEX_WIDTH = 80;
const TEX_HEIGHT = 82;
const TEX_FORMAT = 88;
const TEX_LEVELS = 93;
const TEX_DATA = 112;

const fourCC = s => s.charCodeAt(0) | (s.charCodeAt(1) << 8) | (s.charCodeAt(2) << 16) | (s.charCodeAt(3) << 24);

const FORMATS = new Map([
  [fourCC('DXT1'), { name: 'BC1', blockBytes: 8 }],
  [fourCC('DXT3'), { name: 'BC2', blockBytes: 16 }],
  [fourCC('DXT5'), { name: 'BC3', blockBytes: 16 }],
  [21, { name: 'A8R8G8B8', blockBytes: 0 }],
  [32, { name: 'A8B8G8R8', blockBytes: 0 }],
]);

/** Sizes are stored as a packed page count, not bytes. */
function convertRscSize(flags) {
  const counts =
    (((flags >>> 27) & 0x01) << 0) +
    (((flags >>> 26) & 0x01) << 1) +
    (((flags >>> 25) & 0x01) << 2) +
    (((flags >>> 24) & 0x01) << 3) +
    (((flags >>> 17) & 0x7f) << 4) +
    (((flags >>> 11) & 0x3f) << 5) +
    (((flags >>> 7) & 0x0f) << 6) +
    (((flags >>> 5) & 0x03) << 7) +
    (((flags >>> 4) & 0x01) << 8);

  const baseSize = 0x200 << (flags & 0x0f);
  return baseSize * counts;
}

export async function readYtd(bytes) {
  const raw = Buffer.from(bytes);
  if (raw.length < 16) throw new Error('That file is too small to be a .ytd.');
  if (raw.readUInt32LE(0) !== MAGIC_RSC7) throw new Error('That is not a .ytd, it does not start with RSC7.');

  const sysSize = convertRscSize(raw.readUInt32LE(8));

  let body;
  try {
    body = Buffer.from(await inflateRaw(raw.subarray(16)));
  } catch {
    throw new Error('The .ytd could not be decompressed.');
  }

  const sys = body.subarray(0, sysSize);
  const graphics = body.subarray(sysSize);
  if (sys.length < DICT_TEXTURES + 10) throw new Error('This .ytd is too short or damaged to read.');
  const view = new DataView(sys.buffer, sys.byteOffset, sys.byteLength);

  const seg = ptr => Number((ptr >> 28n) & 0xfn);
  const off = ptr => Number(ptr & 0x0fffffffn);
  const u64 = at => view.getBigUint64(at, true);

  const readString = ptr => {
    if (seg(ptr) !== SEG_SYSTEM) return '';
    let start = off(ptr), end = start;
    while (end < sys.length && sys[end] !== 0) end += 1;
    return sys.toString('latin1', start, end);
  };

  const listPtr = u64(DICT_TEXTURES);
  const count = sys.readUInt16LE(DICT_TEXTURES + 8);
  if (seg(listPtr) !== SEG_SYSTEM || !count) return { textures: [], graphics };

  const base = off(listPtr);
  const textures = [];

  for (let i = 0; i < count; i++) {
    const entryAt = base + i * 8;
    if (entryAt + 8 > sys.length) break;
    const texPtr = u64(entryAt);
    if (seg(texPtr) !== SEG_SYSTEM) continue;

    const t = off(texPtr);
    if (t + TEX_DATA + 8 > sys.length) continue;

    const formatCode = sys.readUInt32LE(t + TEX_FORMAT);
    const dataPtr = u64(t + TEX_DATA);

    textures.push({
      name: readString(u64(t + TEX_NAME)),
      width: sys.readUInt16LE(t + TEX_WIDTH),
      height: sys.readUInt16LE(t + TEX_HEIGHT),
      levels: sys[t + TEX_LEVELS],
      formatCode,
      format: FORMATS.get(formatCode >>> 0) || { name: describeUnknown(formatCode), blockBytes: 0 },
      inGraphics: seg(dataPtr) === SEG_GRAPHICS,
      dataOffset: off(dataPtr),
    });
  }

  return { textures, graphics };
}

function describeUnknown(code) {
  const chars = [code & 0xff, (code >> 8) & 0xff, (code >> 16) & 0xff, (code >> 24) & 0xff];
  return chars.every(c => c >= 32 && c < 127) ? String.fromCharCode(...chars).trim() : `format ${code}`;
}

export function decodeTexture(dict, name) {
  const texture = dict.textures.find(t => t.name.toLowerCase() === String(name).toLowerCase());
  if (!texture) throw new Error(`There is no texture called "${name}" in this .ytd.`);

  const { width, height, format } = texture;
  if (!width || !height || width * height > 8192 * 8192) {
    throw new Error(`"${name}" claims to be ${width} by ${height}, which is not a texture.`);
  }

  const data = dict.graphics.subarray(texture.dataOffset);
  const needed = format.blockBytes
    ? Math.ceil(width / 4) * Math.ceil(height / 4) * format.blockBytes
    : width * height * 4;
  if (data.length < needed) {
    throw new Error(`The pixels for "${name}" are not all in this .ytd.`);
  }

  if (format.name === 'A8R8G8B8' || format.name === 'A8B8G8R8') {
    const rgba = Buffer.alloc(width * height * 4);
    const swap = format.name === 'A8R8G8B8';
    for (let i = 0; i < width * height; i++) {
      rgba[i * 4] = data[i * 4 + (swap ? 2 : 0)];
      rgba[i * 4 + 1] = data[i * 4 + 1];
      rgba[i * 4 + 2] = data[i * 4 + (swap ? 0 : 2)];
      rgba[i * 4 + 3] = data[i * 4 + 3];
    }
    return { rgba, width, height };
  }

  if (format.name === 'BC1' || format.name === 'BC2' || format.name === 'BC3') {
    return { rgba: decodeBlockCompressed(data, width, height, format.name), width, height };
  }

  throw new Error(`${format.name} textures cannot be shown here yet. The icons in this sheet will not preview.`);
}

function decodeBlockCompressed(data, width, height, kind) {
  const rgba = Buffer.alloc(width * height * 4);
  const blocksWide = Math.max(1, Math.ceil(width / 4));
  const blocksHigh = Math.max(1, Math.ceil(height / 4));
  const bytesPerBlock = kind === 'BC1' ? 8 : 16;

  const colour = new Uint8Array(64);
  const alpha = new Uint8Array(16);

  for (let by = 0; by < blocksHigh; by++) {
    for (let bx = 0; bx < blocksWide; bx++) {
      const at = (by * blocksWide + bx) * bytesPerBlock;
      if (at + bytesPerBlock > data.length) break;

      let colourAt = at;
      alpha.fill(255);

      if (kind === 'BC2') {
        for (let i = 0; i < 8; i++) {
          const packed = data[at + i];
          alpha[i * 2] = (packed & 0x0f) * 17;
          alpha[i * 2 + 1] = ((packed >> 4) & 0x0f) * 17;
        }
        colourAt = at + 8;
      } else if (kind === 'BC3') {
        decodeAlphaBlock(data, at, alpha);
        colourAt = at + 8;
      }

      decodeColourBlock(data, colourAt, colour, kind === 'BC1');

      for (let py = 0; py < 4; py++) {
        const y = by * 4 + py;
        if (y >= height) break;
        for (let px = 0; px < 4; px++) {
          const x = bx * 4 + px;
          if (x >= width) break;
          const from = (py * 4 + px) * 4;
          const to = (y * width + x) * 4;
          rgba[to] = colour[from];
          rgba[to + 1] = colour[from + 1];
          rgba[to + 2] = colour[from + 2];
          // BC1 alpha is one bit in the colour block; the others carry a full alpha block that overrides it
          rgba[to + 3] = kind === 'BC1' ? colour[from + 3] : alpha[py * 4 + px];
        }
      }
    }
  }
  return rgba;
}

function decodeAlphaBlock(data, at, out) {
  const a0 = data[at], a1 = data[at + 1];
  const table = new Uint8Array(8);
  table[0] = a0;
  table[1] = a1;
  if (a0 > a1) {
    for (let i = 1; i < 7; i++) table[i + 1] = Math.round(((7 - i) * a0 + i * a1) / 7);
  } else {
    for (let i = 1; i < 5; i++) table[i + 1] = Math.round(((5 - i) * a0 + i * a1) / 5);
    table[6] = 0;
    table[7] = 255;
  }

  let bits = 0n;
  for (let i = 0; i < 6; i++) bits |= BigInt(data[at + 2 + i]) << BigInt(8 * i);
  for (let i = 0; i < 16; i++) out[i] = table[Number((bits >> BigInt(3 * i)) & 7n)];
}

function decodeColourBlock(data, at, out, oneBitAlpha) {
  const c0 = data[at] | (data[at + 1] << 8);
  const c1 = data[at + 2] | (data[at + 3] << 8);

  const r = [0, 0, 0, 0], g = [0, 0, 0, 0], b = [0, 0, 0, 0], a = [255, 255, 255, 255];
  const unpack = (c, i) => {
    r[i] = ((c >> 11) & 0x1f) * 255 / 31;
    g[i] = ((c >> 5) & 0x3f) * 255 / 63;
    b[i] = (c & 0x1f) * 255 / 31;
  };
  unpack(c0, 0);
  unpack(c1, 1);

  if (c0 > c1 || !oneBitAlpha) {
    for (const [i, w0, w1] of [[2, 2, 1], [3, 1, 2]]) {
      r[i] = (w0 * r[0] + w1 * r[1]) / 3;
      g[i] = (w0 * g[0] + w1 * g[1]) / 3;
      b[i] = (w0 * b[0] + w1 * b[1]) / 3;
    }
  } else {
    r[2] = (r[0] + r[1]) / 2; g[2] = (g[0] + g[1]) / 2; b[2] = (b[0] + b[1]) / 2;
    r[3] = 0; g[3] = 0; b[3] = 0; a[3] = 0;
  }

  const bits = data[at + 4] | (data[at + 5] << 8) | (data[at + 6] << 16) | (data[at + 7] << 24);
  for (let i = 0; i < 16; i++) {
    const pick = (bits >>> (2 * i)) & 3;
    out[i * 4] = Math.round(r[pick]);
    out[i * 4 + 1] = Math.round(g[pick]);
    out[i * 4 + 2] = Math.round(b[pick]);
    out[i * 4 + 3] = a[pick];
  }
}
