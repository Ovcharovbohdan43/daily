/* Daily landing: language, the typing demo, scroll effects and the waitlist form. No dependencies. */
(function () {
  'use strict';

  // ---------------------------------------------------------------- i18n
  // Russian is written in the HTML; English lives here and is the default (applied on load, the page
  // stays hidden until then: see lang-wait in index.html).
  const EN = {
    skip: 'Skip to content',
    navLabel: 'Sections',
    navFeatures: 'Features',
    navAssistant: 'Assistant',
    navPlans: 'Plans',
    navFaq: 'FAQ',
    navBlog: 'Blog',
    blogHref: '/blog/',
    navCta: 'Download',
    heroEyebrow: 'Now on the App Store',
    storeCta: 'Download on the App Store',
    storeNote: 'Free for iPhone. Pro is available in the app.',
    androidAsk: 'On Android? We will tell you when it is out',
    heroTitle: 'The planner that gets you <em>in half a sentence</em>',
    heroAlt: 'Daily, the puppy mascot, holding a letter',
    heroLead: 'Say “call John tomorrow at 3pm” and Daily works out the date, time and repeat by itself. Then it reminds you, even a year from now.',
    emailLabel: 'Your e‑mail',
    emailPlaceholder: 'you@example.com',
    joinCta: 'Notify me',
    platformLabel: 'Phone',
    joinNote: 'One e‑mail when the Android version is out, one-click unsubscribe. By signing up you agree to the <a href="privacy.html">privacy policy</a>.',
    demoEyebrow: 'How it works',
    demoTitle: 'Write it the way you say it',
    demoBody: 'No forms, no dropdowns. Type or dictate a task in one phrase, and Daily finds the time, date, list and repeat in it.',
    step1T: 'Say it or type it',
    step1B: '“Team sync every Monday at 9 #work”',
    step2T: 'Daily reads the phrase',
    step2B: 'Repeat, time and list are already set',
    step3T: 'And reminds you on time',
    step3B: 'Or ahead: an hour, a day, a week before',
    phoneTitle: 'New task',
    chipWhen: 'Tomorrow, 3:00 PM',
    chipList: 'Work',
    chipPre: '15 minutes before',
    phoneTask: 'Call John',
    phoneHint: 'Tap the field and type your own task',
    phoneInputLabel: 'Type a task',
    featEyebrow: 'Features',
    featTitle: 'Everything so nothing slips',
    f1T: 'Reminders never get lost',
    f1B: 'Even a year ahead. Important ones keep coming back until you tick them off.',
    f2T: 'Swipe instead of menus',
    f2B: 'Right to complete, left to snooze. Any action can be undone.',
    f3T: 'See what is ahead',
    f3B: 'Flip the calendar months ahead. Repeating tasks sit on their dates.',
    f4T: 'No double booking',
    f4B: 'If something is already set for that time, Daily asks before adding another. Even when moving overdue tasks.',
    listsT: 'Lists you will enjoy opening',
    listsB: 'Work, personal, shopping. Each list shows what is next and how much is done.',
    listInbox: 'Inbox',
    listWork: 'Work',
    listPersonal: 'Personal',
    listShopping: 'Shopping',
    asEyebrow: 'Daily, the assistant',
    asTitle: 'Ask the way you would ask a friend',
    asBody: 'Daily knows your tasks: tells you what is on today, moves a meeting, plans your day. Every change shows up as a card with an Undo button.',
    chatLabel: 'Sample conversation',
    chat1: 'What do I have today?',
    chat2: 'Three things: team call at 11:00, call John at 3:00 PM, buy dog food in the evening.',
    chat3: 'Move the call with John to tomorrow at 6 PM',
    chat4: 'Call John · tomorrow, 6:00 PM',
    chatUndo: 'Undo',
    memT: 'Remembers what matters',
    memB: 'Say “Remember: mom’s door code is 1234” and just ask a month later. If a fact has a date, Daily offers a reminder.',
    ritTitle: 'Mornings start with a plan, evenings with a wrap-up',
    ritMT: 'Plan for the day',
    ritMB: 'In the morning Daily shows what is ahead and helps you sort out yesterday’s leftovers.',
    ritET: 'A calm evening',
    ritEB: 'In the evening move what is left to tomorrow in one tap, and on Sunday see how your week went.',
    plEyebrow: 'Plans',
    plTitle: 'Free for every day',
    plLead: 'Daily is free. Pro is available in the app, with the price shown before you buy.',
    plFreePrice: 'Free',
    plFree1: 'Unlimited tasks, lists and repeats',
    plFree2: 'Reminders ahead of time and until done',
    plFree3: 'Morning plan and evening wrap-up',
    plFree4: 'Assistant and dictation with a daily limit',
    plProPrice: 'Subscription',
    plPro1: 'Daily plans your day, moves and finds tasks when you ask',
    plPro2: 'Memory: Daily remembers what you asked it to',
    plPro3: 'Dictation without a daily limit',
    plPro4: '1000 AI credits every month',
    prT: 'Your tasks stay yours',
    prB: 'Tasks are stored on your phone. Only what the assistant needs to answer goes to the server, and only when you talk to it. Sync between your devices is there if you want it, and off until you turn it on.',
    faqTitle: 'Questions',
    q1: 'Where can I get Daily?',
    a1: 'It is out on iPhone: <a href="https://apps.apple.com/app/id6847785648" rel="noopener">download on the App Store</a>. Some EU countries will get it a little later.',
    q2: 'What about Android?',
    a2: 'We are working on it. Leave your e‑mail under «On Android?» and we will write when it is out.',
    q3: 'How much does it cost?',
    a3: 'The essentials are free. Pro unlocks the assistant and dictation without a daily limit; the app shows the price before you buy.',
    q4: 'Which languages?',
    a4: 'English and Russian: the interface, phrase parsing and the assistant.',
    q5: 'What will you do with my e‑mail?',
    a5: 'Tell you when the Android version is out. Nothing else: we do not share or sell it. Unsubscribe any time.',
    finalTitle: 'Daily is waiting for you',
    finalBody: 'Download Daily and write your first task in your own words.',
    footerLabel: 'Documents',
    footerPrivacy: 'Privacy',
    footerSupport: 'Support',
    footerBlog: 'Blog',
    // form states (not in the HTML)
    sending: 'Sending…',
    done: 'Done! We will write when Daily is out on Android.',
    already: 'You are already on the list. We will write when Android is ready.',
    badEmail: 'That e‑mail looks off. Check it?',
    tooMany: 'Too many tries. Please try again in a few minutes.',
    failed: 'Could not send. Check your connection and try again.',
    share: 'Tell a friend',
    shareText: 'Daily: a planner that understands “call John tomorrow at 3pm”. On the App Store:',
    copied: 'Link copied',
    count: (n) => `Already ${n} people on the waitlist`,
    // Each phrase with what Daily finds in it: the chips under the input and the task card it makes.
    demo: [
      { text: 'call John tomorrow at 3pm #work', task: 'Call John', when: 'Tomorrow, 3:00 PM', list: 'Work', pre: '15 minutes before' },
      { text: 'buy dog food every Friday', task: 'Buy dog food', when: 'Every Friday', repeat: true },
      { text: 'dentist on March 15 at 10', task: 'Dentist', when: 'March 15, 10:00 AM', pre: '15 minutes before' },
    ],
    title: 'Daily: the planner with an assistant',
    langButton: 'RU',
    langButtonLabel: 'Переключить на русский',
  };
  const RU_EXTRA = {
    sending: 'Отправляем…',
    done: 'Готово! Напишем, когда Daily выйдет на Android.',
    already: 'Вы уже в списке. Напишем, когда версия для Android будет готова.',
    badEmail: 'Кажется, в почте опечатка. Проверите?',
    tooMany: 'Слишком много попыток. Попробуйте через несколько минут.',
    failed: 'Не получилось отправить. Проверьте интернет и попробуйте ещё раз.',
    share: 'Рассказать другу',
    shareText: 'Daily: ежедневник, который понимает «позвонить Ивану завтра в 15». В App Store:',
    copied: 'Ссылка скопирована',
    count: (n) => `Уже ${n} в листе ожидания`,
    demo: [
      { text: 'позвонить Ивану завтра в 15 #работа', task: 'Позвонить Ивану', when: 'Завтра, 15:00', list: 'Работа', pre: 'За 15 минут' },
      { text: 'купить корм каждую пятницу', task: 'Купить корм', when: 'Каждую пятницу', repeat: true },
      { text: 'стоматолог 15 марта в 10', task: 'Стоматолог', when: '15 марта, 10:00', pre: 'За 15 минут' },
    ],
    title: 'Daily: ежедневник с ассистентом',
    langButton: 'EN',
    langButtonLabel: 'Switch to English',
  };

  // Snapshot the Russian texts from the page once, so switching back needs no second copy.
  const RU = Object.assign({}, RU_EXTRA);
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    RU[el.dataset.i18n] = el.innerHTML;
  });
  document.querySelectorAll('[data-i18n-attr]').forEach((el) => {
    el.dataset.i18nAttr.split(';').forEach((pair) => {
      const [attr, key] = pair.split(':');
      RU[key] = el.getAttribute(attr);
    });
  });

  let lang = 'ru';
  const t = (key) => (lang === 'en' ? EN : RU)[key];

  function applyLang(next) {
    lang = next;
    const dict = lang === 'en' ? EN : RU;
    document.documentElement.lang = lang;
    document.title = dict.title;
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const v = dict[el.dataset.i18n];
      if (v != null) el.innerHTML = v;
    });
    document.querySelectorAll('[data-i18n-attr]').forEach((el) => {
      el.dataset.i18nAttr.split(';').forEach((pair) => {
        const [attr, key] = pair.split(':');
        if (dict[key] != null) el.setAttribute(attr, dict[key]);
      });
    });
    const btn = document.querySelector('[data-lang-toggle]');
    btn.textContent = dict.langButton;
    btn.setAttribute('aria-label', dict.langButtonLabel);
    restartDemo();
    showCount();
  }

  function initialLang() {
    const fromUrl = new URLSearchParams(location.search).get('lang');
    if (fromUrl === 'en' || fromUrl === 'ru') return fromUrl;
    // Only a language the visitor picked with the button; English for everyone else.
    try {
      const saved = localStorage.getItem('daily-lang-choice');
      if (saved === 'en' || saved === 'ru') return saved;
    } catch (_) {}
    return 'en';
  }

  document.querySelector('[data-lang-toggle]').addEventListener('click', () => {
    applyLang(lang === 'en' ? 'ru' : 'en');
    try { localStorage.setItem('daily-lang-choice', lang); } catch (_) {}
  });

  // ---------------------------------------------------------------- typing demo
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const typed = document.querySelector('[data-typed]');
  const chips = Array.from(document.querySelectorAll('.phone [data-chip]'));
  const [chipWhen, chipList, chipPre, card] = chips;
  const bellIcon = chipWhen.querySelector('svg').innerHTML;
  const repeatIcon = '<path d="M17 2l4 4-4 4V7H7a3 3 0 0 0-3 3v2H2v-2a5 5 0 0 1 5-5h10zM7 22l-4-4 4-4v3h10a3 3 0 0 0 3-3v-2h2v2a5 5 0 0 1-5 5H7z"/>';
  let demoTimer = 0;
  let demoRun = 0;

  // Fill the chips and the card with what Daily found in one phrase; a chip with nothing to show is hidden.
  function showParse(d) {
    chipWhen.querySelector('svg').innerHTML = d.repeat ? repeatIcon : bellIcon;
    chipWhen.querySelector('span').textContent = d.when;
    chipList.hidden = !d.list;
    if (d.list) chipList.querySelector('span').textContent = d.list;
    chipPre.hidden = !d.pre;
    if (d.pre) chipPre.querySelector('span').textContent = d.pre;
    chipWhen.hidden = !d.when;
    card.hidden = !(d.task || d.when);
    card.querySelector('b').textContent = d.task;
    const small = card.querySelector('small');
    small.textContent = d.when;
    small.hidden = !d.when;
  }

  // ---- the visitor's own phrase: tap the field, type, and the chips follow every keystroke
  const inputBox = document.querySelector('[data-phone-input]');
  const hint = document.querySelector('[data-phone-hint]');
  const MAX_TYPED = 120;
  let userMode = false;

  function showOwn() {
    const text = typed.textContent;
    const r = window.DailyParse ? window.DailyParse.parse(text, lang) : { title: text, when: '' };
    showParse({ task: r.title, when: r.when, repeat: r.repeat, list: r.list, pre: r.pre });
    chips.forEach((c) => c.classList.toggle('is-on', !c.hidden && text.trim() !== ''));
  }

  if (typed) {
    typed.contentEditable = 'true';
    typed.setAttribute('role', 'textbox');
    typed.spellcheck = false;
    typed.setAttribute('autocapitalize', 'off');
    hint.hidden = false;
    const enterOwn = () => {
      if (userMode) return;
      userMode = true;
      clearTimeout(demoTimer);
      demoRun++; // stops the typing loop
      inputBox.classList.add('is-own');
      hint.hidden = true;
      typed.textContent = '';
      showOwn();
    };
    inputBox.addEventListener('pointerdown', enterOwn);
    inputBox.addEventListener('click', () => typed.focus());
    typed.addEventListener('focus', enterOwn);
    typed.addEventListener('blur', () => {
      if (typed.textContent.trim()) return;
      // Left empty: back to the show after a short pause.
      userMode = false;
      inputBox.classList.remove('is-own');
      hint.hidden = false;
      demoTimer = setTimeout(restartDemo, 1500);
    });
    typed.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); typed.blur(); }
    });
    typed.addEventListener('beforeinput', (e) => {
      if (!userMode) {
        // Typing reached the field without a focus event (some browsers, autofocus tools): start fresh with it.
        e.preventDefault();
        enterOwn();
        if (e.data) {
          typed.textContent = e.data.slice(0, MAX_TYPED);
          const sel = window.getSelection();
          sel.selectAllChildren(typed);
          sel.collapseToEnd();
          showOwn();
        }
        return;
      }
      if (e.inputType.startsWith('insert') && typed.textContent.length >= MAX_TYPED) e.preventDefault();
      if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') e.preventDefault();
    });
    typed.addEventListener('paste', (e) => {
      e.preventDefault();
      const text = (e.clipboardData.getData('text/plain') || '').replace(/\s+/g, ' ').slice(0, MAX_TYPED - typed.textContent.length);
      document.execCommand('insertText', false, text);
    });
    typed.addEventListener('input', () => {
      // Keep it one line of plain text, whatever the browser inserted.
      if (typed.children.length) typed.textContent = typed.textContent;
      showOwn();
    });
  }

  function restartDemo() {
    clearTimeout(demoTimer);
    const run = ++demoRun;
    if (userMode) { showOwn(); return; } // a language switch while typing: same phrase, new labels
    const phrases = t('demo');
    if (reduced) {
      typed.textContent = phrases[0].text;
      showParse(phrases[0]);
      chips.forEach((c) => c.classList.add('is-on'));
      return;
    }
    const wait = (ms) => new Promise((r) => { demoTimer = setTimeout(r, ms); });
    (async () => {
      for (let p = 0; run === demoRun; p = (p + 1) % phrases.length) {
        chips.forEach((c) => c.classList.remove('is-on'));
        await wait(350); // let the previous chips fade out before their text changes
        if (run !== demoRun) return;
        showParse(phrases[p]);
        typed.textContent = '';
        for (const ch of phrases[p].text) {
          if (run !== demoRun) return;
          typed.textContent += ch;
          await wait(45 + Math.random() * 55);
        }
        for (const c of chips) {
          if (c.hidden) continue;
          await wait(320);
          if (run !== demoRun) return;
          c.classList.add('is-on');
        }
        await wait(2600);
        for (let i = typed.textContent.length; i > 0; i--) {
          if (run !== demoRun) return;
          typed.textContent = typed.textContent.slice(0, -1);
          await wait(18);
        }
        await wait(300);
      }
    })();
  }

  // ---------------------------------------------------------------- hero scene
  // The hero picture, cut into layers (hero-scene.js) and played once as a short story:
  // Daily jumps in and lands, sends a paper plane, the letters and tasks fly out from behind and settle,
  // then the confetti pops. Every motion eases to zero speed and the last frame is the picture itself,
  // so there is no stop to notice. Nothing loops.
  const scene = document.querySelector('[data-hero-scene]');
  const data = window.HERO_SCENE;
  if (scene) {
    const still = scene.querySelector('.hero__still');
    const showStill = () => scene.classList.add('is-static');
    if (reduced || !data || !scene.animate) {
      showStill();
    } else {
      const fallback = setTimeout(showStill, 4000); // the layers did not arrive in time: keep the picture
      const atlas = new Image();
      new Promise((ok, fail) => { atlas.onload = ok; atlas.onerror = fail; atlas.src = data.atlas; })
        .then(() => {
          if (scene.classList.contains('is-static')) return;
          clearTimeout(fallback);
          playScene();
        })
        .catch(showStill);
    }

    function playScene() {
      const { w: W, h: H, atlasW, atlasH } = data;
      const pct = (v, of) => `${(v / of) * 100}%`;
      const k = scene.clientWidth / W; // picture px -> screen px
      const dogC = [392, 363]; // centre of Daily in picture px
      scene.setAttribute('role', 'img');
      scene.setAttribute('aria-label', still.alt);

      const order = { t: 0, s: 1, b: 2, d: 3, p: 4 }; // what sits on top of what
      const layers = data.layers
        .map(([kind, x, y, w, h, ax, ay]) => ({ kind, x, y, w, h, ax, ay, cx: x + w / 2, cy: y + h / 2 }))
        .sort((a, b) => order[a.kind] - order[b.kind]);

      for (const L of layers) {
        const el = document.createElement('div');
        el.className = `hero__layer${L.kind === 'd' ? ' hero__layer--dog' : ''}`;
        el.setAttribute('aria-hidden', 'true');
        Object.assign(el.style, {
          left: pct(L.x, W), top: pct(L.y, H), width: pct(L.w, W), height: pct(L.h, H),
          backgroundImage: `url("${data.atlas}")`,
          backgroundSize: `${(atlasW / L.w) * 100}% ${(atlasH / L.h) * 100}%`,
          backgroundPosition: `${atlasW === L.w ? 0 : (L.ax / (atlasW - L.w)) * 100}% ${atlasH === L.h ? 0 : (L.ay / (atlasH - L.h)) * 100}%`,
          willChange: 'transform, opacity',
        });
        scene.appendChild(el);
        L.el = el;
      }

      // Easings. Every segment starts or ends at zero speed where it meets the next, so nothing jolts.
      const OUT = 'cubic-bezier(0.2, 0.75, 0.3, 1)';
      const INOUT = 'cubic-bezier(0.45, 0, 0.55, 1)';
      const run = [];
      const play = (L, frames, opts) => run.push(L.el.animate(frames, { fill: 'both', ...opts }).finished);
      const vec = (L) => [(L.cx - dogC[0]) * k, (L.cy - dogC[1]) * k];
      const seeded = (n) => ((Math.sin(n * 12.9898) * 43758.5453) % 1 + 1) % 1; // stable "random"

      // 1. Daily jumps in, stretches, lands with a little squash and settles.
      for (const L of layers.filter((l) => l.kind === 'd')) {
        L.el.style.transformOrigin = '50% 100%';
        play(L, [
          { transform: 'translateY(16%) scale(0.92, 0.9)', opacity: 0, easing: OUT },
          { offset: 0.42, transform: 'translateY(-3%) scale(0.97, 1.04)', opacity: 1, easing: INOUT },
          { offset: 0.7, transform: 'translateY(0.6%) scale(1.03, 0.975)', opacity: 1, easing: INOUT },
          { transform: 'none', opacity: 1 },
        ], { duration: 1150 });
      }

      // 2. The paper plane takes off from Daily's head and draws its dashed trail behind it.
      for (const L of layers.filter((l) => l.kind === 't')) {
        play(L, [{ clipPath: 'inset(-10% 100% -10% 0)' }, { clipPath: 'inset(-10% 0% -10% 0)' }],
          { delay: 600, duration: 1150, easing: 'cubic-bezier(0.3, 0.6, 0.25, 1)' }); // same timing as the plane
      }
      for (const L of layers.filter((l) => l.kind === 'p')) {
        const dx = -112 * k, dy = 78 * k;
        play(L, [
          { transform: `translate(${dx}px, ${dy}px) scale(0.35) rotate(-14deg)`, opacity: 0 },
          { offset: 0.35, transform: `translate(${dx * 0.55}px, ${dy * 0.2}px) scale(0.75) rotate(-6deg)`, opacity: 1 },
          { offset: 0.7, transform: `translate(${dx * 0.12}px, ${-4 * k}px) scale(0.98) rotate(2deg)`, opacity: 1 },
          { transform: 'none', opacity: 1 },
        ], { delay: 600, duration: 1150, easing: 'cubic-bezier(0.3, 0.6, 0.25, 1)' });
      }

      // 3. Letters, chats and task cards fly out from behind Daily, sweeping round, and settle in place.
      const big = layers.filter((l) => l.kind === 'b')
        .map((l) => ({ l, a: Math.atan2(l.cy - dogC[1], l.cx - dogC[0]) }))
        .sort((p, q) => q.a - p.a)
        .map((p) => p.l);
      big.forEach((L, i) => {
        const [vx, vy] = vec(L);
        const r = (L.cx < dogC[0] ? -1 : 1) * (12 + seeded(i + 1) * 12);
        play(L, [
          { transform: `translate(${-vx * 0.8}px, ${-vy * 0.8}px) scale(0.25) rotate(${r}deg)`, opacity: 0, easing: OUT },
          { offset: 0.66, transform: `translate(${vx * 0.05}px, ${vy * 0.05}px) scale(1.04) rotate(${-r * 0.12}deg)`, opacity: 1, easing: INOUT },
          { transform: 'none', opacity: 1 },
        ], { delay: 480 + i * 80, duration: 1250 });
      });

      // 4. Confetti pops last, from the inside out.
      const bits = layers.filter((l) => l.kind === 's')
        .sort((p, q) => Math.hypot(p.cx - dogC[0], p.cy - dogC[1]) - Math.hypot(q.cx - dogC[0], q.cy - dogC[1]));
      bits.forEach((L, i) => {
        const [vx, vy] = vec(L);
        const r = (seeded(i + 40) - 0.5) * 180;
        play(L, [
          { transform: `translate(${-vx * 0.22}px, ${-vy * 0.22}px) scale(0) rotate(${r}deg)`, opacity: 0, easing: OUT },
          { offset: 0.7, transform: 'scale(1.18) rotate(0deg)', opacity: 1, easing: INOUT },
          { transform: 'none', opacity: 1 },
        ], { delay: 1200 + i * 26, duration: 800 });
      });

      Promise.all(run).then(() => layers.forEach((L) => { L.el.style.willChange = 'auto'; })).catch(() => {});
    }
  }

  // ---------------------------------------------------------------- illustration scenes
  // Each illustration with data-scene plays once when it scrolls into view: the yellow blob grows in,
  // Daily arrives (in a way that fits the picture), the separate items and doodles pop out around and
  // settle. Like the hero, every motion eases to zero speed and the last frame is the picture itself.
  // The <img> keeps its place in the layout (hidden while its scene is on); the layers sit over its box.
  const sceneImgs = [...document.querySelectorAll('img[data-scene]')];
  const SCENES = window.SCENES || {};
  const stillImg = (img) => img.classList.add('is-still');
  if (reduced || !('IntersectionObserver' in window) || !document.body.animate) {
    sceneImgs.forEach(stillImg);
  } else {
    // How Daily arrives in each picture; the rest pop in.
    const ARRIVE = { mail: 'run', alarm: 'walk', morning: 'rise', evening: 'set' };
    // softer than the hero's: the motion is spread over the whole time instead of mostly the start
    const OUT = 'cubic-bezier(0.25, 0.55, 0.3, 1)';
    const START = 250; // let the card fade in first (reveal), then the scene
    const INOUT = 'cubic-bezier(0.45, 0, 0.55, 1)';
    const seeded = (n) => ((Math.sin(n * 12.9898) * 43758.5453) % 1 + 1) % 1;
    const atlasOf = (name) => `assets/img/scenes/${name}.webp`;
    const loaded = new Map();
    const load = (name) => {
      if (!loaded.has(name)) {
        const im = new Image();
        loaded.set(name, new Promise((ok, fail) => { im.onload = ok; im.onerror = fail; }));
        im.src = atlasOf(name);
      }
      return loaded.get(name);
    };

    // The box the picture is drawn in (object-fit: contain may leave bands around it).
    const place = (img, box, data) => {
      const bw = img.offsetWidth, bh = img.offsetHeight;
      let w = bw, h = bh;
      if (getComputedStyle(img).objectFit === 'contain') {
        const r = data.w / data.h;
        if (bw / bh > r) w = bh * r; else h = bw / r;
      }
      Object.assign(box.style, {
        left: `${img.offsetLeft + (bw - w) / 2}px`, top: `${img.offsetTop + (bh - h) / 2}px`,
        width: `${w}px`, height: `${h}px`,
      });
      return w / data.w;
    };

    const playScene = (img) => {
      const name = img.dataset.scene, data = SCENES[name];
      const parent = img.parentElement;
      if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
      const box = document.createElement('div');
      box.className = 'scene';
      box.setAttribute('aria-hidden', 'true');
      const cs = getComputedStyle(img);
      box.style.filter = cs.filter;
      box.style.zIndex = cs.zIndex;
      img.insertAdjacentElement('afterend', box);
      const k = place(img, box, data);
      new ResizeObserver(() => place(img, box, data)).observe(img);

      const pct = (v, of) => `${(v / of) * 100}%`;
      const order = { g: 0, m: 1, b: 2, s: 3 };
      const layers = data.layers
        .map(([kind, x, y, w, h, ax, ay]) => ({ kind, x, y, w, h, ax, ay, cx: x + w / 2, cy: y + h / 2 }))
        .sort((p, q) => order[p.kind] - order[q.kind]);
      const main = layers.find((l) => l.kind === 'm');
      for (const L of layers) {
        const el = document.createElement('div');
        el.className = 'scene__layer';
        Object.assign(el.style, {
          left: pct(L.x, data.w), top: pct(L.y, data.h), width: pct(L.w, data.w), height: pct(L.h, data.h),
          backgroundImage: `url("${atlasOf(name)}")`,
          backgroundSize: `${(data.atlasW / L.w) * 100}% ${(data.atlasH / L.h) * 100}%`,
          backgroundPosition: `${data.atlasW === L.w ? 0 : (L.ax / (data.atlasW - L.w)) * 100}% ${data.atlasH === L.h ? 0 : (L.ay / (data.atlasH - L.h)) * 100}%`,
          willChange: 'transform, opacity',
        });
        box.appendChild(el);
        L.el = el;
      }
      const run = [];
      const anim = (L, frames, opts) => run.push(L.el.animate(frames, { fill: 'both', ...opts }).finished);
      const from = (L, f) => [(main.cx - L.cx) * k * f, (main.cy - L.cy) * k * f];

      // the blob grows in from its middle
      layers.filter((l) => l.kind === 'g').forEach((L) => anim(L, [
        { transform: 'scale(0.35)', opacity: 0, easing: OUT },
        { offset: 0.7, transform: 'scale(1.035)', opacity: 1, easing: INOUT },
        { transform: 'none', opacity: 1 },
      ], { delay: START, duration: 1100 }));

      // Daily arrives
      const arrive = {
        pop: [
          { transform: 'translateY(18%) scale(0.86)', opacity: 0, easing: OUT },
          { offset: 0.55, transform: 'translateY(-2.5%) scale(0.98, 1.03)', opacity: 1, easing: INOUT },
          { offset: 0.8, transform: 'translateY(0.6%) scale(1.015, 0.985)', opacity: 1, easing: INOUT },
          { transform: 'none', opacity: 1 },
        ],
        run: [
          { transform: 'translateX(-45%) rotate(-4deg)', opacity: 0, easing: OUT },
          { offset: 0.72, transform: 'translateX(1.5%) rotate(0.6deg)', opacity: 1, easing: INOUT },
          { transform: 'none', opacity: 1 },
        ],
        walk: [
          { transform: 'translateX(-28%)', opacity: 0, easing: OUT },
          { offset: 0.72, transform: 'translateX(1.5%)', opacity: 1, easing: INOUT },
          { transform: 'none', opacity: 1 },
        ],
        rise: [
          { transform: 'translateY(26%)', opacity: 0, easing: OUT },
          { offset: 0.75, transform: 'translateY(-1.5%)', opacity: 1, easing: INOUT },
          { transform: 'none', opacity: 1 },
        ],
        set: [
          { transform: 'translateY(-18%)', opacity: 0, easing: OUT },
          { offset: 0.75, transform: 'translateY(1%)', opacity: 1, easing: INOUT },
          { transform: 'none', opacity: 1 },
        ],
      };
      main.el.style.transformOrigin = '50% 100%';
      anim(main, arrive[ARRIVE[name] || 'pop'], { delay: START + 150, duration: ARRIVE[name] === 'run' ? 1500 : 1300 });

      // big items fly out from behind Daily, then the doodles pop, nearest first
      layers.filter((l) => l.kind === 'b').forEach((L, i) => {
        const [dx, dy] = from(L, 0.7);
        anim(L, [
          { transform: `translate(${dx}px, ${dy}px) scale(0.3) rotate(${L.cx < main.cx ? -14 : 14}deg)`, opacity: 0, easing: OUT },
          { offset: 0.68, transform: `translate(${-dx * 0.06}px, ${-dy * 0.06}px) scale(1.04)`, opacity: 1, easing: INOUT },
          { transform: 'none', opacity: 1 },
        ], { delay: START + 650 + i * 90, duration: 1200 });
      });
      layers.filter((l) => l.kind === 's')
        .sort((p, q) => Math.hypot(p.cx - main.cx, p.cy - main.cy) - Math.hypot(q.cx - main.cx, q.cy - main.cy))
        .forEach((L, i) => {
          const [dx, dy] = from(L, 0.45);
          anim(L, [
            { transform: `translate(${dx}px, ${dy}px) scale(0) rotate(${(seeded(i + 7) - 0.5) * 160}deg)`, opacity: 0, easing: OUT },
            { offset: 0.7, transform: 'scale(1.15) rotate(0deg)', opacity: 1, easing: INOUT },
            { transform: 'none', opacity: 1 },
          ], { delay: START + 800 + i * 40, duration: 850 });
        });
      Promise.all(run).then(() => layers.forEach((L) => { L.el.style.willChange = 'auto'; })).catch(() => {});
    };

    // Fetch the layers a little before the picture shows up; play once it is properly in view.
    const near = new IntersectionObserver((entries) => entries.forEach((e) => {
      if (!e.isIntersecting) return;
      near.unobserve(e.target);
      const img = e.target;
      if (!SCENES[img.dataset.scene]) { stillImg(img); return; }
      load(img.dataset.scene).catch(() => stillImg(img));
    }), { rootMargin: '600px 0px' });
    const seen = new IntersectionObserver((entries) => entries.forEach((e) => {
      if (!e.isIntersecting) return;
      seen.unobserve(e.target);
      const img = e.target;
      if (img.classList.contains('is-still') || !SCENES[img.dataset.scene]) return stillImg(img);
      // the picture must be laid out (lazy images get their size from width/height) and the layers ready
      const go = () => playScene(img);
      const wait = setTimeout(() => stillImg(img), 4000);
      load(img.dataset.scene).then(() => { clearTimeout(wait); if (!img.classList.contains('is-still')) go(); }, () => stillImg(img));
    }), { threshold: 0.3 });
    sceneImgs.forEach((img) => { near.observe(img); seen.observe(img); });
  }

  // ---------------------------------------------------------------- scroll effects
  const nav = document.querySelector('.nav');
  const onScroll = () => nav.classList.toggle('is-scrolled', window.scrollY > 24);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  if ('IntersectionObserver' in window && !reduced) {
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add('is-in');
          io.unobserve(e.target);
        }
      }),
      { rootMargin: '0px 0px -8% 0px' },
    );
    document.querySelectorAll('.card, .lists, .assistant__text, .assistant__art, .memory, .ritual, .plan, .privacy, .faq details, .final__row, .demo__text, .phone').forEach((el, i) => {
      el.classList.add('reveal');
      el.style.transitionDelay = `${(i % 4) * 70}ms`;
      io.observe(el);
    });
  }

  document.querySelectorAll('[data-year]').forEach((el) => { el.textContent = String(new Date().getFullYear()); });

  // ---------------------------------------------------------------- waitlist
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const CONFIG = window.DAILY_CONFIG || {};
  const url = CONFIG.waitlistUrl || '';

  // Pro price, once it is known (config.js); until then the card says «Подписка».
  if (CONFIG.proPrice) {
    const el = document.querySelector('[data-pro-price]');
    const set = () => { el.textContent = CONFIG.proPrice[lang] || CONFIG.proPrice.ru || ''; };
    EN.plProPrice = CONFIG.proPrice.en || CONFIG.proPrice.ru;
    RU.plProPrice = CONFIG.proPrice.ru || CONFIG.proPrice.en;
    set();
  }

  // How many people are waiting: shown only from CONFIG.showCountFrom up, a small number does not help.
  let waitCount = 0;
  function showCount() {
    document.querySelectorAll('[data-count]').forEach((el) => {
      el.hidden = !waitCount;
      if (waitCount) el.textContent = t('count')(waitCount.toLocaleString(lang === 'en' ? 'en-US' : 'ru-RU'));
    });
  }
  if (url && CONFIG.showCountFrom > 0) {
    fetch(url, { method: 'GET' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j && typeof j.count === 'number' && j.count >= CONFIG.showCountFrom) {
          waitCount = j.count;
          showCount();
        }
      })
      .catch(() => {});
  }

  // After signing up: a button to pass the page on (system share sheet, or copy the link).
  function shareButton() {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'join__share';
    b.textContent = t('share');
    b.addEventListener('click', async () => {
      const link = location.origin + location.pathname + '?utm_source=share';
      if (navigator.share) {
        try { await navigator.share({ title: 'Daily', text: t('shareText'), url: link }); } catch (_) {}
        return;
      }
      try {
        await navigator.clipboard.writeText(link);
        b.textContent = t('copied');
        setTimeout(() => { b.textContent = t('share'); }, 2000);
      } catch (_) {
        window.prompt(t('share'), link);
      }
    });
    return b;
  }

  document.querySelectorAll('form[data-waitlist]').forEach((form) => {
    const status = form.querySelector('.join__status');
    const button = form.querySelector('button[type="submit"]');
    const input = form.querySelector('input[type="email"]');
    const say = (text, error) => {
      status.textContent = text;
      status.classList.toggle('is-error', !!error);
    };

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = new FormData(form);
      const email = String(data.get('email') || '').trim();
      if (!EMAIL.test(email) || email.length > 254) {
        say(t('badEmail'), true);
        input.focus();
        return;
      }
      button.disabled = true;
      say(t('sending'));
      const params = new URLSearchParams(location.search);
      const body = {
        email,
        platform: data.get('platform') === 'android' ? 'android' : 'ios',
        locale: lang,
        source: form.dataset.waitlist,
        utm: params.get('utm_source') || params.get('ref') || undefined,
        website: data.get('website') || '', // honeypot: people leave it empty
      };
      try {
        let result = 'ok';
        if (url) {
          const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
          const json = await res.json().catch(() => ({}));
          if (res.status === 429) throw Object.assign(new Error('rate'), { code: 'tooMany' });
          if (res.status === 400) throw Object.assign(new Error('bad'), { code: 'badEmail' });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          result = json.status === 'already' ? 'already' : 'ok';
        } else {
          console.info('[waitlist] demo mode, would send', body);
          await new Promise((r) => setTimeout(r, 600));
        }
        // Both forms show the same state: one sign-up is enough.
        document.querySelectorAll('form[data-waitlist]').forEach((f) => {
          f.classList.add('is-done');
          const st = f.querySelector('.join__status');
          st.innerHTML = '';
          st.classList.remove('is-error');
          const img = document.createElement('img');
          img.src = 'assets/img/head.webp';
          img.alt = '';
          img.width = 32;
          img.height = 32;
          img.style.borderRadius = '50%';
          const text = document.createElement('span');
          text.textContent = t(result === 'already' ? 'already' : 'done');
          st.append(img, text, shareButton());
        });
      } catch (err) {
        say(t(err && err.code ? err.code : 'failed'), true);
      } finally {
        button.disabled = false;
      }
    });
  });

  // ---------------------------------------------------------------- start
  const first = initialLang();
  applyLang(first);
  document.documentElement.classList.remove('lang-wait');
})();
