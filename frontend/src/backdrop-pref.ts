import { useSyncExternalStore } from 'react';
import { storage } from './utils/storage';
import { BACKDROPS, BackdropId, setBackdrop } from './theme';

// The page theme is a device preference (kept on the phone, like the intro state). The default
// "Langit" is free; every other theme needs Pro, and a lapsed Pro falls back to Langit.
const KEY = 'backdrop-theme';
const PHOTO_KEY = 'backdrop-photo';
let chosen: BackdropId = 'langit';
let allowed = false;
const apply = () => setBackdrop(allowed ? chosen : 'langit');

/** "Foto saya": the user's own picture, softened so text on top stays readable. */
export const PHOTO_LEVELS = ['soft', 'medium', 'strong'] as const;
export type PhotoLevel = typeof PHOTO_LEVELS[number];
export type BackdropPhoto = { uri: string; level: PhotoLevel };
let photo: BackdropPhoto | null = null;
const photoListeners = new Set<() => void>();
const emitPhoto = () => photoListeners.forEach(fn => fn());
const subscribePhoto = (fn: () => void) => { photoListeners.add(fn); return () => { photoListeners.delete(fn); }; };
const validPhoto = (value: any): BackdropPhoto | null =>
  value && typeof value.uri === 'string' && value.uri && (PHOTO_LEVELS as readonly string[]).includes(value.level) ? { uri: value.uri, level: value.level } : null;

export function useBackdropPhoto() {
  return useSyncExternalStore(subscribePhoto, () => photo, () => null);
}
export const backdropPhoto = () => photo;

export async function loadBackdropChoice() {
  const [saved, savedPhoto] = await Promise.all([storage.getItem<any>(KEY, null), storage.getItem<string | null>(PHOTO_KEY, null)]);
  try { photo = validPhoto(savedPhoto ? JSON.parse(savedPhoto) : null); } catch { photo = null; }
  emitPhoto();
  if ((BACKDROPS as readonly string[]).includes(saved)) chosen = saved as BackdropId;
  apply();
}
export function setBackdropAllowed(pro: boolean) { allowed = pro; apply(); }
export async function chooseBackdrop(id: BackdropId) {
  chosen = id; apply();
  await storage.setItem(KEY, id);
}
export async function setBackdropPhoto(next: BackdropPhoto | null) {
  photo = next; emitPhoto();
  if (next) await storage.setItem(PHOTO_KEY, JSON.stringify(next)); else await storage.removeItem(PHOTO_KEY);
}
export const backdropChoice = () => chosen;

/** The user's gender picks the character in the illustrated themes: a boy for "pria", a girl for "wanita". */
export type BackdropGender = '' | 'pria' | 'wanita';
let gender: BackdropGender = '';
const genderListeners = new Set<() => void>();
export function setBackdropGender(value: unknown) {
  const next: BackdropGender = value === 'pria' || value === 'wanita' ? value : '';
  if (next === gender) return;
  gender = next; genderListeners.forEach(fn => fn());
}
export function useBackdropGender() {
  return useSyncExternalStore(fn => { genderListeners.add(fn); return () => { genderListeners.delete(fn); }; }, () => gender, () => '' as BackdropGender);
}
