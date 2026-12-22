import { Directory, File, Paths } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';
import { Alert, Linking } from 'react-native';

import { db } from '@/db/client';
import type { Attachment } from '@/features/tasks/types';
import { tr } from '@/i18n';
import { emit } from '@/lib/events';
import { newId } from '@/lib/id';
import { showActionSheet } from '@/lib/action-sheet';

import type { PickedFile } from './types';

/**
 * Photos and files are copied into the app's own Documents/attachments folder.
 * Only the FILE NAME is stored: iOS changes the absolute container path between
 * installs/updates, so the URI is rebuilt at runtime (see `attachmentUri`).
 * `upload_status` is ready for the server sync in phase 4.
 */
const DIR_NAME = 'attachments';

function dir(): Directory {
  const d = new Directory(Paths.document, DIR_NAME);
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return d;
}

export function attachmentUri(a: Attachment): string {
  return new File(Paths.document, DIR_NAME, a.localUri).uri;
}

interface Row {
  id: string;
  task_id: string;
  local_uri: string;
  remote_path: string | null;
  mime: string | null;
  size: number | null;
  upload_status: Attachment['uploadStatus'];
  created_at: number;
  name: string | null;
}

const toAttachment = (r: Row): Attachment => ({
  id: r.id,
  taskId: r.task_id,
  localUri: r.local_uri,
  remotePath: r.remote_path,
  mime: r.mime,
  size: r.size,
  uploadStatus: r.upload_status,
  createdAt: r.created_at,
  name: r.name,
});

export async function listAttachments(taskId: string): Promise<Attachment[]> {
  const rows = await db.getAllAsync<Row>('SELECT * FROM attachments WHERE task_id = ? ORDER BY created_at', taskId);
  return rows.map(toAttachment);
}

/** Copies picked photos or files into the app folder and links them to the task. */
export async function attachFiles(taskId: string, files: PickedFile[]): Promise<number> {
  const target = dir();
  let saved = 0;
  for (const f of files) {
    const id = newId();
    const ext = (f.name.includes('.') ? f.name.split('.').pop()! : (f.uri.split('.').pop() ?? 'bin')).toLowerCase().slice(0, 5);
    const stored = `${id}.${ext}`;
    const dest = new File(target, stored);
    await new File(f.uri).copy(dest);
    await db.runAsync(
      `INSERT INTO attachments (id, task_id, local_uri, mime, size, upload_status, created_at, name)
       VALUES (?, ?, ?, ?, ?, 'local', ?, ?)`,
      id,
      taskId,
      stored,
      f.mime,
      f.size ?? dest.size ?? null,
      Date.now(),
      f.name,
    );
    saved++;
  }
  if (saved) emit('tasks:changed');
  return saved;
}

const fromAsset = (a: ImagePicker.ImagePickerAsset): PickedFile => ({
  uri: a.uri,
  name: a.fileName ?? `photo.${a.uri.split('.').pop() ?? 'jpg'}`,
  mime: a.mimeType ?? 'image/jpeg',
  size: a.fileSize ?? null,
});

export function deniedAlert(title: string) {
  const t = tr();
  Alert.alert(title, t.photos.allowInSettings, [
    { text: t.common.cancel, style: 'cancel' },
    { text: t.common.openSettings, onPress: () => Linking.openSettings() },
  ]);
}

export async function pickFromLibrary(): Promise<PickedFile[]> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    deniedAlert(tr().photos.noAccessPhotos);
    return [];
  }
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: true,
    selectionLimit: 10,
    quality: 0.7,
  });
  return res.canceled ? [] : res.assets.map(fromAsset);
}

export async function pickFromCamera(): Promise<PickedFile[]> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) {
    deniedAlert(tr().photos.noAccessCamera);
    return [];
  }
  const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 });
  return res.canceled ? [] : res.assets.map(fromAsset);
}

/** Any file from «Файлы» / iCloud Drive: PDF, documents, tickets... */
export async function pickDocuments(): Promise<PickedFile[]> {
  const res = await DocumentPicker.getDocumentAsync({ type: '*/*', multiple: true, copyToCacheDirectory: true });
  if (res.canceled) return [];
  return res.assets.map((a) => ({ uri: a.uri, name: a.name, mime: a.mimeType ?? 'application/octet-stream', size: a.size ?? null }));
}

/** «Сделать фото / Выбрать из галереи / Выбрать файл», then the matching picker. */
export function pickAttachments(): Promise<PickedFile[]> {
  const t = tr();
  return new Promise((resolve, reject) =>
    showActionSheet(
      { options: [t.photos.take, t.photos.library, t.photos.file, t.common.cancel], cancelButtonIndex: 3 },
      (i) => {
        const pick = [pickFromCamera, pickFromLibrary, pickDocuments][i];
        if (!pick) return resolve([]);
        pick().then(resolve, reject);
      },
    ),
  );
}

export async function addAttachments(taskId: string): Promise<number> {
  return attachFiles(taskId, await pickAttachments());
}

/** Opens a non-photo file in the iOS share sheet (preview, «Открыть в...», save to Files). */
export async function openAttachment(a: Attachment): Promise<void> {
  await Sharing.shareAsync(attachmentUri(a), { mimeType: a.mime ?? undefined, dialogTitle: a.name ?? undefined });
}

export async function deleteAttachment(a: Attachment): Promise<void> {
  try {
    const f = new File(Paths.document, DIR_NAME, a.localUri);
    if (f.exists) f.delete();
  } catch (e) {
    console.warn('[attachments] file delete failed', e);
  }
  await db.runAsync('DELETE FROM attachments WHERE id = ?', a.id);
  emit('tasks:changed');
}
