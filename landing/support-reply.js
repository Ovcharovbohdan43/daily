/* Support reply page (support-reply.html): opened from a button in the ticket e-mail. Loads the
   ticket from the `support` function, fills the text box with a template, previews the e-mail and
   sends it to the user through Resend. The link's `k` proves it came from the ticket e-mail. */
(function () {
  'use strict';

  const FN = 'https://pcrlfulofryrayvywbzl.supabase.co/functions/v1/support';
  const CATEGORY = { question: 'Вопрос', bug: 'Ошибка', idea: 'Идея', billing: 'Оплата и Pro', account: 'Аккаунт' };
  const ERRORS = {
    bad_key: 'Ссылка неверная или устарела. Откройте её из письма с обращением.',
    not_found: 'Обращение не найдено.',
    bad_text: 'Напишите текст ответа.',
    send_failed: 'Resend не принял письмо. Попробуйте ещё раз через минуту.',
    server_misconfigured: 'Ошибка на сервере. Попробуйте позже.',
  };

  const params = new URLSearchParams(location.search);
  const id = params.get('id') || '';
  const k = params.get('k') || '';
  const $ = (sel) => document.querySelector(sel);

  let data = null;
  let lang = 'ru';
  let kind = params.get('kind') || '';
  let edited = false;
  let sending = false;

  async function call(action, extra) {
    let res;
    try {
      res = await fetch(FN, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.assign({ action: action, id: id, k: k }, extra || {})),
      });
    } catch (_) {
      throw new Error('Нет связи с сервером. Проверьте интернет.');
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(ERRORS[body.error] || 'Ошибка ' + res.status);
    return body;
  }

  function status(text, kindOf) {
    const el = $('[data-status]');
    el.textContent = text || '';
    el.className = 'reply__status' + (kindOf ? ' is-' + kindOf : '');
  }

  function drafts() {
    return (data && data.drafts[lang]) || [];
  }

  function renderDrafts() {
    const box = $('[data-drafts]');
    box.textContent = '';
    drafts().forEach((d) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'reply__chip' + (d.kind === kind ? ' is-active' : '');
      b.textContent = d.label;
      b.addEventListener('click', () => pick(d.kind, true));
      box.appendChild(b);
    });
    document.querySelectorAll('[data-lang-btn]').forEach((b) => b.classList.toggle('is-active', b.dataset.langBtn === lang));
  }

  function pick(next, ask) {
    const d = drafts().find((x) => x.kind === next) || drafts()[0];
    if (!d) return;
    if (ask && edited && !confirm('Заменить написанный текст шаблоном?')) return;
    kind = d.kind;
    $('[data-text]').value = d.text;
    edited = false;
    renderDrafts();
  }

  function renderTicket() {
    $('[data-ticket]').textContent = '#' + data.ticket;
    $('[data-category]').textContent = CATEGORY[data.category] || data.category;
    $('[data-from]').textContent = data.email;
    $('[data-date]').textContent = new Date(data.created_at).toLocaleString('ru-RU');
    $('[data-message]').textContent = data.message;
    const meta = $('[data-meta]');
    meta.textContent = '';
    Object.keys(data.meta || {}).forEach((key) => {
      const s = document.createElement('span');
      s.textContent = key + ': ' + data.meta[key];
      meta.appendChild(s);
    });
    const list = $('[data-history-list]');
    list.textContent = '';
    (data.replies || []).forEach((r) => {
      const head = document.createElement('div');
      head.className = 'reply__muted';
      // Both sides of the conversation: our replies (with their language) and the user's answers by e-mail.
      const who = r.from === 'user' ? 'Пользователь' : 'Поддержка' + (r.lang ? ', ' + r.lang.toUpperCase() : '');
      head.textContent = new Date(r.created_at).toLocaleString('ru-RU') + ' · ' + who;
      const p = document.createElement('p');
      p.textContent = r.text;
      list.append(head, p);
    });
    $('[data-history]').hidden = !(data.replies || []).length;
  }

  async function load() {
    if (!id || !k) {
      $('[data-status-top]').textContent = ERRORS.bad_key;
      return;
    }
    try {
      data = await call('ticket');
    } catch (e) {
      $('[data-status-top]').textContent = e.message;
      return;
    }
    lang = data.lang === 'en' ? 'en' : 'ru';
    $('[data-status-top]').hidden = true;
    $('[data-body]').hidden = false;
    renderTicket();
    pick(kind || data.category, false);
  }

  async function preview() {
    status('');
    try {
      const r = await call('preview', { text: $('[data-text]').value, lang: lang });
      $('[data-preview-subject]').textContent = 'Тема: ' + r.subject;
      $('[data-preview-frame]').srcdoc = r.html;
      $('[data-preview-box]').hidden = false;
      $('[data-preview-box]').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {
      status(e.message, 'error');
    }
  }

  async function send() {
    if (sending) return;
    const text = $('[data-text]').value.trim();
    if (/\[[^\]]+\]/.test(text) && !confirm('В тексте остались [квадратные скобки]. Всё равно отправить?')) return;
    if (!confirm('Отправить ответ на ' + data.email + '?')) return;
    sending = true;
    $('[data-send]').disabled = true;
    status('Отправляю…');
    try {
      await call('reply', { text: text, lang: lang });
      status('Отправлено на ' + data.email + '.', 'ok');
      data = await call('ticket');
      renderTicket();
      edited = false;
    } catch (e) {
      status(e.message, 'error');
    } finally {
      sending = false;
      $('[data-send]').disabled = false;
    }
  }

  $('[data-text]').addEventListener('input', () => { edited = true; });
  document.querySelectorAll('[data-lang-btn]').forEach((b) =>
    b.addEventListener('click', () => {
      if (b.dataset.langBtn === lang) return;
      if (edited && !confirm('Переключить язык? Текст заменится шаблоном.')) return;
      lang = b.dataset.langBtn;
      pick(kind, false);
    }),
  );
  $('[data-preview]').addEventListener('click', preview);
  $('[data-send]').addEventListener('click', send);
  load();
})();
