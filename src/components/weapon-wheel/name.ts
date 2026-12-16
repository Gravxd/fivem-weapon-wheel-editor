import { signedHash } from '@/lib/gfx/weapon-names';
import type { Weapon } from '@/lib/gfx/types';

export function cleanName(input: string) {
  return input.trim().toUpperCase().replace(/\s+/g, '_');
}

/** Null when the name is usable. `self` is the weapon being renamed, which may keep its own name. */
export function nameProblem(input: string, weapons: Weapon[], self?: number): string | null {
  const name = cleanName(input);
  if (!name) return 'Enter a weapon name';
  if (!/^[A-Z0-9_]+$/.test(name)) return 'Letters, numbers and underscores only';
  if (name.length > 120) return 'Too long';

  const hash = signedHash(name);
  if (hash === self) return 'That name already matches this weapon';
  if (weapons.some(w => w.hash === hash && !w.blank)) return `${name} already has an icon`;
  return null;
}
