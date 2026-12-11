import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { BRAND_YELLOW, Brand } from '@/constants/images';

/** Daily's face in a yellow circle: the assistant's avatar next to its messages. */
export function DailyAvatar({ size = 30 }: { size?: number }) {
  return (
    <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2, backgroundColor: BRAND_YELLOW }]}>
      <Image source={Brand.head} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} accessibilityIgnoresInvertColors />
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { overflow: 'hidden' },
});
