// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026 The Analog contributors
/**
 * Web shell: the installable PWA (iPhone, iPad, Android, any desktop browser), and `npm run dev`.
 *
 * What a browser can do, it does here: the rest countdown and the AMTAP stopwatch go into a notification with
 * −15 / +15 / Skip (and Stop) buttons when the app is in the background, the service worker (pwa/sw.js) queues those
 * taps for `drainActions`, the screen stays on through the Wake Lock API, exports go through the share sheet or a
 * download, the automatic backups live in the browser's own storage, and the sync folder is a folder the person picks
 * (File System Access, where the browser has it).
 *
 * What a browser can't: wake a suspended page on time. A background tab or installed app usually keeps its timers
 * for the length of a rest on Android and desktop, so the "Rest over" alert arrives; iOS suspends a backgrounded web
 * app within seconds, so there the rest ends in the app (bar, bell) when it is opened again.
 */
import { webStore } from './webStore';
import type { Haptic, NativeTimerAction, Platform, PlatformHandlers, SyncFile, TimerAction } from './types';

const REST_TAG = 'analog-rest';
const HOLD_TAG = 'analog-hold';
const SYNC_DIR_NAME = 'Analog Sync';
const BACKUP_RE = /^analog-backup-.*\.json$/;
const SYNC_RE = /^analog-sync-[\w-]+\.json$/;

/* ---------------------------------------------------------------- notifications */

const canNotify = () => typeof Notification !== 'undefined' && Notification.permission === 'granted';

async function registration(): Promise<ServiceWorkerRegistration | null> {
  try {
    return (await navigator.serviceWorker?.getRegistration()) ?? null;
  } catch {
    return null;
  }
}

type NoteOptions = NotificationOptions & { actions?: { action: string; title: string }[]; renotify?: boolean; vibrate?: number[]; timestamp?: number };

async function notify(title: string, options: NoteOptions): Promise<void> {
  if (!canNotify()) return;
  const reg = await registration();
  try {
    if (reg) await reg.showNotification(title, options);
    else new Notification(title, options);
  } catch (err) {
    console.warn('[web] notification', err);
  }
}

async function closeNotes(tag: string): Promise<void> {
  const reg = await registration();
  if (!reg) return;
  try {
    for (const n of await reg.getNotifications({ tag })) n.close();
  } catch {
    /* nothing to close */
  }
}

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });

/* ---------------------------------------------------------------- timers */

interface RestNote {
  endsAt: number;
  title: string;
  next: string;
  sound: boolean;
}

let rest: RestNote | null = null;
/** The last rest, so "+15 s / +30 s" from the "Rest over" alert can start a new one with the same text. */
let lastRest: RestNote | null = null;
let restTimer: ReturnType<typeof setTimeout> | null = null;
let hold: { startedAt: number; title: string; line: string } | null = null;

const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

function showRestNote() {
  if (!rest) return;
  void notify(rest.title || 'Rest', {
    tag: REST_TAG,
    body: `Until ${clock(rest.endsAt)}${rest.next ? ` · Next: ${rest.next}` : ''}`,
    silent: true,
    renotify: false,
    timestamp: rest.endsAt,
    data: { kind: 'rest', ...rest },
    actions: [
      { action: 'minus15', title: '−15 s' },
      { action: 'plus15', title: '+15 s' },
      { action: 'skip', title: 'Skip' },
    ],
  });
}

function showRestOver(r: RestNote) {
  void notify('Rest over', {
    tag: REST_TAG,
    body: r.next || 'Time for the next set.',
    silent: !r.sound,
    renotify: true,
    vibrate: [250, 120, 250],
    requireInteraction: false,
    data: { kind: 'restOver', ...r },
    actions: [
      { action: 'over15', title: '+15 s' },
      { action: 'over30', title: '+30 s' },
    ],
  });
}

function showHoldNote() {
  if (!hold) return;
  void notify(hold.title || 'Hold', {
    tag: HOLD_TAG,
    body: `${hold.line ? `${hold.line} · ` : ''}started ${clock(hold.startedAt)}`,
    silent: true,
    timestamp: hold.startedAt,
    data: { kind: 'hold', ...hold },
    actions: [{ action: 'stop', title: 'Stop' }],
  });
}

function scheduleRestEnd() {
  if (restTimer) clearTimeout(restTimer);
  restTimer = null;
  if (!rest) return;
  const r = rest;
  restTimer = setTimeout(
    () => {
      restTimer = null;
      rest = null;
      // In front, the app's own bar and bell take it; the notification is for when Analog is in the background.
      if (hidden()) showRestOver(r);
      else void closeNotes(REST_TAG);
    },
    Math.max(0, r.endsAt - Date.now()),
  );
  if (hidden()) showRestNote();
}

/** A tap from a notification: move this side's timer the way the app's store will move its own. */
function applyLocal(a: NativeTimerAction) {
  if (a.action === 'plus15' && rest) rest = { ...rest, endsAt: rest.endsAt + 15000 };
  else if (a.action === 'minus15' && rest) rest = { ...rest, endsAt: Math.max(a.at, rest.endsAt - 15000) };
  else if ((a.action === 'over15' || a.action === 'over30') && lastRest) rest = { ...lastRest, endsAt: a.at + (a.action === 'over15' ? 15000 : 30000) };
  else if (a.action === 'skip') rest = null;
  else if (a.action === 'stop') hold = null;
  else return;
  if (rest) lastRest = rest;
  scheduleRestEnd();
  if (!rest && a.action === 'skip') void closeNotes(REST_TAG);
}

/** Ids of queued taps already applied from a live message, so the resume drain doesn't apply them twice. */
const applied = new Set<string>();
const ACTIONS = new Set<TimerAction>(['minus15', 'plus15', 'skip', 'stop', 'restOver', 'over15', 'over30']);

/* ---------------------------------------------------------------- wake lock */

let wantAwake = false;
let wakeLock: { release(): Promise<void>; released?: boolean } | null = null;

async function acquireWakeLock() {
  const wl = (navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void>; released?: boolean }> } }).wakeLock;
  if (!wl || !wantAwake || hidden() || (wakeLock && !wakeLock.released)) return;
  try {
    wakeLock = await wl.request('screen');
  } catch {
    /* low battery, or not allowed here: the screen is the person's to manage */
  }
}

/* ---------------------------------------------------------------- files */

const coarse = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

/** Phones and tablets with a share sheet (iOS, Android) hand the file to it, like the Android app does. */
export function sharesFiles(): boolean {
  return coarse() && typeof navigator.share === 'function' && typeof navigator.canShare === 'function';
}

function download(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: fileName, rel: 'noopener' });
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

const isAbort = (err: unknown) => err instanceof DOMException && err.name === 'AbortError';

type SavePicker = (o: { suggestedName: string; types?: { description: string; accept: Record<string, string[]> }[] }) => Promise<FileSystemFileHandle & { createWritable(): Promise<{ write(d: Blob | string): Promise<void>; close(): Promise<void> }> }>;

/** Share sheet on a phone, the Save dialog where the browser has one, a download otherwise. Null when cancelled. */
async function deliver(blob: Blob, fileName: string, mime: string, shareTitle: string): Promise<string | null> {
  const file = new File([blob], fileName, { type: mime });
  if (sharesFiles() && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: shareTitle });
      return fileName;
    } catch (err) {
      if (isAbort(err)) return null;
      // NotAllowedError (the tap's permission ran out while the file was made): fall through to a download.
    }
  }
  const picker = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  if (picker && !coarse()) {
    const ext = fileName.split('.').pop() ?? 'txt';
    try {
      const handle = await picker({ suggestedName: fileName, types: [{ description: ext.toUpperCase(), accept: { [mime]: [`.${ext}`] } }] });
      const w = await handle.createWritable();
      await w.write(blob);
      await w.close();
      return handle.name;
    } catch (err) {
      if (isAbort(err)) return null;
    }
  }
  download(blob, fileName);
  return fileName;
}

function base64Blob(base64: string, mime: string): Blob {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/* ---------------------------------------------------------------- sync folder (File System Access) */

interface DirHandle {
  name: string;
  kind: 'directory';
  getDirectoryHandle(name: string, o?: { create?: boolean }): Promise<DirHandle>;
  getFileHandle(name: string, o?: { create?: boolean }): Promise<FileSystemFileHandle & { createWritable(): Promise<{ write(d: string): Promise<void>; close(): Promise<void> }> }>;
  values(): AsyncIterable<{ kind: 'file' | 'directory'; name: string; getFile?(): Promise<File> }>;
  queryPermission?(o: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission?(o: { mode: 'readwrite' }): Promise<PermissionState>;
}

type DirPicker = (o?: { id?: string; mode?: 'readwrite'; startIn?: string }) => Promise<DirHandle>;
const dirPicker = (): DirPicker | undefined => (typeof window !== 'undefined' ? (window as unknown as { showDirectoryPicker?: DirPicker }).showDirectoryPicker : undefined);
const dirKey = (dir: string) => `syncdir:${dir}`;

async function syncDir(dir: string): Promise<DirHandle> {
  const h = await webStore.get<DirHandle>('kv', dirKey(dir));
  if (!h) throw new Error('This browser has lost the sync folder. Press Change… and pick it again.');
  let state = (await h.queryPermission?.({ mode: 'readwrite' })) ?? 'granted';
  if (state !== 'granted') {
    try {
      state = (await h.requestPermission?.({ mode: 'readwrite' })) ?? state;
    } catch {
      /* needs a tap: asked from Sync now, not from a background sync */
    }
  }
  if (state !== 'granted') throw new Error('The browser needs your OK to use the sync folder again. Press Sync now, or Change… and pick it.');
  return h;
}

/* ---------------------------------------------------------------- the platform */

export const web: Platform = {
  kind: 'web',
  storageLabel: 'this browser',

  async init(h: PlatformHandlers) {
    document.addEventListener('visibilitychange', () => {
      if (hidden()) {
        if (rest) showRestNote();
        if (hold) showHoldNote();
        return;
      }
      void closeNotes(HOLD_TAG);
      void closeNotes(REST_TAG);
      void acquireWakeLock();
      h.onResume();
    });
    window.addEventListener('focus', () => h.onResume());

    // Taps on a notification's buttons while the page is alive. The service worker also queued them, for a page
    // that was frozen; `drainActions` skips the ones already applied here.
    navigator.serviceWorker?.addEventListener('message', (e: MessageEvent) => {
      const m = e.data as { type?: string; id?: string; action?: TimerAction; at?: number } | null;
      if (m?.type !== 'analog-action' || !m.id || !m.action || !ACTIONS.has(m.action) || typeof m.at !== 'number') return;
      if (applied.has(m.id)) return;
      applied.add(m.id);
      void webStore.delete('actions', m.id).catch(() => undefined);
      const a = { action: m.action, at: m.at };
      applyLocal(a);
      h.onTimerAction(a);
    });

    // The phone's back gesture and the browser's Back walk the app's own pages first, as on Android.
    let armed = false;
    const arm = () => {
      if (armed) return;
      armed = true;
      history.pushState({ analog: 'page' }, '');
    };
    // A shared program link (…/#d=…, the web twin of analog://program?d=…) opened the app, at launch or while it
    // was already open (then only the hash changes).
    const takeLink = (): boolean => {
      const link = /[#?&]d=([^&#\s]+)/.exec(location.hash) ?? /[?&]d=([^&#\s]+)/.exec(location.search);
      if (!link) return false;
      history.replaceState(history.state, '', location.pathname);
      h.onDeepLink(`analog://program?d=${link[1]}`);
      return true;
    };
    window.addEventListener('popstate', () => {
      // Following a link to #d=… also fires popstate: that's an import, not Back.
      if (takeLink()) return;
      armed = false;
      if (h.onBack()) arm();
      // Nothing left in the app: the next Back leaves it. Any tap arms the trap again.
    });
    window.addEventListener('hashchange', () => void takeLink());
    window.addEventListener('pointerdown', arm, { capture: true, passive: true });
    window.addEventListener('keydown', arm, { capture: true, passive: true });
    takeLink();
  },

  startRest(endsAt, title, next, sound) {
    rest = { endsAt, title, next, sound };
    lastRest = rest;
    scheduleRestEnd();
  },
  adjustRest(deltaMs) {
    if (!rest) return;
    rest = { ...rest, endsAt: Math.max(Date.now(), rest.endsAt + deltaMs) };
    lastRest = rest;
    scheduleRestEnd();
  },
  cancelRest() {
    rest = null;
    scheduleRestEnd();
    void closeNotes(REST_TAG);
  },
  showStopwatch(startedAt, title, line) {
    hold = { startedAt, title, line };
    if (hidden()) showHoldNote();
  },
  cancelStopwatch() {
    hold = null;
    void closeNotes(HOLD_TAG);
  },
  // Android's quiet "workout in progress" note has no web twin: a browser notification can be swiped away and
  // would buzz on every change.
  showWorkout() {},
  cancelWorkout() {},

  async drainActions() {
    let queued: { key: string; value: NativeTimerAction }[];
    try {
      queued = await webStore.takeAll<NativeTimerAction>('actions');
    } catch {
      return [];
    }
    const out = queued
      .filter((q) => !applied.has(q.key) && q.value && ACTIONS.has(q.value.action))
      .map((q) => q.value)
      .sort((a, b) => a.at - b.at);
    applied.clear();
    for (const a of out) applyLocal(a);
    return out;
  },
  nativeRestAlarm: () => false,

  async requestNotificationPermission() {
    if (typeof Notification === 'undefined') return false;
    if (Notification.permission === 'granted') return true;
    if (Notification.permission === 'denied') return false;
    try {
      return (await Notification.requestPermission()) === 'granted';
    } catch {
      return false;
    }
  },
  async canScheduleExactAlarms() {
    return true;
  },
  async openExactAlarmSettings() {},

  async keepAwake(on) {
    wantAwake = on;
    if (on) await acquireWakeLock();
    else if (wakeLock) {
      const l = wakeLock;
      wakeLock = null;
      await l.release().catch(() => undefined);
    }
  },
  haptic(kind: Haptic) {
    if (typeof navigator.vibrate !== 'function') return;
    const pattern: Record<Haptic, number | number[]> = { light: 10, medium: 20, heavy: 40, selection: 5, success: [15, 60, 15] };
    try {
      navigator.vibrate(pattern[kind]);
    } catch {
      /* not allowed before the first tap */
    }
  },
  async openExternal(url) {
    window.open(url, '_blank', 'noopener,noreferrer');
  },

  saveText: (fileName, mime, contents) => deliver(new Blob([contents], { type: mime }), fileName, mime, 'Save your Analog data'),
  saveImage: (fileName, base64) => deliver(base64Blob(base64, 'image/png'), fileName, 'image/png', 'Share'),

  /** Kept in this browser's own storage, beside the database: a safety net for a bad edit or a broken update, not for a lost phone. */
  async writeBackup(fileName, contents, keep) {
    await webStore.put('backups', fileName, contents);
    const ours = await web.listBackups();
    const old = ours.slice(Math.max(1, keep));
    for (const name of old) await webStore.delete('backups', name);
    return { path: fileName, pruned: old.length };
  },
  async backupFolder() {
    return "this browser's storage for Analog (export a backup to keep a copy anywhere else)";
  },
  async listBackups() {
    try {
      return (await webStore.keys('backups')).filter((n) => BACKUP_RE.test(n)).sort().reverse();
    } catch {
      return [];
    }
  },
  async readBackup(fileName) {
    const text = await webStore.get<string>('backups', fileName);
    if (typeof text !== 'string') throw new Error('That backup is no longer in this browser.');
    return text;
  },

  // Chrome and Edge on a computer can read and write a folder the person picks (their Dropbox, OneDrive…).
  // Safari, Firefox and phones can't: they sync with a pairing code or the sync file.
  syncFolderMode: dirPicker() ? 'pick' : 'none',
  async pickSyncFolder() {
    const pick = dirPicker();
    if (!pick) return null;
    let parent: DirHandle;
    try {
      parent = await pick({ id: 'analog-sync', mode: 'readwrite', startIn: 'documents' });
    } catch (err) {
      if (isAbort(err)) return null;
      throw err;
    }
    const dir = parent.name === SYNC_DIR_NAME ? parent : await parent.getDirectoryHandle(SYNC_DIR_NAME, { create: true });
    const label = parent.name === SYNC_DIR_NAME ? SYNC_DIR_NAME : `${parent.name}/${SYNC_DIR_NAME}`;
    await webStore.put('kv', dirKey(label), dir);
    return label;
  },
  async fixedSyncFolder() {
    throw new Error('The web app syncs through a folder you pick.');
  },
  async cloudFolders() {
    return [];
  },
  async readSyncFiles(dir, skipName) {
    const h = await syncDir(dir);
    const out: SyncFile[] = [];
    for await (const entry of h.values()) {
      if (entry.kind !== 'file' || !SYNC_RE.test(entry.name) || entry.name === skipName || !entry.getFile) continue;
      out.push({ name: entry.name, text: await (await entry.getFile()).text() });
    }
    return out;
  },
  /** A writable stream writes to a hidden copy and swaps it in on close: the file is never half-written. */
  async writeSyncFile(dir, fileName, contents) {
    const h = await syncDir(dir);
    const w = await (await h.getFileHandle(fileName, { create: true })).createWritable();
    await w.write(contents);
    await w.close();
  },
  async revealFolder() {
    /* a web page can't open a folder window */
  },
};
