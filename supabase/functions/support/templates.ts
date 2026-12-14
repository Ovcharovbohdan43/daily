/**
 * Reply templates for support tickets. The ticket e-mail that reaches the support inbox has «Reply»
 * buttons; each opens the reply page on the site (landing/support-reply.html) with the template for
 * that kind already in the text box, in the user's language. The agent fills in the part in
 * [brackets] and sends; the `support` function e-mails it through Resend in the Daily style
 * (email.ts). Pure, so tests can import it.
 */

export type Category = 'question' | 'bug' | 'idea' | 'billing' | 'account';
export type Lang = 'ru' | 'en';
export type ReplyKind = Category | 'resolved' | 'more_info';

interface Template {
  label: { ru: string; en: string };
  body: { ru: string; en: string };
}

const TEMPLATES: Record<ReplyKind, Template> = {
  question: {
    label: { ru: 'Ответ на вопрос', en: 'Answer a question' },
    body: {
      ru: 'Спасибо, что написали!\n\n[Ответ]\n\nЕсли остались вопросы, просто ответьте на это письмо.',
      en: 'Thanks for writing to us!\n\n[Answer]\n\nIf anything is still unclear, just reply to this e-mail.',
    },
  },
  bug: {
    label: { ru: 'Ошибка: принято', en: 'Bug: received' },
    body: {
      ru: 'Спасибо, что сообщили об ошибке, это правда помогает.\n\n[Что выяснили / когда будет исправление]\n\nЕсли ошибка повторится, напишите, пожалуйста, что вы делали прямо перед ней.',
      en: 'Thanks for reporting this, it really helps.\n\n[What we found / when the fix ships]\n\nIf it happens again, please tell us what you did right before it.',
    },
  },
  idea: {
    label: { ru: 'Идея: спасибо', en: 'Idea: thanks' },
    body: {
      ru: 'Спасибо за идею! Мы читаем каждое предложение и записали ваше в список.\n\n[Комментарий]\n\nНапишем, когда появится что-то похожее.',
      en: 'Thanks for the idea! We read every suggestion and have added yours to our list.\n\n[Comment]\n\nWe will let you know when something like it ships.',
    },
  },
  billing: {
    label: { ru: 'Оплата и Pro', en: 'Billing and Pro' },
    body: {
      ru: 'Спасибо, что написали.\n\n[Ответ]\n\nЕсли Pro не включился после покупки: Настройки → Аккаунт → «Восстановить покупки», войдя в тот же аккаунт Daily.\nПодписки и возвраты оформляет Apple: отменить подписку можно в Настройках iPhone → Apple ID → Подписки, вернуть деньги на reportaproblem.apple.com.',
      en: 'Thanks for writing to us.\n\n[Answer]\n\nIf Pro did not turn on after buying: Settings → Account → "Restore purchases", signed in to the same Daily account.\nApple handles subscriptions and refunds: cancel in iPhone Settings → Apple ID → Subscriptions, request a refund at reportaproblem.apple.com.',
    },
  },
  account: {
    label: { ru: 'Аккаунт и вход', en: 'Account and sign-in' },
    body: {
      ru: 'Спасибо, что написали.\n\n[Ответ]\n\nЗадачи хранятся на телефоне, поэтому проблемы со входом их не затрагивают.',
      en: 'Thanks for writing to us.\n\n[Answer]\n\nYour tasks are stored on the phone, so sign-in problems do not touch them.',
    },
  },
  more_info: {
    label: { ru: 'Уточнить детали', en: 'Ask for details' },
    body: {
      ru: 'Спасибо, что написали! Чтобы разобраться, уточните, пожалуйста:\n\n• [Вопрос 1]\n• [Вопрос 2]\n\nСкриншот или запись экрана тоже очень помогут.',
      en: 'Thanks for writing to us! To look into it, could you tell us:\n\n• [Question 1]\n• [Question 2]\n\nA screenshot or a screen recording helps a lot too.',
    },
  },
  resolved: {
    label: { ru: 'Решено', en: 'Resolved' },
    body: {
      ru: 'Хорошие новости: [что исправили или сделали].\n\nОбновите Daily в App Store, если обновление ещё не пришло само. Спасибо за терпение!',
      en: 'Good news: [what we fixed or did].\n\nUpdate Daily in the App Store if the update has not arrived on its own. Thanks for your patience!',
    },
  },
};

const GREETING = { ru: 'Здравствуйте!', en: 'Hi,' };
const SIGNATURE = { ru: 'Команда Daily', en: 'The Daily team' };

/** The user's language: the app's locale when sent, otherwise guessed from the message's script. */
export function ticketLang(meta: Record<string, string>, message: string): Lang {
  if (meta.locale === 'ru' || meta.locale === 'en') return meta.locale;
  const cyr = (message.match(/[Ѐ-ӿ]/g) ?? []).length;
  const lat = (message.match(/[A-Za-z]/g) ?? []).length;
  return cyr > lat ? 'ru' : 'en';
}

/** The text the reply page starts with: greeting, the template, signature. */
export function replyDraft(kind: ReplyKind, lang: Lang): string {
  return `${GREETING[lang]}\n\n${TEMPLATES[kind].body[lang]}\n\n${SIGNATURE[lang]}`;
}

/** Every template, for the reply page: the ticket's own kind first. */
export function replyDrafts(category: Category, lang: Lang): { kind: ReplyKind; label: string; text: string }[] {
  const order: ReplyKind[] = [category, 'more_info', 'resolved', ...(['question', 'bug', 'idea', 'billing', 'account'] as Category[]).filter((c) => c !== category)];
  return order.map((kind) => ({ kind, label: TEMPLATES[kind].label[lang], text: replyDraft(kind, lang) }));
}

/** Which templates the ticket e-mail offers as buttons: the one for its category first, then the general ones. */
export function replyKinds(category: Category): ReplyKind[] {
  return [category, 'more_info', 'resolved'];
}

export function replyLabel(kind: ReplyKind, lang: Lang): string {
  return TEMPLATES[kind].label[lang];
}

/** The reply page for one ticket. `key` proves the link came from the ticket e-mail (see index.ts). */
export function replyPageLink(site: string, id: string, key: string, kind: ReplyKind): string {
  return `${site.replace(/\/$/, '')}/support-reply.html?id=${encodeURIComponent(id)}&k=${encodeURIComponent(key)}&kind=${kind}`;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The ticket e-mail (to the support inbox) as HTML: the message, the reply buttons, the details. */
export function ticketHtml(input: {
  ticket: string;
  category: Category;
  categoryLabel: string;
  message: string;
  email: string;
  userId: string | null;
  meta: Record<string, string>;
  /** Builds the reply page link for a template kind. */
  link: (kind: ReplyKind) => string;
}): string {
  const lang = ticketLang(input.meta, input.message);
  const buttons = replyKinds(input.category)
    .map(
      (k, i) =>
        `<a href="${esc(input.link(k))}" target="_blank" style="display:inline-block;margin:0 8px 8px 0;padding:10px 16px;border-radius:12px;text-decoration:none;font-weight:600;font-size:14px;${
          i === 0 ? 'background:#F7487A;color:#ffffff' : 'background:#FDE7EE;color:#D84868'
        }">${esc(replyLabel(k, lang))}</a>`,
    )
    .join('');
  const rows = [
    ['Ticket', `#${input.ticket}`],
    ['Category', input.categoryLabel],
    ['From', input.email],
    ['Account', input.userId ?? 'not signed in'],
    ['Reply language', lang === 'ru' ? 'Russian' : 'English'],
    ...Object.entries(input.meta),
  ]
    .map(([k, v]) => `<tr><td style="padding:2px 12px 2px 0;color:#8A8A92">${esc(k)}</td><td style="padding:2px 0">${esc(v)}</td></tr>`)
    .join('');
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#FBF7E6;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#1C1C1E">
<div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:20px;border-top:6px solid #F7487A;padding:24px">
<p style="margin:0 0 4px;color:#8A8A92;font-size:13px">Daily support · #${esc(input.ticket)} · ${esc(input.categoryLabel)}</p>
<div style="white-space:pre-wrap;font-size:16px;line-height:1.5;margin:12px 0 20px">${esc(input.message)}</div>
<p style="margin:0 0 8px;font-size:13px;color:#8A8A92">Reply in the Daily style (opens the reply page with the template; sent through Resend):</p>
<div>${buttons}</div>
<p style="margin:12px 0 20px;font-size:13px;color:#8A8A92">Pressing Reply in your mail also reaches the user, as a plain e-mail.</p>
<table style="font-size:13px;border-collapse:collapse">${rows}</table>
</div></body></html>`;
}
