/**
 * Writes supabase/templates/*.html from scripts/emails/content.ts.
 *   npm run emails:build           write the files
 *   npm run emails:build -- --check  fail if a file is out of date (for CI / before `supabase config push`)
 * Then: npx supabase config diff && npx supabase config push --yes
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { TEMPLATES } from './content';
import { buildTemplate, renderGo, sample } from './render';

const DIR = join(__dirname, '..', '..', 'supabase', 'templates');
const check = process.argv.includes('--check');
let stale = 0;

for (const tpl of TEMPLATES) {
  const html = buildTemplate(tpl);
  // Render every branch once: catches a broken template before Supabase does.
  for (const lang of ['ru', 'en', null] as const) renderGo(html, sample(lang));
  const path = join(DIR, `${tpl.file}.html`);
  let current = '';
  try {
    current = readFileSync(path, 'utf8');
  } catch {}
  // Line endings may be CRLF after a Windows checkout (core.autocrlf): compare without them.
  if (current.replace(/\r\n/g, '\n') === html) {
    console.log(`  ok        ${tpl.file}.html`);
    continue;
  }
  stale++;
  if (check) console.log(`  outdated  ${tpl.file}.html`);
  else {
    writeFileSync(path, html);
    console.log(`  written   ${tpl.file}.html`);
  }
}

if (check && stale) {
  console.error('\nTemplates are out of date: run npm run emails:build');
  process.exit(1);
}
