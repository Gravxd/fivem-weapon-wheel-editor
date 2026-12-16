/** 512 on the long edge covers every icon the wheel draws, even at 4K. */
import { Buffer } from './buffer';

const MAX_EDGE = 512;
const MIN_EDGE = 32;

export function artBounds(rgba, width, height, threshold = 8) {
  let x0 = width, y0 = height, x1 = -1, y1 = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3] < threshold) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return { x0: 0, y0: 0, x1: width - 1, y1: height - 1, width, height, empty: true };

  return { x0, y0, x1, y1, width: x1 - x0 + 1, height: y1 - y0 + 1, empty: false };
}

function nextPowerOfTwo(value) {
  let n = MIN_EDGE;
  while (n < value && n < MAX_EDGE) n *= 2;
  return Math.min(n, MAX_EDGE);
}

export function recommendCanvas(artWidth, artHeight) {
  const longest = Math.max(artWidth, artHeight);
  const scale = Math.min(1, MAX_EDGE / longest);
  const drawnWidth = Math.max(1, Math.round(artWidth * scale));
  const drawnHeight = Math.max(1, Math.round(artHeight * scale));

  return {
    width: nextPowerOfTwo(drawnWidth),
    height: nextPowerOfTwo(drawnHeight),
    drawnWidth,
    drawnHeight,
  };
}

function resize(rgba, width, height, targetWidth, targetHeight) {
  const out = Buffer.alloc(targetWidth * targetHeight * 4);
  const xRatio = width / targetWidth;
  const yRatio = height / targetHeight;

  for (let y = 0; y < targetHeight; y++) {
    const y0 = Math.floor(y * yRatio);
    const y1 = Math.max(y0 + 1, Math.min(height, Math.ceil((y + 1) * yRatio)));
    for (let x = 0; x < targetWidth; x++) {
      const x0 = Math.floor(x * xRatio);
      const x1 = Math.max(x0 + 1, Math.min(width, Math.ceil((x + 1) * xRatio)));

      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const i = (sy * width + sx) * 4;
          const alpha = rgba[i + 3];
          r += rgba[i] * alpha; g += rgba[i + 1] * alpha; b += rgba[i + 2] * alpha;
          a += alpha; n += 1;
        }
      }
      const o = (y * targetWidth + x) * 4;
      if (a > 0) {
        out[o] = Math.round(r / a); out[o + 1] = Math.round(g / a); out[o + 2] = Math.round(b / a);
      }
      out[o + 3] = Math.round(a / n);
    }
  }
  return out;
}

export function fitWithin(rgba, width, height, maxWidth, maxHeight) {
  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  if (scale >= 1) return { rgba, width, height };
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  return { rgba: resize(rgba, width, height, w, h), width: w, height: h };
}

export function padInto(rgba, width, height, canvasWidth, canvasHeight) {
  const fitted = fitWithin(rgba, width, height, canvasWidth, canvasHeight);
  const out = Buffer.alloc(canvasWidth * canvasHeight * 4);
  const left = Math.floor((canvasWidth - fitted.width) / 2);
  const top = Math.floor((canvasHeight - fitted.height) / 2);

  for (let y = 0; y < fitted.height; y++) {
    const from = y * fitted.width * 4;
    out.set(fitted.rgba.subarray(from, from + fitted.width * 4), ((top + y) * canvasWidth + left) * 4);
  }
  return { rgba: out, width: canvasWidth, height: canvasHeight };
}

export function crop(rgba, width, height, box) {
  const out = Buffer.alloc(box.width * box.height * 4);
  for (let y = 0; y < box.height; y++) {
    const from = ((box.y0 + y) * width + box.x0) * 4;
    out.set(rgba.subarray(from, from + box.width * 4), y * box.width * 4);
  }
  return { rgba: out, width: box.width, height: box.height };
}

function paint(rgba, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const image = new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength), width, height);
  canvas.getContext('2d', { willReadFrequently: true }).putImageData(image, 0, 0);
  return canvas;
}

export async function loadImage(file) {
  const bitmap = await createImageBitmap(file);
  const width = bitmap.width;
  const height = bitmap.height;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(bitmap, 0, 0);
  const data = context.getImageData(0, 0, width, height);
  bitmap.close();

  return { rgba: Buffer.from(data.data), width, height };
}

export function toDataUrl(rgba, width, height) {
  return paint(rgba, width, height).toDataURL('image/png');
}

/** Via a data URL rather than toBlob, which goes round the task queue and is slow. */
export function toPngBytes(rgba, width, height) {
  const url = toDataUrl(rgba, width, height);
  const encoded = atob(url.slice(url.indexOf(',') + 1));
  const bytes = new Uint8Array(encoded.length);
  for (let i = 0; i < encoded.length; i++) bytes[i] = encoded.charCodeAt(i);
  return bytes;
}

export function toPngUrl(rgba, width, height) {
  return URL.createObjectURL(new Blob([toPngBytes(rgba, width, height)], { type: 'image/png' }));
}
