import { Image } from 'expo-image';
import { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { addAttachments, attachmentUri, deleteAttachment, listAttachments, openAttachment } from '@/features/attachments/storage';
import { formatSize, isImageMime } from '@/features/attachments/types';
import { useLiveQuery } from '@/features/tasks/hooks';
import type { Attachment } from '@/features/tasks/types';
import { useTheme } from '@/hooks/use-theme';
import { tr, useT } from '@/i18n';

import { AppText } from './app-text';
import { Icon } from './icon';
import { PhotoViewer } from './photo-viewer';

const THUMB = 84;
const NONE: Attachment[] = [];

/** Photos as a grid (tap to view), other files as rows (tap to open, hold to delete). */
export function TaskPhotos({ taskId }: { taskId: string }) {
  const theme = useTheme();
  const t = useT();
  const loaded = useLiveQuery(useCallback(() => listAttachments(taskId), [taskId]));
  const items = loaded ?? NONE;
  const photos = items.filter((a) => isImageMime(a.mime));
  const files = items.filter((a) => !isImageMime(a.mime));
  const [viewing, setViewing] = useState<number | null>(null);
  const uris = photos.map(attachmentUri);

  const add = () => addAttachments(taskId).catch(fail);

  const remove = (i: number) =>
    Alert.alert(t.photos.deleteConfirm, undefined, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.common.delete,
        style: 'destructive',
        onPress: async () => {
          const target = photos[i];
          if (photos.length <= 1) setViewing(null);
          else setViewing(Math.min(i, photos.length - 2));
          await deleteAttachment(target);
        },
      },
    ]);

  const removeFile = (a: Attachment) =>
    Alert.alert(t.photos.deleteFile, a.name ?? undefined, [
      { text: t.common.cancel, style: 'cancel' },
      { text: t.common.delete, style: 'destructive', onPress: () => deleteAttachment(a) },
    ]);

  return (
    <View style={styles.root}>
      {files.map((a) => (
        <Pressable
          key={a.id}
          onPress={() => openAttachment(a).catch(fail)}
          onLongPress={() => removeFile(a)}
          style={({ pressed }) => [styles.file, { backgroundColor: theme.surfaceMuted, opacity: pressed ? 0.6 : 1 }]}>
          <Icon name="doc.fill" size={20} color="accent" />
          <View style={styles.flex}>
            <AppText numberOfLines={1}>{a.name ?? a.localUri}</AppText>
            {a.size ? (
              <AppText variant="caption" color="textSecondary">
                {formatSize(a.size, t.photos)}
              </AppText>
            ) : null}
          </View>
          <Icon name="square.and.arrow.up" size={16} color="textSecondary" />
        </Pressable>
      ))}
      <View style={styles.grid}>
        {uris.map((uri, i) => (
          <Pressable key={photos[i].id} onPress={() => setViewing(i)}>
            <Image source={{ uri }} style={[styles.thumb, { backgroundColor: theme.surfaceMuted }]} contentFit="cover" transition={150} />
          </Pressable>
        ))}
        <Pressable
          onPress={add}
          style={({ pressed }) => [styles.thumb, styles.add, { backgroundColor: theme.surface, borderColor: theme.border, opacity: pressed ? 0.6 : 1 }]}>
          <Icon name="paperclip" size={22} color="accent" />
          <AppText variant="caption" color="accent">
            {t.common.add}
          </AppText>
        </Pressable>
      </View>
      <PhotoViewer uris={uris} index={viewing} onClose={() => setViewing(null)} onDelete={remove} />
    </View>
  );
}

function fail(e: unknown) {
  console.warn('[attachments]', e);
  Alert.alert(tr().photos.addFailed, String(e));
}

const styles = StyleSheet.create({
  root: { gap: Spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  thumb: { width: THUMB, height: THUMB, borderRadius: Radius.sm },
  add: { alignItems: 'center', justifyContent: 'center', gap: 2, borderWidth: 1, borderStyle: 'dashed' },
  file: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, padding: Spacing.md, borderRadius: Radius.md },
  flex: { flex: 1 },
});
