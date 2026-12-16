/** Minimal Buffer shim so the tested desktop .gfx engine runs unchanged. */
const utf8 = new TextDecoder('utf-8');
const latin1 = new TextDecoder('latin1');

class Buf extends Uint8Array {
  static alloc(n, fill = 0) {
    const b = new Buf(n);
    if (fill) b.fill(fill);
    return b;
  }

  static from(src, enc) {
    if (typeof src === 'string') {
      if (enc === 'base64') {
        const bin = atob(src);
        const out = new Buf(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
      }
      return new Buf(new TextEncoder().encode(src));
    }
    if (src instanceof Uint8Array) return new Buf(src.buffer, src.byteOffset, src.byteLength);
    return new Buf(src);
  }

  static concat(list) {
    const total = list.reduce((n, b) => n + b.length, 0);
    const out = new Buf(total);
    let at = 0;
    for (const b of list) { out.set(b, at); at += b.length; }
    return out;
  }

  static compare(a, b) {
    if (a.length !== b.length) return a.length < b.length ? -1 : 1;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
    return 0;
  }

  static byteLength(s) { return new TextEncoder().encode(String(s)).length; }
  static isBuffer(x) { return x instanceof Buf; }

  get view() {
    return this._view || (this._view = new DataView(this.buffer, this.byteOffset, this.byteLength));
  }

  readUInt16LE(o = 0) { return this.view.getUint16(o, true); }
  readUInt32LE(o = 0) { return this.view.getUint32(o, true); }
  readInt16LE(o = 0) { return this.view.getInt16(o, true); }
  writeUInt16LE(v, o = 0) { this.view.setUint16(o, v, true); return o + 2; }
  writeUInt32LE(v, o = 0) { this.view.setUint32(o, v, true); return o + 4; }

  subarray(a, b) {
    const s = super.subarray(a, b);
    return new Buf(s.buffer, s.byteOffset, s.byteLength);
  }

  slice(a, b) { return this.subarray(a, b); }

  copy(target, targetStart = 0, sourceStart = 0, sourceEnd = this.length) {
    const chunk = super.subarray(sourceStart, sourceEnd);
    target.set(chunk, targetStart);
    return chunk.length;
  }

  toString(enc = 'utf8', start = 0, end = this.length) {
    const chunk = super.subarray(start, end);
    if (enc === 'hex') return [...chunk].map(b => b.toString(16).padStart(2, '0')).join('');
    if (enc === 'base64') { let s = ''; for (const b of chunk) s += String.fromCharCode(b); return btoa(s); }
    if (enc === 'latin1' || enc === 'binary') return latin1.decode(chunk);
    return utf8.decode(chunk);
  }
}

export { Buf as Buffer };
