import { json, userFromRequest } from '../_shared/auth.ts';
import { aiStatus, syncFromRevenueCat } from '../_shared/wallet.ts';

/**
 * POST (Authorization: Bearer <user access token>) → AiStatus (see _shared/wallet.ts) plus `synced`.
 * The app calls it after a purchase or restore, and when it comes to the foreground: Pro and bought
 * packs are read from RevenueCat on the server (secret key), so a modified app cannot grant itself
 * anything. Without REVENUECAT_SECRET_KEY it only reports the stored status (synced: false).
 */
Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  try {
    const user = await userFromRequest(req);
    if (!user) return json({ error: 'unauthorized' }, 401);
    const synced = await syncFromRevenueCat(user.id);
    return json({ ...(await aiStatus(user.id)), synced });
  } catch (e) {
    console.error('[sync-purchases]', e);
    return json({ error: 'server_error' }, 500);
  }
});
