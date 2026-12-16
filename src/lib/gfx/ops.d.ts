import type { Fix, Plan, PreparedImage } from './types';

export function normaliseName(input: string): string;
export function prepareImage(file: Blob, options?: { fit?: boolean }): Promise<PreparedImage>;
export function planAdd(
  doc: unknown,
  index: unknown,
  options: { name: string; image: PreparedImage; slots?: string[] },
): Promise<Plan>;
export function planReplace(
  doc: unknown,
  index: unknown,
  options: { hash: number; image: PreparedImage },
): Promise<Plan>;
export function planDelete(doc: unknown, index: unknown, options: { hash: number }): Plan;
export function planFix(doc: unknown, index: unknown, fix: Fix): Plan;
export function applyPlan(
  doc: unknown,
  plan: Plan,
): { bytes: Uint8Array; doc: unknown; index: unknown };
export function planUseCharacter(
  doc: unknown,
  index: unknown,
  options: { hash: number; characterId: number },
): Plan;
export function planGiveHeldIcons(doc: unknown, index: unknown): Plan;
export function planDropUnused(doc: unknown, index: unknown, options: { characterIds: number[] }): Plan;
