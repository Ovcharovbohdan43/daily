/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { replyEmail, subjectFor } from '../supabase/functions/support/email';
import { replyDraft, replyDrafts, replyKinds, replyPageLink, ticketHtml, ticketLang } from '../supabase/functions/support/templates';

test('reply language: app locale first, else the script of the message', () => {
  assert.equal(ticketLang({ locale: 'en' }, 'Привет, не работает'), 'en');
  assert.equal(ticketLang({}, 'Привет, не работает виджет'), 'ru');
  assert.equal(ticketLang({}, 'The widget is empty'), 'en');
});

test('drafts: greeting, the template, signature; the ticket category comes first', () => {
  const ru = replyDraft('billing', 'ru');
  assert.match(ru, /^Здравствуйте!\n\n/);
  assert.match(ru, /Восстановить покупки/);
  assert.match(ru, /Команда Daily$/);
  assert.match(replyDraft('bug', 'en'), /^Hi,\n\nThanks for reporting this/);
  const all = replyDrafts('idea', 'en');
  assert.equal(all[0].kind, 'idea');
  assert.equal(new Set(all.map((d) => d.kind)).size, 7);
});

test('ticket e-mail buttons open the reply page with id, key and template', () => {
  assert.deepEqual(replyKinds('idea'), ['idea', 'more_info', 'resolved']);
  const link = replyPageLink('https://dailyplannerai.site/', 'abc-1', 'k&1', 'bug');
  assert.equal(link, 'https://dailyplannerai.site/support-reply.html?id=abc-1&k=k%261&kind=bug');
  const html = ticketHtml({
    ticket: 'T1', category: 'bug', categoryLabel: 'Bug', message: '<script>x</script>', email: 'u@example.com', userId: null, meta: { app: '1.0' },
    link: (k) => `https://site/r?kind=${k}`,
  });
  assert.ok(!html.includes('<script>x'));
  assert.match(html, /&lt;script&gt;x/);
  assert.ok(html.indexOf('kind=bug') < html.indexOf('kind=more_info'));
});

test('reply e-mail: Daily style with the mascot, the text, the quoted request, escaped', () => {
  const { html, text } = replyEmail({ lang: 'ru', ticket: 'AB12', text: 'Здравствуйте!\n\nИсправили <b>виджет</b>.\nОбновите приложение.', original: 'Виджет пустой', email: 'u@example.com' });
  assert.match(html, /mascot\.png/);
  assert.match(html, /border-top:6px solid #F7487A/);
  assert.match(html, /Ответ поддержки Daily/);
  assert.match(html, /Исправили &lt;b&gt;виджет&lt;\/b&gt;\.<br>Обновите/);
  assert.match(html, /Ваше обращение #AB12/);
  assert.match(html, /Виджет пустой/);
  assert.match(html, /lang="ru"/);
  assert.match(text, /^Здравствуйте!/);
  assert.match(text, /> Виджет пустой/);
  assert.equal(subjectFor('en', 'AB12'), 'Daily support · request #AB12');
});
