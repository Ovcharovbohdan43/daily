import { NativeTabs } from 'expo-router/native-tabs';
import { unstable_getMaterialSymbolSourceAsync } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { Platform, type ImageSourcePropType } from 'react-native';

import { MATERIAL } from '@/constants/symbols';

import { useAgent } from '@/features/agent/agent';
import { useRituals } from '@/features/rituals/use-rituals';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/i18n';

const TAB_ICONS = { index: 'sun.max.fill', upcoming: 'calendar', all: 'square.grid.2x2.fill', assistant: 'sparkles' } as const;
type Tab = keyof typeof TAB_ICONS;

/**
 * Android tab icons: NativeTabs takes SF Symbols only on iOS, so on Android the matching Material
 * Symbols are rendered to images once. Undefined on iOS and while loading.
 */
function useAndroidTabIcons(): Partial<Record<Tab, ImageSourcePropType>> {
  const [icons, setIcons] = useState<Partial<Record<Tab, ImageSourcePropType>>>({});
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let alive = true;
    const tabs = Object.keys(TAB_ICONS) as Tab[];
    // White: the tab bar tints template icons itself.
    Promise.all(tabs.map((tab) => unstable_getMaterialSymbolSourceAsync(MATERIAL[TAB_ICONS[tab]], 24, '#FFFFFF')))
      .then((sources) => {
        if (!alive) return;
        const out: Partial<Record<Tab, ImageSourcePropType>> = {};
        tabs.forEach((tab, i) => {
          const src = sources[i];
          if (src) out[tab] = src;
        });
        setIcons(out);
      })
      .catch((e) => console.warn('[tabs] icons', e));
    return () => {
      alive = false;
    };
  }, []);
  return icons;
}

export default function TabsLayout() {
  const theme = useTheme();
  const t = useT();
  const android = useAndroidTabIcons();
  useRituals();
  // A coral dot on the assistant tab while Daily has written something not yet seen.
  const unread = useAgent().inbox.some((m) => m.status === 'new');
  return (
    <NativeTabs tintColor={theme.accent} badgeBackgroundColor={theme.accent}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>{t.tabs.today}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={TAB_ICONS.index} src={android.index} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="upcoming">
        <NativeTabs.Trigger.Label>{t.tabs.upcoming}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={TAB_ICONS.upcoming} src={android.upcoming} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="all">
        <NativeTabs.Trigger.Label>{t.tabs.lists}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={TAB_ICONS.all} src={android.all} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="assistant">
        <NativeTabs.Trigger.Label>{t.tabs.assistant}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={TAB_ICONS.assistant} src={android.assistant} />
        <NativeTabs.Trigger.Badge hidden={!unread} />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
