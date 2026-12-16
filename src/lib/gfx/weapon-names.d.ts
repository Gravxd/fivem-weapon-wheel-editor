export function signedHash(text: string): number;
export function isVehicleWeapon(name: string): boolean;
export function describeSlot(name: string): { slot: number; label: string; position: string };
export function buildTable(): Map<number, { name: string; source: string }>;
