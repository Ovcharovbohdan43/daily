import { adminClient, json, userFromRequest } from '../_shared/auth.ts';

/**
 * POST with the user's access token: deletes the account. The profile row (and anything
 * else referencing auth.users with ON DELETE CASCADE) goes with it. Required by App Store rules.
 */
Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  try {
    const user = await userFromRequest(req);
    if (!user) return json({ error: 'unauthorized' }, 401);
    const { error } = await adminClient().auth.admin.deleteUser(user.id);
    if (error) {
      console.error('[delete-account]', error.message);
      return json({ error: 'delete_failed' }, 500);
    }
    return json({ ok: true });
  } catch (e) {
    console.error('[delete-account]', e);
    return json({ error: 'server_error' }, 500);
  }
});
