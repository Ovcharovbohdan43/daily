import { Alert } from 'react-native';

import { tr } from '@/i18n';
import { showActionSheet } from '@/lib/action-sheet';

import { listTemplates, type Template } from './repository';

/** Native sheet with all templates. Resolves the chosen one or null. */
export async function pickTemplate(): Promise<Template | null> {
  const templates = await listTemplates();
  if (!templates.length) {
    Alert.alert(tr().checklist.noTemplatesTitle, tr().checklist.noTemplatesHint);
    return null;
  }
  return new Promise((resolve) => {
    showActionSheet(
      {
        title: tr().checklist.pickTitle,
        options: [...templates.map((t) => `${t.name} · ${t.items.length}`), tr().common.cancel],
        cancelButtonIndex: templates.length,
      },
      (i) => resolve(i < templates.length ? templates[i] : null),
    );
  });
}
