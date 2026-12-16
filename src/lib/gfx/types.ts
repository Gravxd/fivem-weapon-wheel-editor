
export type Project = {
  bytes: Uint8Array;
  doc: unknown;
  index: unknown;
  fileName: string;
  ytd: { fileName: string } | null;
};

export type Weapon = {
  hash: number;
  label: string;
  name: string | null;
  nameSource: 'built-in' | 'symbol' | null;
  symbol: string | null;
  title: string;
  slots: string[];
  inMaster: boolean;
  blank: boolean;
  kind: 'embedded' | 'atlas' | 'blank' | 'broken';
  width: number | null;
  height: number | null;
  atlas: string | null;
  bytes: number;
  oversized: boolean;
};

export type Fix =
  | { kind: 'drop-export'; name: string; characterId: number; label: string }
  | { kind: 'drop-orphans'; label: string }
  | { kind: 'give-held-icons'; label: string };

export type Problem = {
  id: string;
  severity: 'error' | 'warn' | 'info';
  title: string;
  detail: string;
  fix?: Fix;
  compare?: string;
};

export type DuplicatePlacement = {
  container: string;
  label: string;
  wheel: boolean;
  reached: boolean;
  hash: number | null;
};

export type DuplicateEntry = {
  characterId: number;
  kind: 'embedded' | 'atlas' | 'broken';
  reason: string | null;
  width: number | null;
  height: number | null;
  atlas: string | null;
  bytes: number;
  exported: boolean;
  placedBy: DuplicatePlacement[];
  onWheel: boolean;
  whenHeld: boolean;
  hash: number | null;
};

export type Duplicate = { name: string; entries: DuplicateEntry[] };

export type SlotInfo = {
  name: string;
  frames: number;
  slot: number;
  label: string;
  position: string;
  examples: string[];
};

export type Summary = {
  fileName: string;
  ytdName: string | null;
  fileBytes: number;
  embeddedBytes: number;
  counts: {
    total: number;
    named: number;
    custom: number;
    vanilla: number;
    blank: number;
    onWheel: number;
  };
  slots: SlotInfo[];
  weapons: Weapon[];
  problems: Problem[];
};

export type PreparedImage = {
  rgba: Uint8Array;
  width: number;
  height: number;
  original: { width: number; height: number };
  art: { width: number; height: number };
  recommended: { width: number; height: number; drawnWidth: number; drawnHeight: number };
  resized: boolean;
  opaque: boolean;
  name: string;
};

export type Plan = {
  kind: 'add' | 'replace' | 'override' | 'fill' | 'delete' | 'fix' | 'repoint' | 'held-icons';
  name: string;
  hash: number | null;
  title: string;
  steps: string[];
  warnings: string[];
  preview?: { width: number; height: number };
  edits: unknown[];
};
