/**
 * Rewrites system URLs before Expo Router sees them.
 * «Share to Daily» (expo-sharing's share extension) opens `dailyplanner://expo-sharing`: there is no
 * such screen, so it goes to the add screen, which picks up the shared text (src/app/add.tsx).
 * Widget links (`dailyplanner://add`, `dailyplanner://add?voice=1`) are real routes and pass as is.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    if (/(^|[/:])expo-sharing([/?#]|$)/.test(path)) return '/add?shared=1';
  } catch {
    // never block a launch on a bad URL
  }
  return path;
}
