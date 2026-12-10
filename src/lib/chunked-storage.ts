/** Minimal async key/value store, e.g. expo-secure-store (Keychain). */
export interface KeyValueStore {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

/**
 * PURE adapter: Supabase auth storage on top of a small-value store.
 * Some iOS versions refuse Keychain values over ~2 KB (bytes, not characters) and a session can be larger,
 * so values are split: `<key>.n` holds the count, `<key>.0..n-1` the parts.
 * 400 characters is at most 1600 bytes even for 4-byte UTF-8 characters.
 */
export const CHUNK = 400;
const safe = (key: string) => key.replace(/[^A-Za-z0-9._-]/g, '_');

export function chunkedStorage(store: KeyValueStore) {
  return {
    async getItem(key: string): Promise<string | null> {
      const k = safe(key);
      const n = Number(await store.getItemAsync(`${k}.n`));
      if (!n) return null;
      const parts: string[] = [];
      for (let i = 0; i < n; i++) {
        const p = await store.getItemAsync(`${k}.${i}`);
        if (p == null) return null;
        parts.push(p);
      }
      return parts.join('');
    },
    async setItem(key: string, value: string): Promise<void> {
      const k = safe(key);
      const old = Number(await store.getItemAsync(`${k}.n`)) || 0;
      const parts: string[] = [];
      // Split by code points so a surrogate pair is never cut in half.
      const chars = Array.from(value);
      for (let i = 0; i < chars.length; i += CHUNK) parts.push(chars.slice(i, i + CHUNK).join(''));
      if (parts.length === 0) parts.push('');
      for (let i = 0; i < parts.length; i++) await store.setItemAsync(`${k}.${i}`, parts[i]);
      await store.setItemAsync(`${k}.n`, String(parts.length));
      for (let i = parts.length; i < old; i++) await store.deleteItemAsync(`${k}.${i}`);
    },
    async removeItem(key: string): Promise<void> {
      const k = safe(key);
      const n = Number(await store.getItemAsync(`${k}.n`)) || 0;
      for (let i = 0; i < n; i++) await store.deleteItemAsync(`${k}.${i}`);
      await store.deleteItemAsync(`${k}.n`);
    },
  };
}
