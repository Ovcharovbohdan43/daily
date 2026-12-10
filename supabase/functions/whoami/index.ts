import { isPro, json, userFromRequest } from '../_shared/auth.ts';

/** Diagnostics: who the server thinks the caller is. Returns only the caller's own id and plan. */
Deno.serve(async (req) => {
  try {
    const user = await userFromRequest(req);
    if (!user) return json({ error: 'unauthorized' }, 401);
    return json({ user: user.id.slice(0, 8), pro: await isPro(user.id) });
  } catch (e) {
    console.error('[whoami]', e);
    return json({ error: 'server_error', detail: String(e).slice(0, 200) }, 500);
  }
});
