import DateTimePicker from '@react-native-community/datetimepicker';
import Constants from 'expo-constants';
import * as WebBrowser from 'expo-web-browser';
import * as Notifications from 'expo-notifications';
import { router, Stack } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { DailyAvatar } from '@/components/daily-avatar';
import { Icon } from '@/components/icon';
import { Radius, Spacing } from '@/constants/theme';
import {
  getPermission,
  getReminderSettings,
  IOS_LIMIT,
  REMINDER_SOUND,
  requestPermission,
  saveReminderSettings,
  syncReminders,
  TASK_CATEGORY,
  WINDOW,
  type PermissionState,
  type ReminderSettings,
} from '@/features/reminders';
import { useAccount } from '@/features/account/session';
import { calendarAvailable, connectCalendar, disconnectCalendar, useCalendarState } from '@/features/calendar/calendar';
import { ensureAiConsent, PRIVACY_URL, revokeAiConsent, SUPPORT_URL, useAiConsent } from '@/features/ai/consent';
import type { RitualSettings } from '@/features/rituals/schedule';
import { getRitualSettings, saveRitualSettings } from '@/features/rituals/settings';
import { ACCENTS, setAccent } from '@/features/appearance/accent';
import { setSoundsEnabled, useSoundsEnabled } from '@/features/sounds/sounds';
import { backupTaskCount, exportBackup, lastBackupAt, pickBackup, restoreBackup } from '@/features/backup/backup';
import { useLiveQuery } from '@/features/tasks/hooks';
import { deleteTemplate, listTemplates } from '@/features/templates/repository';
import { useTheme } from '@/hooks/use-theme';
import { LANGS, useLang, useT } from '@/i18n';
import { setLang } from '@/i18n/persist';
import { formatWhen } from '@/lib/dates';
import { emit, on } from '@/lib/events';
import { showActionSheet } from '@/lib/action-sheet';


export default function SettingsScreen() {
  const theme = useTheme();
  const account = useAccount();
  const t = useT();
  const lang = useLang();
  const soundsOn = useSoundsEnabled();
  const [permission, setPermission] = useState<PermissionState>('undetermined');
  const [queue, setQueue] = useState<Notifications.NotificationRequest[]>([]);
  const [digest, setDigest] = useState<ReminderSettings | null>(null);
  const [rituals, setRituals] = useState<RitualSettings | null>(null);
  const templates = useLiveQuery(listTemplates);
  const lastBackup = useLiveQuery(lastBackupAt);
  const [busy, setBusy] = useState(false);
  const aiConsent = useAiConsent();
  const calendar = useCalendarState();

  const toggleCalendar = async (on: boolean) => {
    if (!on) return void disconnectCalendar();
    // iOS asks only once: after a refusal the switch leads to its settings.
    if (!(await connectCalendar())) {
      Alert.alert(t.calendar.title, t.calendar.denied, [
        { text: t.common.cancel, style: 'cancel' },
        { text: t.common.openSettings, onPress: () => Linking.openSettings() },
      ]);
    }
  };

  const toggleAiConsent = () => {
    if (!aiConsent) return void ensureAiConsent();
    Alert.alert(t.aiConsent.revokeTitle, t.aiConsent.revokeBody, [
      { text: t.common.cancel, style: 'cancel' },
      { text: t.aiConsent.revoke, style: 'destructive', onPress: () => void revokeAiConsent() },
    ]);
  };

  const doExport = () => {
    const options = [t.backup.withPhotos, t.backup.withoutPhotos, t.common.cancel];
    showActionSheet({ title: t.backup.exportTitle, message: t.backup.privacy, options, cancelButtonIndex: 2 }, async (i) => {
      if (i === 2) return;
      setBusy(true);
      try {
        await exportBackup(i === 0);
        emit('tasks:changed'); // refresh «последняя копия»
      } catch (e) {
        Alert.alert(t.backup.failed, String(e instanceof Error ? e.message : e));
      } finally {
        setBusy(false);
      }
    });
  };

  const doImport = async () => {
    try {
      const data = await pickBackup();
      if (!data) return;
      Alert.alert(t.backup.confirmTitle, t.backup.confirmBody(formatWhen(data.exportedAt), backupTaskCount(data)), [
        { text: t.common.cancel, style: 'cancel' },
        {
          text: t.backup.restore,
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            try {
              await restoreBackup(data);
              Alert.alert(t.backup.restored);
            } catch (e) {
              Alert.alert(t.backup.failed, String(e instanceof Error ? e.message : e));
            } finally {
              setBusy(false);
            }
          },
        },
      ]);
    } catch (e) {
      Alert.alert(t.backup.failed, String(e instanceof Error ? e.message : e));
    }
  };

  useEffect(() => {
    getReminderSettings().then(setDigest);
    getRitualSettings().then(setRituals);
  }, []);
  const updateRituals = (next: RitualSettings) => {
    setRituals(next);
    saveRitualSettings(next);
  };


  const refresh = useCallback(() => {
    loadDiagnostics()
      .then(({ permission: p, queue: q }) => {
        setPermission(p);
        setQueue(q);
      })
      .catch((e) => console.warn('[settings]', e));
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => sub.remove();
  }, [refresh]);

  // Initial load (and after reminder changes elsewhere).
  useEffect(() => {
    let alive = true;
    const load = () =>
      loadDiagnostics().then(({ permission: p, queue: q }) => {
        if (!alive) return;
        setPermission(p);
        setQueue(q);
      });
    load();
    const off = on('tasks:changed', () => setTimeout(load, 500));
    return () => {
      alive = false;
      off();
    };
  }, []);

  const updateDigest = async (next: ReminderSettings) => {
    setDigest(next);
    await saveReminderSettings(next);
    await syncReminders();
    refresh();
  };

  const onPermission = async () => {
    if (permission === 'denied') return Linking.openSettings();
    setPermission(await requestPermission());
  };

  const sendTest = async () => {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: t.settings.testTitle,
        body: t.settings.testBody,
        sound: REMINDER_SOUND,
        categoryIdentifier: TASK_CATEGORY,
        data: {},
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 5 },
    });
    Alert.alert(t.common.done, t.settings.testSent);
    refresh();
  };

  const resync = async () => {
    await syncReminders();
    refresh();
  };

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable onPress={() => router.back()} hitSlop={10}>
              <AppText variant="bodyStrong" color="accent">
                {t.common.done}
              </AppText>
            </Pressable>
          ),
        }}
      />
      <ScrollView
        style={{ backgroundColor: theme.background }}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.content}>
        <AppText variant="section" color="textSecondary" style={styles.sectionTitle}>
          {t.account.title}
        </AppText>
        <View style={[styles.card, { backgroundColor: theme.surface }]}>
          <Row
            icon={account.status === 'signedIn' ? 'person.crop.circle.fill' : 'person.crop.circle.badge.plus'}
            label={account.status === 'signedIn' ? (account.email ?? 'Apple ID') : t.account.signInRow}
            value={account.status === 'signedIn' ? (account.pro ? t.account.proForever : t.account.free) : undefined}
            onPress={() => router.push('/account')}
          />
        </View>

        <AppText variant="section" color="textSecondary" style={styles.sectionTitle}>
          {t.settings.reminders}
        </AppText>
        <View style={[styles.card, { backgroundColor: theme.surface }]}>
          <Row
            icon="bell.badge.fill"
            label={t.settings.notifications}
            value={t.settings.permission[permission]}
            valueColor={permission === 'granted' ? 'success' : 'danger'}
            onPress={permission === 'granted' ? undefined : onPermission}
          />
        </View>

        {calendarAvailable() ? (
          <>
            <AppText variant="section" color="textSecondary" style={styles.sectionTitle}>
              {t.calendar.section}
            </AppText>
            <View style={[styles.card, { backgroundColor: theme.surface }]}>
              <View style={styles.row}>
                <Icon name="calendar" size={20} color="accent" />
                <AppText style={styles.flex}>{t.calendar.toggle}</AppText>
                <Switch value={calendar === 'on'} disabled={calendar === 'loading'} onValueChange={(v) => void toggleCalendar(v)} />
              </View>
            </View>
            <AppText variant="caption" color="textSecondary" style={styles.note}>
              {calendar === 'denied' ? t.calendar.denied : t.calendar.hint}
            </AppText>
          </>
        ) : null}

        <AppText variant="section" color="textSecondary" style={styles.sectionTitle}>
          {t.backup.section}
        </AppText>
        <View style={[styles.card, { backgroundColor: theme.surface }]}>
          <Row icon="square.and.arrow.up" label={t.backup.export} onPress={busy ? undefined : doExport} />
          <Row icon="square.and.arrow.down" label={t.backup.import} onPress={busy ? undefined : doImport} />
        </View>
        <AppText variant="caption" color="textSecondary" style={styles.note}>
          {lastBackup ? t.backup.last(formatWhen(lastBackup)) : t.backup.never}. {t.backup.hint}
        </AppText>

        <AppText variant="section" color="textSecondary" style={styles.sectionTitle}>
          {t.settings.language}
        </AppText>
        <View style={[styles.card, { backgroundColor: theme.surface }]}>
          {LANGS.map((l, i) => (
            <Pressable
              key={l.id}
              onPress={() => setLang(l.id)}
              style={({ pressed }) => [styles.row, i > 0 && { borderTopColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth }, { opacity: pressed ? 0.6 : 1 }]}>
              <Icon name="globe" size={20} color="accent" />
              <AppText style={styles.flex}>{l.label}</AppText>
              {lang === l.id ? <Icon name="checkmark" size={16} color="accent" /> : null}
            </Pressable>
          ))}
        </View>

        <View style={[styles.card, styles.gap, { backgroundColor: theme.surface }]}>
          <Row icon="brain.head.profile" label={t.memory.settingsRow} onPress={() => router.push('/memory')} />
          <Row icon="questionmark.circle.fill" label={t.onboarding.replay} onPress={() => router.push('/onboarding')} />
        </View>

        <AppText variant="section" color="textSecondary" style={styles.sectionTitle}>
          {t.settings.appearance}
        </AppText>
        <View style={[styles.card, styles.swatches, { backgroundColor: theme.surface }]}>
          {ACCENTS.map((c, i) => (
            <Pressable key={c} onPress={() => setAccent(c)} hitSlop={4} accessibilityLabel={t.settings.accents[i]}>
              <View style={[styles.swatch, { backgroundColor: c, borderColor: theme.accent === c ? theme.text : 'transparent' }]} />
            </Pressable>
          ))}
        </View>
        <View style={[styles.card, styles.gap, { backgroundColor: theme.surface }]}>
          <View style={styles.row}>
            <Icon name="speaker.wave.2.fill" size={20} color="accent" />
            <AppText style={styles.flex}>{t.settings.sounds}</AppText>
            <Switch value={soundsOn} onValueChange={(v) => void setSoundsEnabled(v)} />
          </View>
        </View>
        <AppText variant="caption" color="textSecondary" style={styles.note}>
          {t.settings.soundsHint}
        </AppText>

        <AppText variant="section" color="textSecondary" style={styles.sectionTitle}>
          {t.settings.templates}
        </AppText>
        <View style={[styles.card, { backgroundColor: theme.surface }]}>
          {(templates ?? []).map((tpl, i) => (
            <Pressable
              key={tpl.id}
              onPress={() => router.push({ pathname: '/template-edit', params: { id: tpl.id } })}
              style={({ pressed }) => [styles.row, i > 0 && { borderTopColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth }, { opacity: pressed ? 0.6 : 1 }]}>
              <Icon name="doc.on.clipboard" size={18} color="accent" />
              <View style={styles.flex}>
                <AppText>{tpl.name}</AppText>
                <AppText variant="caption" color="textSecondary" numberOfLines={1}>
                  {tpl.items.join(' · ')}
                </AppText>
              </View>
              <Pressable
                hitSlop={10}
                accessibilityLabel={t.settings.deleteTemplate(tpl.name)}
                onPress={() =>
                  Alert.alert(t.settings.deleteTemplate(tpl.name), undefined, [
                    { text: t.common.cancel, style: 'cancel' },
                    { text: t.common.delete, style: 'destructive', onPress: () => deleteTemplate(tpl.id) },
                  ])
                }>
                <Icon name="trash" size={16} color="danger" />
              </Pressable>
            </Pressable>
          ))}
          <Pressable
            onPress={() => router.push('/template-edit')}
            style={({ pressed }) => [styles.row, (templates?.length ?? 0) > 0 && { borderTopColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth }, { opacity: pressed ? 0.6 : 1 }]}>
            <Icon name="plus" size={18} color="accent" />
            <AppText color="accent">{t.settings.newTemplate}</AppText>
          </Pressable>
        </View>
        <AppText variant="caption" color="textSecondary" style={styles.note}>
          {t.settings.templatesHint}
        </AppText>

        <AppText variant="section" color="textSecondary" style={styles.sectionTitle}>
          {t.rituals.settings.section}
        </AppText>
        {rituals ? (
          <View style={[styles.card, { backgroundColor: theme.surface }]}>
            <RitualRow
              icon="sun.horizon.fill"
              label={t.rituals.settings.morning}
              enabled={rituals.morningEnabled}
              hour={rituals.morningHour}
              minute={rituals.morningMinute}
              onToggle={(v) => updateRituals({ ...rituals, morningEnabled: v })}
              onTime={(h, m) => updateRituals({ ...rituals, morningHour: h, morningMinute: m })}
            />
            <RitualRow
              icon="moon.stars.fill"
              label={t.rituals.settings.evening}
              enabled={rituals.eveningEnabled}
              hour={rituals.eveningHour}
              minute={rituals.eveningMinute}
              onToggle={(v) => updateRituals({ ...rituals, eveningEnabled: v })}
              onTime={(h, m) => updateRituals({ ...rituals, eveningHour: h, eveningMinute: m })}
            />
            <View style={styles.row}>
              <Icon name="trophy.fill" size={20} color="accent" />
              <AppText style={styles.flex}>{t.rituals.settings.weekly}</AppText>
              <Switch value={rituals.weeklyEnabled} onValueChange={(v) => updateRituals({ ...rituals, weeklyEnabled: v })} />
            </View>
          </View>
        ) : null}
        <AppText variant="caption" color="textSecondary" style={styles.note}>
          {t.rituals.settings.hint}
        </AppText>

        {/* Development builds only: open the ritual screens and the paywall by hand. */}
        {__DEV__ ? (
          <>
            <AppText variant="section" color="textSecondary" style={styles.sectionTitle}>
              Отладка
            </AppText>
            <View style={[styles.card, { backgroundColor: theme.surface }]}>
              <Row icon="sun.horizon.fill" label="Открыть утреннюю сводку" onPress={() => router.push('/morning')} />
              <Row icon="moon.stars.fill" label="Открыть вечерний отчёт" onPress={() => router.push('/evening')} />
              <Row icon="creditcard.fill" label="Открыть экран оплаты" onPress={() => router.push('/paywall')} />
              <Row icon="paperplane.fill" label={t.settings.test} onPress={sendTest} />
              <Row icon="arrow.clockwise" label={t.settings.resync} onPress={resync} />
            </View>
          </>
        ) : null}

        <AppText variant="section" color="textSecondary" style={styles.sectionTitle}>
          {t.settings.digest}
        </AppText>
        <View style={[styles.card, { backgroundColor: theme.surface }]}>
          <View style={styles.row}>
            <Icon name="sun.horizon.fill" size={20} color="accent" />
            <AppText style={styles.flex}>{t.settings.digestToggle}</AppText>
            <Switch
              value={digest?.digestEnabled ?? false}
              disabled={!digest}
              onValueChange={(v) => {
                if (digest) updateDigest({ ...digest, digestEnabled: v });
              }}
            />
          </View>
          {digest?.digestEnabled ? (
            <View style={styles.row}>
              <Icon name="clock" size={20} color="accent" />
              <AppText style={styles.flex}>{t.settings.digestTime}</AppText>
              <DateTimePicker
                mode="time"
                display="compact"
                locale={t.locale}
                minuteInterval={5}
                value={new Date(2000, 0, 1, digest.digestHour, digest.digestMinute)}
                onChange={(_, d) => void (d && updateDigest({ ...digest, digestHour: d.getHours(), digestMinute: d.getMinutes() }))}
              />
            </View>
          ) : null}
        </View>
        <AppText variant="caption" color="textSecondary" style={styles.note}>
          {t.settings.digestHint}
        </AppText>

        <AppText variant="section" color="textSecondary" style={styles.sectionTitle}>
          {t.settings.urgentTitle}
        </AppText>
        <View style={[styles.card, { backgroundColor: theme.surface }]}>
          <View style={styles.row}>
            <Icon name="moon.stars.fill" size={20} color="accent" />
            <AppText style={styles.flex}>{t.settings.urgentToggle}</AppText>
            <Switch
              value={digest?.timeSensitive !== false}
              disabled={!digest}
              onValueChange={(v) => {
                if (digest) updateDigest({ ...digest, timeSensitive: v });
              }}
            />
          </View>
        </View>
        <AppText variant="caption" color="textSecondary" style={styles.note}>
          {t.settings.urgentHint}
        </AppText>

        {/* Development builds only: the iOS notification queue is a debugging aid, not a setting. */}
        {__DEV__ ? (
          <>
        <AppText variant="section" color="textSecondary" style={styles.sectionTitle}>
          {t.settings.queue(queue.length, IOS_LIMIT)}
        </AppText>
        <AppText variant="caption" color="textSecondary" style={styles.note}>
          {t.settings.queueHint(IOS_LIMIT, WINDOW)}
        </AppText>
        <View style={[styles.card, { backgroundColor: theme.surface }]}>
          {queue.length === 0 ? (
            <View style={styles.row}>
              <AppText color="textSecondary">{t.common.empty}</AppText>
            </View>
          ) : (
            queue.slice(0, 15).map((n) => (
              <View key={n.identifier} style={styles.row}>
                <AppText style={styles.flex} numberOfLines={1}>
                  {n.content.title}
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  {triggerTime(n) ? formatWhen(triggerTime(n)) : ''}
                </AppText>
              </View>
            ))
          )}
        </View>
          </>
        ) : null}

        <AppText variant="section" color="textSecondary" style={styles.sectionTitle}>
          {t.about.section}
        </AppText>
        <View style={[styles.card, { backgroundColor: theme.surface }]}>
          <Row
            icon="sparkles"
            label={t.aiConsent.row}
            value={aiConsent == null ? undefined : aiConsent ? t.aiConsent.on : t.aiConsent.off}
            onPress={aiConsent == null ? undefined : toggleAiConsent}
          />
          {PRIVACY_URL ? (
            <Row icon="lock.shield.fill" label={t.about.privacy} onPress={() => void WebBrowser.openBrowserAsync(PRIVACY_URL)} />
          ) : null}
          <Row icon="envelope.fill" label={t.about.contact} onPress={() => router.push('/support')} />
          {SUPPORT_URL ? (
            <Row icon="questionmark.circle.fill" label={t.about.support} onPress={() => void WebBrowser.openBrowserAsync(SUPPORT_URL)} />
          ) : null}
        </View>

        <View style={styles.about}>
          <DailyAvatar size={56} />
          <AppText variant="bodyStrong">Daily</AppText>
          <AppText variant="caption" color="textSecondary">
            {t.settings.version(Constants.expoConfig?.version ?? '')}
          </AppText>
        </View>
      </ScrollView>
    </>
  );
}

async function loadDiagnostics() {
  const permission = await getPermission();
  const all = __DEV__ ? await Notifications.getAllScheduledNotificationsAsync() : [];
  return { permission, queue: all.sort((a, b) => triggerTime(a) - triggerTime(b)) };
}

function triggerTime(n: Notifications.NotificationRequest): number {
  const t = n.trigger as { date?: number | string; value?: number } | null;
  if (t && 'date' in t && t.date != null) return new Date(t.date).getTime();
  if (t && 'value' in t && t.value != null) return t.value;
  return 0;
}

function RitualRow({
  icon,
  label,
  enabled,
  hour,
  minute,
  onToggle,
  onTime,
}: {
  icon: Parameters<typeof Icon>[0]['name'];
  label: string;
  enabled: boolean;
  hour: number;
  minute: number;
  onToggle: (v: boolean) => void;
  onTime: (h: number, m: number) => void;
}) {
  const t = useT();
  return (
    <View style={styles.row}>
      <Icon name={icon} size={20} color="accent" />
      <AppText style={styles.flex}>{label}</AppText>
      {enabled ? (
        <DateTimePicker
          mode="time"
          display="compact"
          locale={t.locale}
          minuteInterval={5}
          value={new Date(2000, 0, 1, hour, minute)}
          onChange={(_, d) => void (d && onTime(d.getHours(), d.getMinutes()))}
        />
      ) : null}
      <Switch value={enabled} onValueChange={onToggle} />
    </View>
  );
}

function Row({
  icon,
  label,
  value,
  valueColor,
  onPress,
}: {
  icon: Parameters<typeof Icon>[0]['name'];
  label: string;
  value?: string;
  valueColor?: 'success' | 'danger';
  onPress?: () => void;
}) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
      <Icon name={icon} size={20} color="accent" />
      <AppText style={styles.flex}>{label}</AppText>
      {value ? (
        <AppText variant="caption" color={valueColor ?? 'textSecondary'}>
          {value}
        </AppText>
      ) : null}
      {onPress ? <Icon name="chevron.right" size={14} color="textSecondary" /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: Spacing.lg, paddingBottom: 60 },
  gap: { marginTop: Spacing.md },
  sectionTitle: { paddingTop: Spacing.lg, paddingBottom: Spacing.sm, paddingHorizontal: Spacing.xs },
  about: { alignItems: 'center', gap: Spacing.xs, paddingTop: Spacing.xxl, paddingBottom: Spacing.lg },
  note: { paddingHorizontal: Spacing.xs, paddingVertical: Spacing.sm },
  card: { borderRadius: Radius.md, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingHorizontal: Spacing.lg, paddingVertical: 14 },
  flex: { flex: 1 },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, padding: Spacing.lg, justifyContent: 'space-between' },
  swatch: { width: 34, height: 34, borderRadius: 17, borderWidth: 3 },
});
