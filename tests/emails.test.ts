/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { TEMPLATES } from '../scripts/emails/content';
import { buildTemplate, renderGo, sample } from '../scripts/emails/render';

const config = readFileSync(join(__dirname, '..', 'supabase', 'config.toml'), 'utf8');

for (const tpl of TEMPLATES) {
  test(`${tpl.file}: the committed template is up to date (npm run emails:build)`, () => {
    const file = readFileSync(join(__dirname, '..', 'supabase', 'templates', `${tpl.file}.html`), 'utf8');
    assert.equal(file.replace(/\r\n/g, '\n'), buildTemplate(tpl)); // CRLF after a Windows checkout is fine
  });

  test(`${tpl.file}: Russian for locale ru, English otherwise, code where expected`, () => {
    const html = buildTemplate(tpl);
    const ru = renderGo(html, sample('ru'));
    const en = renderGo(html, sample('en'));
    const none = renderGo(html, sample(null));
    assert.ok(ru.includes(tpl.text.ru.title) && !ru.includes(tpl.text.en.title));
    assert.ok(en.includes(tpl.text.en.title) && !en.includes(tpl.text.ru.title));
    assert.equal(none, en);
    assert.ok(ru.includes('lang="ru"'));
    assert.equal(ru.includes('482913'), tpl.code);
    assert.ok(ru.includes('you@example.com'));
    assert.ok(!/\{\{/.test(ru + en + none), 'no placeholder left unrendered');
  });

  test(`${tpl.file}: declared in supabase/config.toml with the same subject`, () => {
    assert.ok(config.includes(`content_path = "./supabase/templates/${tpl.file}.html"`));
    assert.ok(config.includes(`subject = "${tpl.subject}"`));
  });
}

test('a bare eq on a missing locale is caught (Supabase would fail to render)', () => {
  assert.throws(() => renderGo('{{ if eq .Data.locale "ru" }}x{{ end }}', sample(null)));
});
