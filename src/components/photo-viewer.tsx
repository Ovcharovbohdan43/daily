import { Image } from 'expo-image';
import { FlatList, Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { useT } from '@/i18n';

import { AppText } from './app-text';
import { Icon } from './icon';

/**
 * Full-screen pager over task photos. Tap the photo or «Закрыть» to dismiss.
 * Safe-area insets are unreliable inside a modal sheet, so controls use fixed safe offsets.
 */
const TOP = 60;
const BOTTOM = 44;

export function PhotoViewer({
  uris,
  index,
  onClose,
  onDelete,
}: {
  uris: string[];
  index: number | null;
  onClose: () => void;
  onDelete: (i: number) => void;
}) {
  const { width, height } = useWindowDimensions();
  const t = useT();
  return (
    <Modal visible={index != null} animationType="fade" onRequestClose={onClose} presentationStyle="overFullScreen" transparent>
      <View style={styles.root}>
        {index != null ? (
          <FlatList
            data={uris}
            horizontal
            pagingEnabled
            initialScrollIndex={index}
            getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
            keyExtractor={(u) => u}
            showsHorizontalScrollIndicator={false}
            renderItem={({ item, index: i }) => (
              <View style={{ width, height }}>
                <Pressable style={StyleSheet.absoluteFill} onPress={onClose}>
                  <Image source={{ uri: item }} style={StyleSheet.absoluteFill} contentFit="contain" />
                </Pressable>
                <Pressable onPress={() => onDelete(i)} style={[styles.pill, styles.delete]} hitSlop={10}>
                  <Icon name="trash" size={16} color="danger" />
                  <AppText style={styles.pillText} color="danger">
                    {t.common.delete}
                  </AppText>
                </Pressable>
              </View>
            )}
          />
        ) : null}
        <Pressable onPress={onClose} style={[styles.pill, styles.close]} hitSlop={12} accessibilityLabel={t.common.close}>
          <Icon name="xmark" size={14} color="textOnLight" />
          <AppText style={[styles.pillText, styles.dark]}>{t.common.close}</AppText>
        </Pressable>
        {uris.length > 1 ? (
          <AppText variant="caption" style={styles.hint}>
            {t.photos.swipeHint}
          </AppText>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  pill: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.92)',
  },
  pillText: { fontSize: 15, fontWeight: '600' },
  dark: { color: '#111' },
  close: { top: TOP, right: 16 },
  delete: { bottom: BOTTOM, alignSelf: 'center' },
  hint: { position: 'absolute', top: TOP + 12, left: 16, color: 'rgba(255,255,255,0.6)' },
});
