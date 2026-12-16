/** Output is capped as it streams: a small tag can claim to inflate to gigabytes. */

async function run(bytes, transform, limit) {
  const reader = new Blob([bytes]).stream().pipeThrough(transform).getReader();
  const chunks = [];
  let total = 0;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel();
      throw new Error('That file unpacks to far more than anything in a .gfx should. It has been left alone.');
    }
    chunks.push(value);
  }

  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

export function inflate(bytes, limit = 64 * 1024 * 1024) {
  return run(bytes, new DecompressionStream('deflate'), limit);
}

export function deflate(bytes) {
  return run(bytes, new CompressionStream('deflate'), Number.MAX_SAFE_INTEGER);
}

export function inflateRaw(bytes, limit = 256 * 1024 * 1024) {
  return run(bytes, new DecompressionStream('deflate-raw'), limit);
}

export function isSupported() {
  return typeof DecompressionStream === 'function' && typeof CompressionStream === 'function';
}
