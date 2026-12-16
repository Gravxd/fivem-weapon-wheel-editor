export type Thumb = { url: string | null; error: string | null };

const CONCURRENCY = 3;

export class ThumbStore {
  private cache = new Map<number, Thumb>();
  private listeners = new Map<number, Set<() => void>>();
  private queue: number[] = [];
  private queued = new Set<number>();
  private active = 0;
  private generation = 0;

  constructor(private load: (hash: number) => Promise<string>) {}

  subscribe = (hash: number, notify: () => void) => {
    let group = this.listeners.get(hash);
    if (!group) this.listeners.set(hash, (group = new Set()));
    group.add(notify);
    return () => {
      group.delete(notify);
      if (!group.size) this.listeners.delete(hash);
    };
  };

  get = (hash: number): Thumb | undefined => this.cache.get(hash);

  want(hashes: number[]) {
    this.queue = [];
    this.queued.clear();
    for (const hash of hashes) {
      if (this.cache.has(hash)) continue;
      this.queue.push(hash);
      this.queued.add(hash);
    }
    this.pump();
  }

  private pump() {
    while (this.active < CONCURRENCY && this.queue.length) {
      const hash = this.queue.shift() as number;
      this.queued.delete(hash);
      this.active += 1;
      const generation = this.generation;

      this.load(hash)
        .then(url => {
          if (generation !== this.generation) { URL.revokeObjectURL(url); return; }
          this.put(hash, { url, error: null });
        })
        .catch((error: unknown) => {
          if (generation !== this.generation) return;
          this.put(hash, { url: null, error: error instanceof Error ? error.message : 'It would not decode.' });
        })
        .finally(() => {
          this.active -= 1;
          if (generation === this.generation) this.pump();
        });
    }
  }

  private put(hash: number, thumb: Thumb) {
    this.cache.set(hash, thumb);
    for (const notify of this.listeners.get(hash) || []) notify();
  }

  clear() {
    this.generation += 1;
    for (const thumb of this.cache.values()) if (thumb.url) URL.revokeObjectURL(thumb.url);
    this.cache.clear();
    this.queue = [];
    this.queued.clear();
    for (const group of this.listeners.values()) for (const notify of group) notify();
  }
}
