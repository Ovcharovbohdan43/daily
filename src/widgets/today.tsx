import { Button, HStack, Image, Link, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { buttonStyle, containerBackground, font, foregroundStyle, lineLimit, padding, strikethrough, widgetURL } from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

/**
 * The «Today» Home Screen and Lock Screen widget.
 *
 * IMPORTANT: a function marked 'widget' is turned into a string at build time and runs in the
 * widget's own JavaScript runtime, not in the app. It may use only its arguments and the
 * @expo/ui components and modifiers: no imports of app code, no outside variables, no i18n.
 * Everything it shows (texts included) arrives in props, built by src/features/widgets/index.ts.
 *
 * The tick button works without opening the app (iOS 17+): it only adds the task's key to
 * `doneKeys`, the widget redraws it as done, and the app completes the task the next time it runs
 * (features/widgets: reconcile). A key is `id@remindAt`, so a tap on a repeating task completes
 * exactly the occurrence the widget showed, never the next one.
 */
export interface TodayTask {
  key: string;
  title: string;
  time: string;
  /** The time has come, not ticked off yet: orange. */
  late: boolean;
  /** Hours late, or from an earlier day: shown in the usual grey, not as an alarm. */
  overdue: boolean;
}

export interface TodayProps {
  heading: string;
  date: string;
  emptyText: string;
  allDoneText: string;
  countText: string;
  moreText: string;
  addLabel: string;
  dictateLabel: string;
  accent: string;
  tasks: TodayTask[];
  doneKeys: string[];
}

export const EMPTY_TODAY: TodayProps = {
  heading: 'Today',
  date: '',
  emptyText: 'Open Daily to see your day',
  allDoneText: '',
  countText: '',
  moreText: '',
  addLabel: 'Add',
  dictateLabel: 'Dictate',
  accent: '#F7487A',
  tasks: [],
  doneKeys: [],
};

const TodayWidgetLayout = (props: TodayProps, env: WidgetEnvironment) => {
  'widget';
  const family = env.widgetFamily ?? 'systemMedium';
  const dark = env.colorScheme === 'dark';
  const bg = dark ? '#1C1C1E' : '#FFFFFF';
  const done = props.doneKeys || [];
  const open = (props.tasks || []).filter((t) => done.indexOf(t.key) === -1);

  if (family === 'accessoryInline') {
    const next = open[0];
    return <Text>{next ? `${next.time ? next.time + ' ' : ''}${next.title}` : props.allDoneText || props.heading}</Text>;
  }
  if (family === 'accessoryCircular') {
    return (
      <VStack spacing={0} modifiers={[widgetURL('dailyplanner://')]}>
        <Text modifiers={[font({ size: 22, weight: 'bold', design: 'rounded' })]}>{String(open.length)}</Text>
        <Image systemName="checklist" size={11} />
      </VStack>
    );
  }
  if (family === 'accessoryRectangular') {
    const shown = open.slice(0, 2);
    return (
      <VStack alignment="leading" spacing={1} modifiers={[widgetURL('dailyplanner://')]}>
        <Text modifiers={[font({ textStyle: 'headline' }), lineLimit(1)]}>{shown.length ? props.countText : props.allDoneText || props.emptyText}</Text>
        {shown.map((t) => (
          <Text key={t.key} modifiers={[font({ textStyle: 'caption' }), lineLimit(1)]}>
            {t.time ? `${t.time} ${t.title}` : t.title}
          </Text>
        ))}
      </VStack>
    );
  }

  const max = family === 'systemSmall' ? 3 : family === 'systemLarge' ? 8 : 3;
  const shown = (props.tasks || []).slice(0, max);
  const hidden = (props.tasks || []).length - shown.length;
  const interactive = family !== 'systemSmall';

  const row = (t: TodayTask) => {
    const isDone = done.indexOf(t.key) !== -1;
    const label = (
      <HStack spacing={6}>
        <Text
          modifiers={[
            font({ textStyle: family === 'systemSmall' ? 'caption' : 'subheadline' }),
            lineLimit(1),
            foregroundStyle(isDone ? { type: 'hierarchical', style: 'tertiary' } : { type: 'hierarchical', style: 'primary' }),
            strikethrough({ isActive: isDone, pattern: 'solid' }),
          ]}>
          {t.title}
        </Text>
        <Spacer />
        {t.time ? (
          <Text modifiers={[font({ textStyle: 'caption' }), foregroundStyle(t.late && !isDone ? 'orange' : { type: 'hierarchical', style: 'secondary' })]}>
            {t.time}
          </Text>
        ) : null}
      </HStack>
    );
    if (!interactive) return <HStack key={t.key}>{label}</HStack>;
    return (
      <HStack key={t.key} spacing={8}>
        <Button
          target={`done_${t.key}`}
          modifiers={[buttonStyle('plain')]}
          onPress={() => ({ doneKeys: isDone ? done : done.concat([t.key]) })}>
          <Image systemName={isDone ? 'checkmark.circle.fill' : 'circle'} size={20} color={props.accent} />
        </Button>
        {label}
      </HStack>
    );
  };

  return (
    <VStack alignment="leading" spacing={family === 'systemLarge' ? 8 : 6} modifiers={[containerBackground(bg, 'widget'), widgetURL('dailyplanner://')]}>
      <HStack spacing={6}>
        <VStack alignment="leading" spacing={0}>
          <Text modifiers={[font({ textStyle: 'headline' }), foregroundStyle(props.accent)]}>{props.heading}</Text>
          {family === 'systemSmall' ? null : (
            <Text modifiers={[font({ textStyle: 'caption' }), foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>{props.date}</Text>
          )}
        </VStack>
        <Spacer />
        {family === 'systemSmall' ? (
          <Text modifiers={[font({ size: 20, weight: 'bold', design: 'rounded' })]}>{String(open.length)}</Text>
        ) : (
          <HStack spacing={10}>
            <Link destination="dailyplanner://add?voice=1">
              <Image systemName="mic.circle.fill" size={26} color={props.accent} />
            </Link>
            <Link destination="dailyplanner://add">
              <Image systemName="plus.circle.fill" size={26} color={props.accent} />
            </Link>
          </HStack>
        )}
      </HStack>
      {shown.length === 0 ? (
        <Text modifiers={[font({ textStyle: 'subheadline' }), foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>
          {props.allDoneText || props.emptyText}
        </Text>
      ) : (
        shown.map(row)
      )}
      {hidden > 0 ? (
        <Text modifiers={[font({ textStyle: 'caption2' }), foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>{props.moreText}</Text>
      ) : null}
      <Spacer />
    </VStack>
  );
};

export const TodayWidget = createWidget<TodayProps>('TodayWidget', TodayWidgetLayout, EMPTY_TODAY);

const QuickAddWidgetLayout = (props: { label: string; accent: string }, env: WidgetEnvironment) => {
  'widget';
  if (env.widgetFamily === 'accessoryCircular') {
    return (
      <VStack modifiers={[widgetURL('dailyplanner://add?voice=1')]}>
        <Image systemName="mic.fill" size={22} />
      </VStack>
    );
  }
  const bg = env.colorScheme === 'dark' ? '#1C1C1E' : '#FFFFFF';
  return (
    <VStack spacing={8} modifiers={[containerBackground(bg, 'widget'), widgetURL('dailyplanner://add?voice=1'), padding({ all: 4 })]}>
      <Image systemName="mic.circle.fill" size={54} color={props.accent} />
      <Text modifiers={[font({ textStyle: 'headline' }), lineLimit(2)]}>{props.label}</Text>
    </VStack>
  );
};

export const QuickAddWidget = createWidget<{ label: string; accent: string }>('QuickAddWidget', QuickAddWidgetLayout, {
  label: 'Dictate a task',
  accent: '#F7487A',
});
