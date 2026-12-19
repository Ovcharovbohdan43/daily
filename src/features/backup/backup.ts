import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { db, getMeta, setMeta } from '@/db/client';
import { loadAccent } from '@/features/appearance/accent';
import { loadSounds } from '@/features/sounds/sounds';
import { reindexMemories } from '@/features/memory/repository';
import { tr } from '@/i18n';
import { loadLang } from '@/i18n/persist';
import { emit } from '@/lib/events';

/**
 * Whole-app backup as one JSON file the user keeps in iCloud Drive / Files / messengers.
 * Restore replaces everything. Columns are matched by name, so a backup from an older
 * version restores into a newer schema (missing columns get their defaults).
 */
const APP = 'daily-planner';
const FORMAT = 1;
const TABLES = ['lists', 'tasks', 'checklist_items', 'attachments', 'completions', 'day_notes', 'templates', 'memories', 'meta'] as const;
/** Device-specific meta that must not travel between phones. */
// chat_session: the assistant conversation is a working scratchpad, not data worth restoring.
// pro_until: a cache of the signed-in account's Pro; restoring it would hand Pro to whoever restores.
// Sync state belongs to this phone: a backup restored on another phone must not bring this phone's
// device id or server position with it (both phones would then ignore each other's changes).
const META_SKIP = new Set(['last_response', 'last_backup', 'chat_session', 'pro_until', 'sync_user', 'sync_cursor', 'sync_device', 'sync_last_at', 'sync_user_last']);
const PHOTO_DIR = 'attachments';

type Row = Record<string, string | number | null>;

export interface BackupFile {
  app: typeof APP;
  format: number;
  exportedAt: number;
  tables: Partial<Record<(typeof TABLES)[number], Row[]>>;
  /** file name → base64; absent when exported without photos. */
  photos?: Record<string, string>;
}

export const LAST_BACKUP_KEY = 'last_backup';

export async function lastBackupAt(): Promise<number | null> {
  const v = await getMeta(LAST_BACKUP_KEY);
  return v ? Number(v) : null;
}

export async function exportBackup(withPhotos: boolean): Promise<void> {
  const tables: BackupFile['tables'] = {};
  for (const name of TABLES) {
    let rows = await db.getAllAsync<Row>(`SELECT * FROM ${name}`);
    if (name === 'meta') rows = rows.filter((r) => !META_SKIP.has(String(r.key)));
    // Facts the assistant was told to forget must not survive in a backup file.
    if (name === 'memories') rows = rows.filter((r) => r.deleted_at == null);
    tables[name] = rows;
  }
  const data: BackupFile = { app: APP, format: FORMAT, exportedAt: Date.now(), tables };
  if (withPhotos) {
    data.photos = {};
    for (const a of tables.attachments ?? []) {
      const f = new File(Paths.document, PHOTO_DIR, String(a.local_uri));
      if (f.exists) data.photos[String(a.local_uri)] = await f.base64();
    }
  }
  const day = new Date().toISOString().slice(0, 10);
  const file = new File(Paths.cache, `planner-backup-${day}.json`);
  if (file.exists) file.delete();
  file.create();
  file.write(JSON.stringify(data));
  await Sharing.shareAsync(file.uri, { mimeType: 'application/json', UTI: 'public.json', dialogTitle: tr().backup.export });
  await setMeta(LAST_BACKUP_KEY, String(Date.now()));
}

/** Lets the user pick a file; returns the parsed backup or null if cancelled. Throws on a bad file. */
export async function pickBackup(): Promise<BackupFile | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
  if (res.canceled || !res.assets?.[0]) return null;
  const text = await new File(res.assets[0].uri).text();
  return parseBackup(text);
}

export function parseBackup(text: string): BackupFile {
  let data: BackupFile;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(tr().backup.badFile);
  }
  if (data?.app !== APP || typeof data.format !== 'number' || data.format > FORMAT || !data.tables || !Array.isArray(data.tables.tasks)) {
    throw new Error(tr().backup.badFile);
  }
  return data;
}

export async function restoreBackup(data: BackupFile): Promise<void> {
  // Photos first: if writing fails, the database is still untouched.
  if (data.photos) {
    const dir = new Directory(Paths.document, PHOTO_DIR);
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    for (const [name, b64] of Object.entries(data.photos)) {
      if (!/^[\w.-]+$/.test(name)) continue; // only plain file names, never paths
      const f = new File(dir, name);
      if (f.exists) f.delete();
      f.create();
      f.write(b64, { encoding: 'base64' });
    }
  }
  await db.withTransactionAsync(async () => {
    for (const name of TABLES) {
      const rows = data.tables[name];
      if (!rows) continue;
      const columns = new Set((await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${name})`)).map((c) => c.name));
      if (name === 'meta') await db.runAsync(`DELETE FROM meta WHERE key NOT IN (${[...META_SKIP].map(() => '?').join(',')})`, ...META_SKIP);
      else await db.runAsync(`DELETE FROM ${name}`);
      for (const row of rows) {
        if (name === 'meta' && META_SKIP.has(String(row.key))) continue;
        const keys = Object.keys(row).filter((k) => columns.has(k));
        if (keys.length === 0) continue;
        await db.runAsync(
          `INSERT OR REPLACE INTO ${name} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
          ...keys.map((k) => row[k]),
        );
      }
    }
  });
  await Promise.all([loadAccent().catch(() => {}), loadLang().catch(() => {}), loadSounds().catch(() => {}), reindexMemories()]);
  emit('tasks:changed'); // re-queries every screen and rebuilds the notification queue
}

export function backupTaskCount(data: BackupFile): number {
  return (data.tables.tasks ?? []).filter((t) => t.deleted_at == null).length;
}
