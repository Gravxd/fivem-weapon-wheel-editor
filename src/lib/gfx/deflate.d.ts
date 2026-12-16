export function inflate(bytes: Uint8Array, limit?: number): Promise<Uint8Array>;
export function deflate(bytes: Uint8Array): Promise<Uint8Array>;
export function inflateRaw(bytes: Uint8Array, limit?: number): Promise<Uint8Array>;
export function isSupported(): boolean;
