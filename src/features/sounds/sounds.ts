import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { useSyncExternalStore } from 'react';

import { getMeta, setMeta } from '@/db/client';

/**
 * Short interface sounds. On by default; the switch is in Settings (meta key 'sounds': '0' = off).
 *
 * They follow the ringer switch (silent iPhone: no sound) and mix with whatever else is playing, so music
 * or a podcast never stops for a tick. The audio mode is shared by the whole app: voice capture changes it
 * to record, and calls restoreSoundMode() when it is done.
 *
 * To add a sound: put the file in assets/sounds/ and a line in SOURCES, then call playSound('<name>').
 * Where the files come from (and their licences): assets/sounds/README.md.
 */
const SOURCES = {
  /** A task ticked off (checkbox or swipe). */
  'task-done': require('@/assets/sounds/task-done.mp3'),
  /** Everything for today is done: the celebration. Stops any other sound first. */
  'all-done': require('@/assets/sounds/all-done.mp3'),
  /** A new task saved. */
  'task-created': require('@/assets/sounds/task-created.mp3'),
  /** A checklist item ticked off. */
  checklist: require('@/assets/sounds/checklist.mp3'),
  /** A task snoozed to a later time. */
  snooze: require('@/assets/sounds/snooze.mp3'),
  /** Voice capture starts and ends. */
  'voice-start': require('@/assets/sounds/voice-start.mp3'),
  'voice-stop': require('@/assets/sounds/voice-stop.mp3'),
} as const;

export type SoundName = keyof typeof SOURCES;

/** Interface sounds sit under everything else: quieter than they seem in a test. */
const VOLUME: Record<SoundName, number> = {
  'task-done': 0.6,
  'all-done': 0.8,
  'task-created': 0.6,
  checklist: 0.5,
  snooze: 0.6,
  'voice-start': 0.6,
  'voice-stop': 0.6,
};

let enabled = true;
const listeners = new Set<() => void>();
const players = new Map<SoundName, AudioPlayer>();

/** Silent switch respected, other apps' audio keeps playing. */
export async function restoreSoundMode(): Promise<void> {
  await setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers', allowsRecording: false }).catch(() => {});
}

function player(name: SoundName): AudioPlayer {
  let p = players.get(name);
  if (!p) {
    p = createAudioPlayer(SOURCES[name]);
    p.volume = VOLUME[name];
    players.set(name, p);
  }
  return p;
}

/** Reads the switch and loads the players ahead, so the first tick is not late. */
export async function loadSounds(): Promise<void> {
  enabled = (await getMeta('sounds')) !== '0';
  listeners.forEach((l) => l());
  await restoreSoundMode();
  if (enabled) (Object.keys(SOURCES) as SoundName[]).forEach((n) => { try { player(n); } catch {} });
}

export async function setSoundsEnabled(value: boolean): Promise<void> {
  enabled = value;
  listeners.forEach((l) => l());
  if (!value) {
    players.forEach((p) => p.remove());
    players.clear();
  }
  await setMeta('sounds', value ? '1' : '0');
}

export function useSoundsEnabled(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => enabled,
  );
}

/** Plays a sound from the start; does nothing when sounds are off. Never throws: a sound is never worth an error. */
/** Restarting the same sound faster than this only stutters: the one already playing is kept. */
const MIN_GAP_MS = 90;
let current: { name: SoundName; at: number; token: number } | null = null;
let tokens = 0;

/**
 * One sound at a time, the newest wins: starting a sound stops whatever is playing (the celebration
 * after the last «done» takes over from the «done» sound instead of playing on top of it).
 */
export function playSound(name: SoundName): void {
  if (!enabled) return;
  const now = Date.now();
  if (current && current.name === name && now - current.at < MIN_GAP_MS) return;
  const token = ++tokens;
  current = { name, at: now, token };
  try {
    const p = player(name);
    players.forEach((other) => {
      if (other !== p) other.pause();
    });
    // Back to the start first. The seek is async: if a newer sound started meanwhile, stay silent.
    const start = () => {
      if (current?.token === token) p.play();
    };
    void p.seekTo(0).then(start, start);
  } catch {
    // ignore
  }
}
