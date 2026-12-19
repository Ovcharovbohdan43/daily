import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Chip } from '@/components/chip';
import { Spacing } from '@/constants/theme';
import { acceptMessage, dismissMessage, discussMessage, type AgentMessage } from '@/features/agent/agent';
import { useT } from '@/i18n';

/**
 * The answers under a message the server-side Daily wrote first (see features/agent). The message
 * itself is in the conversation like Daily's other replies; these buttons sit right under it until
 * answered: the proposal («Да» / its own label), talk it over, no. After «Да» the cards of what
 * changed take their place.
 */
export function AgentAnswers({ message, onDiscuss }: { message: AgentMessage; onDiscuss: (question: string) => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);

  const accept = async () => {
    if (busy) return;
    setBusy(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    await acceptMessage(message).finally(() => setBusy(false));
  };
  const discuss = () => {
    Haptics.selectionAsync();
    discussMessage(message);
    onDiscuss(t.agent.discussQ(message.text));
  };
  const dismiss = () => {
    Haptics.selectionAsync();
    dismissMessage(message.id);
  };

  return (
    <Animated.View entering={FadeIn.duration(300)} style={styles.answers}>
      {message.actions.length > 0 ? <Chip label={message.accept_label || t.agent.yes} selected onPress={() => void accept()} /> : null}
      <Chip label={t.agent.discuss} onPress={discuss} />
      <Chip label={t.agent.no} onPress={dismiss} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // Lined up with the bubble, past Daily's avatar (30) and its gap.
  answers: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, paddingLeft: 30 + Spacing.sm },
});
