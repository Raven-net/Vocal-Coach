import type { LyricLine } from '../types/music';

export interface StoredCustomSong {
  id: string;
  title: string;
  artist?: string;
  midiData: ArrayBuffer;
  lrcText?: string;
  addedAt: number;
}

const DB_NAME = 'vocal-coach-songs-db';
const STORE_NAME = 'songs';
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listStoredSongs(): Promise<StoredCustomSong[]> {
  if (typeof indexedDB === 'undefined') return [];
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as StoredCustomSong[]).sort((a, b) => b.addedAt - a.addedAt));
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveStoredSong(song: StoredCustomSong): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(song);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteStoredSong(id: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Parses standard .lrc synced lyrics so custom songs can also display karaoke lyrics!
 * Format: [mm:ss.xx] Lyric text
 */
export function parseLrcLyrics(lrcText: string): LyricLine[] {
  const rawLines = lrcText.split(/\r?\n/);
  const entries: { time: number; text: string }[] = [];
  const timeRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const line of rawLines) {
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    timeRegex.lastIndex = 0;
    while ((match = timeRegex.exec(line)) !== null) {
      const min = parseInt(match[1], 10);
      const sec = parseInt(match[2], 10);
      const fracStr = match[3] ?? '0';
      const frac = parseInt(fracStr.padEnd(3, '0').slice(0, 3), 10) / 1000;
      timestamps.push(min * 60 + sec + frac);
    }
    const text = line.replace(timeRegex, '').trim();
    if (!text) continue;
    for (const t of timestamps) {
      entries.push({ time: t, text });
    }
  }

  entries.sort((a, b) => a.time - b.time);
  return entries.map((e, i) => {
    const endTime = i + 1 < entries.length ? Math.max(e.time + 0.5, entries[i + 1].time - 0.05) : e.time + 4;
    const words = e.text.split(/\s+/).filter(Boolean);
    const wordDur = (endTime - e.time) / Math.max(1, words.length);
    return {
      id: `lrc-${i}`,
      startTime: e.time,
      endTime,
      text: e.text,
      tokens: words.map((w, wi) => ({
        text: w,
        startTime: e.time + wi * wordDur,
        endTime: e.time + (wi + 1) * wordDur,
      })),
    };
  });
}
