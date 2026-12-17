/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  bareAddress,
  forwardEmail,
  htmlToText,
  stripQuoted,
  ticketFromSubject,
  ticketIdRange,
  verifyWebhook,
} from '../supabase/functions/support/inbound';

// The test vector from Svix's manual verification guide (the scheme Resend signs webhooks with).
const SECRET = 'whsec_plJ3nmyCDGBKInavdOK15jsl';
const PAYLOAD = '{"event_type":"ping","data":{"success":true}}';
const ID = 'msg_loFOjxBNrRLzqYUf';
const TS = '1731705121';
const SIG = 'v1,rAvfW3dJ/X/qxhsaXPOyyCGmRKsaKWcsNccKXlIktD0=';
const AT = Number(TS) + 10;

test('webhook signature: the Svix test vector passes', async () => {
  assert.equal(await verifyWebhook(PAYLOAD, { id: ID, timestamp: TS, signature: SIG }, SECRET, AT), true);
  // Several signatures in the header: any v1 match is enough.
  assert.equal(await verifyWebhook(PAYLOAD, { id: ID, timestamp: TS, signature: `v1,AAAA ${SIG}` }, SECRET, AT), true);
});

test('webhook signature: tampering, old timestamps and missing parts fail', async () => {
  const ok = { id: ID, timestamp: TS, signature: SIG };
  assert.equal(await verifyWebhook(PAYLOAD + ' ', ok, SECRET, AT), false);
  assert.equal(await verifyWebhook(PAYLOAD, { ...ok, id: 'msg_other' }, SECRET, AT), false);
  assert.equal(await verifyWebhook(PAYLOAD, ok, 'whsec_' + btoa('another secret'), AT), false);
  assert.equal(await verifyWebhook(PAYLOAD, ok, SECRET, Number(TS) + 10 * 60), false);
  assert.equal(await verifyWebhook(PAYLOAD, { ...ok, signature: 'v2,' + SIG.slice(3) }, SECRET, AT), false);
  assert.equal(await verifyWebhook(PAYLOAD, { ...ok, signature: null }, SECRET, AT), false);
  assert.equal(await verifyWebhook(PAYLOAD, ok, '', AT), false);
});

test('ticket number from the subject of a reply', () => {
  assert.equal(ticketFromSubject('Re: Ответ поддержки Daily · обращение #AB12CD34'), 'AB12CD34');
  assert.equal(ticketFromSubject('RE: Daily support · request #ab12cd34'), 'AB12CD34');
  assert.equal(ticketFromSubject('[Daily #0F1E2D3C] Bug: crash'), '0F1E2D3C');
  assert.equal(ticketFromSubject('Hello there'), null);
  assert.equal(ticketFromSubject('Order #AB12CD34EF'), null); // longer: not a ticket number
  assert.deepEqual(ticketIdRange('AB12CD34'), ['ab12cd34-0000-0000-0000-000000000000', 'ab12cd34-ffff-ffff-ffff-ffffffffffff']);
});

test('addresses', () => {
  assert.equal(bareAddress('Ivan Petrov <Ivan@Example.com>'), 'ivan@example.com');
  assert.equal(bareAddress(' ivan@example.com '), 'ivan@example.com');
});

test('quoted history is cut off a reply', () => {
  assert.equal(stripQuoted('Спасибо, заработало!\n\nOn Thu, Dec 17, 2026 at 12:00 PM Daily Support <support@dailyplannerai.site> wrote:\n> Hello'), 'Спасибо, заработало!');
  assert.equal(stripQuoted('Всё ок\n\nчт, 17 дек. 2026 г. в 12:00, Daily Support <support@dailyplannerai.site>:\n> Здравствуйте'), 'Всё ок');
  assert.equal(stripQuoted('Ещё вопрос\r\n\r\n17.12.2026, 12:00, "Daily" <support@dailyplannerai.site> написал(а):\r\nтекст'), 'Ещё вопрос');
  assert.equal(stripQuoted('Text\n> quoted\n> more'), 'Text');
  assert.equal(stripQuoted('Only a line, no quote'), 'Only a line, no quote');
  // Nothing new above the quote: keep everything rather than nothing.
  assert.equal(stripQuoted('> all quoted'), '> all quoted');
});

test('html to text', () => {
  assert.equal(htmlToText('<style>p{}</style><p>Hi&nbsp;there</p><p>A &amp; B<br>next</p>'), 'Hi there\nA & B\nnext');
});

test('forwarded copy: reply goes to the sender, ticket and attachments are named', () => {
  const mail = {
    from: 'Ivan <ivan@example.com>',
    to: ['hello@dailyplannerai.site'],
    subject: 'Re: обращение #AB12CD34',
    html: null,
    text: 'Спасибо <3',
    replyTo: [],
    attachments: [{ filename: 'screen.png', size: 1000 }],
  };
  const copy = forwardEmail({ mail, ticket: 'AB12CD34', isUserReply: true, replyPage: 'https://example.com/r?id=1&k=2' });
  assert.equal(copy.replyTo, 'Ivan <ivan@example.com>');
  assert.match(copy.subject, /^\[Daily #AB12CD34\] User replied: /);
  assert.match(copy.html, /Спасибо &lt;3/); // the text is escaped
  assert.match(copy.html, /screen\.png/);
  assert.match(copy.html, /href="https:\/\/example\.com\/r\?id=1&amp;k=2"/);
  assert.match(copy.text, /Ticket: #AB12CD34 \(reply from the user\)/);

  const other = forwardEmail({ mail: { ...mail, subject: 'Partnership', replyTo: ['boss@example.com'], attachments: [] }, ticket: null, isUserReply: false, replyPage: null });
  assert.equal(other.subject, 'Fwd: Partnership');
  assert.equal(other.replyTo, 'boss@example.com');
  assert.doesNotMatch(other.html, /Attachments|Ticket/);
});
