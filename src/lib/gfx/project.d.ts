import type { Duplicate, Project, Summary } from './types';

export function open(bytes: Uint8Array, fileName?: string): Project;
export function summarise(project: Project): Summary;
export function attachYtd(project: Project, bytes: Uint8Array, fileName: string): Promise<Project>;
export function pixelsFor(
  project: Project,
  hash: number,
): Promise<{ rgba: Uint8Array; width: number; height: number; kind: 'embedded' | 'atlas' }>;
export function thumbnailFor(project: Project, hash: number): Promise<string>;
export function previewFor(
  project: Project,
  hash: number,
): Promise<{ url: string; width: number; height: number; source: 'embedded' | 'atlas' }>;
export function pngFor(project: Project, hash: number): Promise<Uint8Array>;
export function describeDuplicate(project: Project, name: string): Duplicate;
export function pixelsForCharacter(
  project: Project,
  characterId: number,
): Promise<{ rgba: Uint8Array; width: number; height: number; kind: 'embedded' | 'atlas' }>;
export function previewForCharacter(
  project: Project,
  characterId: number,
): Promise<{ url: string; width: number; height: number }>;
