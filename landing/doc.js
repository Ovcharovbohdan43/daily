/* Small pages (privacy.html, unsubscribe.html): language like the main page, and the unsubscribe button. */
(function () {
  'use strict';

  function initialLang() {
    const fromUrl = new URLSearchParams(location.search).get('lang');
    if (fromUrl === 'en' || fromUrl === 'ru') return fromUrl;
    try {
      const saved = localStorage.getItem('daily-lang');
      if (saved === 'en' || saved === 'ru') return saved;
    } catch (_) {}
    const prefs = navigator.languages || [navigator.language || 'ru'];
    return prefs.some((l) => /^(ru|uk|be|kk)\b/i.test(l)) ? 'ru' : 'en';
  }

  const TITLES = {
    privacy: { ru: 'Политика конфиденциальности · Daily', en: 'Privacy policy · Daily' },
    unsubscribe: { ru: 'Отписка · Daily', en: 'Unsubscribe · Daily' },
    support: { ru: 'Поддержка · Daily', en: 'Support · Daily' },
  };
  const page = document.querySelector('[data-unsubscribe]') ? 'unsubscribe' : document.body.dataset.page === 'support' ? 'support' : 'privacy';
  const toggle = document.querySelector('[data-doc-lang]');
  let lang = 'ru';

  function applyLang(next) {
    lang = next;
    document.documentElement.lang = lang;
    document.title = TITLES[page][lang];
    document.querySelectorAll('[data-lang]').forEach((el) => { el.hidden = el.dataset.lang !== lang; });
    toggle.textContent = lang === 'en' ? 'RU' : 'EN';
    toggle.setAttribute('aria-label', lang === 'en' ? 'Переключить на русский' : 'Switch to English');
    try { localStorage.setItem('daily-lang', lang); } catch (_) {}
    showState(state);
  }
  toggle.addEventListener('click', () => applyLang(lang === 'en' ? 'ru' : 'en'));

  // ---------------------------------------------------------------- unsubscribe
  const main = document.querySelector('[data-unsubscribe]');
  const button = document.querySelector('[data-unsubscribe-button]');
  const token = new URLSearchParams(location.search).get('t') || '';
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  let state = 'ask';

  function showState(next) {
    state = next;
    if (!main) return;
    main.querySelectorAll('[data-state]').forEach((el) => { el.hidden = el.dataset.state !== state; });
    button.hidden = state === 'done' || state === 'bad';
  }

  if (main) {
    if (!UUID.test(token)) state = 'bad';
    button.addEventListener('click', async () => {
      const url = (window.DAILY_CONFIG && window.DAILY_CONFIG.waitlistUrl) || '';
      button.disabled = true;
      try {
        if (url) {
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'unsubscribe', token }),
          });
          if (res.status === 400) return showState('bad');
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
        } else {
          console.info('[unsubscribe] demo mode, would send', token);
        }
        showState('done');
      } catch (_) {
        showState('failed');
      } finally {
        button.disabled = false;
      }
    });
  }

  applyLang(initialLang());
})();
