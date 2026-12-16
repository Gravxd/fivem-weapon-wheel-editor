export function toDataUrl(rgba: Uint8Array, width: number, height: number): string;
export function toPngBytes(rgba: Uint8Array, width: number, height: number): Uint8Array;
export function toPngUrl(rgba: Uint8Array, width: number, height: number): string;
export function loadImage(file: Blob): Promise<{ rgba: Uint8Array; width: number; height: number }>;
