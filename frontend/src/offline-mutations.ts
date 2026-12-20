import { api } from './api';
import { translate } from './i18n';
import { storage } from './utils/storage';

export type OfflineMutationType = 'settings' | 'alarm' | 'sunnah' | 'quran-bookmark';
export type OfflineMutationMethod = 'POST' | 'PUT' | 'DELETE';

export type OfflineMutation = {
  type: OfflineMutationType;
  key: string;
  method: OfflineMutationMethod;
  path: string;
  body?: unknown;
  updatedAt: number;
};

type NewOfflineMutation = Omit<OfflineMutation, 'updatedAt'>;
type SyncResult = { synced: number; pending: number };

const queueKey = (userId: string) => `offline-mutation-queue:${userId}`;
const syncLocks = new Map<string, Promise<SyncResult>>();
const queueLocks = new Map<string, Promise<unknown>>();

/** Serializes read-modify-write of one user's queue so a change made during a sync is never lost. */
function withQueueLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const previous = queueLocks.get(userId) || Promise.resolve();
  const next = previous.then(fn, fn);
  const settled = next.catch(() => undefined);
  queueLocks.set(userId, settled);
  void settled.then(() => { if (queueLocks.get(userId) === settled) queueLocks.delete(userId); });
  return next;
}

/** A 4xx other than auth/timeout/rate-limit fails the same way forever (cap reached, invalid value). */
function isPermanentFailure(error: any) {
  const status = Number(error?.status);
  return status >= 400 && status < 500 && ![401, 403, 408, 425, 429].includes(status);
}

/**
 * Re-applies queued alarm changes on top of a fresh server list, so a GET that lands before
 * the queue syncs cannot resurrect a deleted alarm or drop one created offline.
 */
export function applyPendingAlarmMutations(serverList: any[], mutations: OfflineMutation[], localList: any[] = []) {
  return mutations.filter(item => item.type === 'alarm').sort((a, b) => a.updatedAt - b.updatedAt).reduce((current, item) => {
    if (item.method === 'DELETE') return current.filter(alarm => alarm.id !== item.key);
    const local = localList.find(alarm => alarm.id === item.key);
    const body = { ...(item.body as any || {}) }; delete body.client_id;
    const value = { ...(current.find(alarm => alarm.id === item.key) || {}), ...(local || {}), ...body, id: item.key };
    return current.some(alarm => alarm.id === item.key) ? current.map(alarm => alarm.id === item.key ? value : alarm) : [...current, value];
  }, Array.isArray(serverList) ? serverList : []);
}

/** The newest queued settings change, applied over what the server returned. */
export function applyPendingSettingsMutation(serverSettings: any, mutations: OfflineMutation[]) {
  const pending = mutations.filter(item => item.type === 'settings' && item.body).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  return pending ? { ...serverSettings, ...(pending.body as any) } : serverSettings;
}

const mutationId = (mutation: Pick<OfflineMutation, 'type' | 'key'>) => `${mutation.type}:${mutation.key}`;

export async function readOfflineMutations(userId: string): Promise<OfflineMutation[]> {
  return ((await storage.getItem<any>(queueKey(userId), [])) as OfflineMutation[] | null) || [];
}

export function applyPendingSunnahMutations(value: any, mutations: OfflineMutation[]) {
  return mutations.filter(item => item.type === 'sunnah' && item.body && typeof (item.body as any).key === 'string')
    .reduce((current, item) => {
      const body = item.body as { key: string; day: string; done: boolean };
      const today = Array.isArray(current?.today) ? current.today : [];
      const recent = { ...(current?.recent || {}) };
      const forDay = Array.isArray(recent[body.day]) ? recent[body.day] : (body.day === current?.date ? today : []);
      const next = body.done
        ? (forDay.includes(body.key) ? forDay : [...forDay, body.key])
        : forDay.filter((key: string) => key !== body.key);
      recent[body.day] = next;
      return { ...current, today: body.day === current?.date ? next : today, recent };
    }, value);
}

export function applyPendingQuranBookmarkMutations(value: any, mutations: OfflineMutation[]) {
  const initial = Array.isArray(value) ? value : [];
  return mutations.filter(item => item.type === 'quran-bookmark' && item.body && typeof (item.body as any).surah === 'number' && typeof (item.body as any).verse === 'number')
    .reduce((current, item) => {
      const body = item.body as { surah: number; verse: number };
      const exists = current.some((bookmark: any) => bookmark.surah === body.surah && bookmark.verse === body.verse);
      if (item.method === 'DELETE') return current.filter((bookmark: any) => !(bookmark.surah === body.surah && bookmark.verse === body.verse));
      return exists ? current : [{ ...body, created_at: new Date(item.updatedAt).toISOString() }, ...current];
    }, initial);
}

export function enqueueOfflineMutation(userId: string, mutation: NewOfflineMutation) {
  return withQueueLock(userId, () => enqueueUnlocked(userId, mutation));
}

async function enqueueUnlocked(userId: string, mutation: NewOfflineMutation) {
  const current = await readOfflineMutations(userId);
  const previous = current.find(item => mutationId(item) === mutationId(mutation));
  const nextMutation: OfflineMutation = { ...mutation, updatedAt: Math.max(Date.now(), (previous?.updatedAt || 0) + 1) };
  const next = current.filter(item => mutationId(item) !== mutationId(nextMutation));
  next.push(nextMutation);
  if (!await storage.setItem(queueKey(userId), next as any)) throw new Error(translate('ui3.offline.changeNotSaved'));
}

async function syncQueue(userId: string): Promise<SyncResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { synced: 0, pending: (await readOfflineMutations(userId)).length };
  }

  const initial = await readOfflineMutations(userId);
  if (!initial.length) return { synced: 0, pending: 0 };

  let synced = 0;
  const completed = new Map<string, number>();
  for (const mutation of initial) {
    try {
      await api(mutation.path, mutation.body, mutation.method, 5000);
      completed.set(mutationId(mutation), mutation.updatedAt);
      synced += 1;
    } catch (error: any) {
      // A delete is idempotent from the app's point of view. This also clears a
      // local alarm that was created and removed before the first sync.
      if (mutation.method === 'DELETE' && Number(error?.status) === 404) {
        completed.set(mutationId(mutation), mutation.updatedAt);
        synced += 1;
      } else if (isPermanentFailure(error)) {
        // Retrying a rejected change forever blocks nothing but drains battery and data.
        completed.set(mutationId(mutation), mutation.updatedAt);
      }
    }
  }

  // A tap/edit may have happened while requests were in flight. Only remove an
  // item when the queue still contains the exact version that was sent.
  const remaining = await withQueueLock(userId, async () => {
    const latest = await readOfflineMutations(userId);
    const kept = latest.filter(item => {
      const sentAt = completed.get(mutationId(item));
      return sentAt === undefined || item.updatedAt > sentAt;
    });
    await storage.setItem(queueKey(userId), kept as any);
    return kept;
  });
  return { synced, pending: remaining.length };
}

export async function syncOfflineMutations(userId: string): Promise<SyncResult> {
  const running = syncLocks.get(userId);
  if (running) return running;
  const promise = syncQueue(userId).finally(() => syncLocks.delete(userId));
  syncLocks.set(userId, promise);
  return promise;
}

/** Account deletion: drop changes still waiting to be sent for this user. */
export function clearOfflineMutations(userId: string) {
  return withQueueLock(userId, () => storage.removeItem(queueKey(userId)));
}
