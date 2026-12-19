# Interface sounds

Played by `src/features/sounds/sounds.ts` (`playSound('<name>')`). Short, quiet, one family of sounds.
They follow the iPhone silent switch and mix with other audio; users can turn them off in Settings.

All files were trimmed (silence at both ends, 30 ms kept, 40 ms fade-out), brought to one loudness
(about -20 dB mean, peaks under -1 dB), mono 44.1 kHz. In-app sounds are MP3; the reminder sound is WAV
because iOS does not take MP3 for notifications.

| File | Event | Where |
|---|---|---|
| task-done.mp3 | A task ticked off (checkbox, swipe, task screen). Quieter than the rest on purpose (it plays most often) | task-row, swipeable-task-row, task/[id] |
| all-done.mp3 | Everything for today is done (celebration) | celebration |
| task-created.mp3 | A task saved (new task screen, AI review) | add, ai-review |
| checklist.mp3 | A checklist item ticked off | task-checklist |
| snooze.mp3 | A task snoozed from the menu | features/tasks/snooze-options |
| voice-start.mp3, voice-stop.mp3 | Voice capture starts / ends | voice-capture |
| notification.wav | Reminders, the morning digest, the test notification | app.json (expo-notifications `sounds`), features/reminders |

## Sources and licences

| File | Source | Licence |
|---|---|---|
| checklist.mp3 | "Bubble Pop 04" by Universfield, Pixabay (id 323580) | Pixabay Content License: commercial use, no attribution |
| task-done.mp3 | "Smooth notify alert toast warn", Pixabay (id 274736), author TODO | TODO: Pixabay Content License? |
| the others | TODO: fill in (author, site, link) | TODO |

Adding a sound: put the file here, add it to `SOURCES` and `VOLUME` in sounds.ts, list it in both tables.
Changing notification.wav: new native build, and bump `SOUND_VERSION` in features/reminders/scheduler.ts.
