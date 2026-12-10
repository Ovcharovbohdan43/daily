import { tr } from '@/i18n';

/** Smart lists are addressed by these ids in /list/[id]; anything else is a user list id. */
export const SMART: Record<string, { readonly title: string; icon: string; color: string }> = {
  today: { get title() { return tr().lists.smart.today; }, icon: 'sun.max.fill', color: '#2F6BFF' },
  important: { get title() { return tr().lists.smart.important; }, icon: 'flag.fill', color: '#E8950C' },
  overdue: { get title() { return tr().lists.smart.overdue; }, icon: 'exclamationmark.circle.fill', color: '#E5484D' },
  all: { get title() { return tr().lists.smart.all; }, icon: 'tray.2.fill', color: '#5E6168' },
  done: { get title() { return tr().lists.smart.done; }, icon: 'checkmark.circle.fill', color: '#2DA44E' },
};
