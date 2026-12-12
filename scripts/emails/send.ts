/**
 * Sends a rendered e-mail with a sample code through Resend, to see it in a real mail app.
 *   npm run emails:send -- you@example.com                  every template, Russian
 *   npm run emails:send -- you@example.com recovery en      one template, one language
 * RESEND_API_KEY comes from the environment or supabase/.env (not committed).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { TEMPLATES, type Lang } from './content';
import { buildTemplate, renderGo, sample } from './render';

const FROM = 'Daily <no-reply@dailyplannerai.site>';

function apiKey(): string | undefined {
  if (process.env.RESEND_API_KEY) return process.env.RESEND_API_KEY;
  try {
    const env = readFileSync(join(__dirname, '..', '..', 'supabase', '.env'), 'utf8');
    return env.match(/^RESEND_API_KEY=(.+)$/m)?.[1].trim().replace(/^["']|["']$/g, '');
  } catch {
    return undefined;
  }
}

async function main() {
  const [to, only, langArg = 'ru'] = process.argv.slice(2);
  const key = apiKey();
  const lang = langArg as Lang;
  if (!to || !to.includes('@') || (lang !== 'ru' && lang !== 'en')) {
    console.log(`Usage: npm run emails:send -- <to> [${TEMPLATES.map((t) => t.file).join('|')}] [ru|en]`);
    process.exit(1);
  }
  if (!key) throw new Error('RESEND_API_KEY not found (environment or supabase/.env)');
  const list = only ? TEMPLATES.filter((t) => t.file === only) : TEMPLATES;
  if (list.length === 0) throw new Error(`Unknown template: ${only}`);

  for (const tpl of list) {
    const data = sample(lang, to);
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: FROM, to, subject: `[test] ${renderGo(tpl.subject, data)}`, html: renderGo(buildTemplate(tpl), data) }),
    });
    const body = await res.text();
    if (!res.ok) throw new Error(`${tpl.file}: HTTP ${res.status} ${body}`);
    console.log(`  sent  ${tpl.file} (${lang}) to ${to}`);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
