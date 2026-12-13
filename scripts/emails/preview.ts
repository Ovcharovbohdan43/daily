/**
 * Renders every e-mail in every language with sample data into dist/emails (not committed)
 * and prints the path of an index page to open in a browser.
 *   npm run emails:preview
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { TEMPLATES } from './content';
import { buildTemplate, renderGo, sample } from './render';

const OUT = resolve(__dirname, '..', '..', 'dist', 'emails');
mkdirSync(OUT, { recursive: true });

const variants = [
  { key: 'ru', lang: 'ru' as const, label: 'locale = ru' },
  { key: 'en', lang: 'en' as const, label: 'locale = en' },
  { key: 'none', lang: null, label: 'no locale (Apple sign-in)' },
];

const cards: string[] = [];
for (const tpl of TEMPLATES) {
  const html = buildTemplate(tpl);
  for (const v of variants) {
    const name = `${tpl.file}.${v.key}.html`;
    writeFileSync(join(OUT, name), renderGo(html, sample(v.lang)));
    cards.push(
      `<figure><figcaption><b>${tpl.file}</b> · ${v.label}<br><small>${renderGo(tpl.subject, sample(v.lang))}</small></figcaption><iframe src="${name}" loading="lazy"></iframe></figure>`,
    );
  }
}

writeFileSync(
  join(OUT, 'index.html'),
  `<!DOCTYPE html><meta charset="utf-8"><title>Daily e-mails</title>
<style>body{font:14px system-ui;margin:24px;background:#eee}main{display:flex;flex-wrap:wrap;gap:16px}figure{margin:0;background:#fff;border-radius:12px;padding:12px}iframe{width:400px;height:760px;border:0;border-radius:8px}figcaption{margin-bottom:8px}small{color:#666}</style>
<h1>Daily auth e-mails</h1><main>${cards.join('\n')}</main>`,
);
console.log(`Preview: ${join(OUT, 'index.html')}`);
