#!/usr/bin/env node
/**
 * Blog generator for the landing (no dependencies).
 *
 *   node scripts/blog/build.mjs          build every post that is not a draft
 *   node scripts/blog/build.mjs --drafts also build drafts (local preview only, do not commit the result)
 *
 * Reads   blog/posts/en/*.md, blog/posts/ru/*.md   (front matter + Markdown, see blog/README.md)
 * Writes  landing/blog/…, landing/ru/blog/…        (one folder per post: /blog/<slug>/index.html)
 *         landing/blog/rss.xml, landing/ru/blog/rss.xml
 *         landing/sitemap.xml                       (whole file: the static pages below + every post)
 *
 * The generated HTML is committed: the site has no build step on the host.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(ROOT, 'blog/posts');
const SITE = path.join(ROOT, 'landing');
const WITH_DRAFTS = process.argv.includes('--drafts');

// ---------------------------------------------------------------- settings
const ORIGIN = 'https://dailyplannerai.site';
const DEFAULT_OG = '/assets/img/og.jpg';
const LANGS = ['en', 'ru'];

/** Pages that are not posts, kept in the sitemap as before. */
const STATIC_PAGES = [
  { loc: '/', alt: { en: '/', ru: '/?lang=ru' }, xdefault: '/' },
  { loc: '/?lang=ru', alt: { en: '/', ru: '/?lang=ru' }, xdefault: '/' },
  { loc: '/privacy.html', alt: { en: '/privacy.html', ru: '/privacy.html?lang=ru' } },
  { loc: '/support.html', alt: { en: '/support.html', ru: '/support.html?lang=ru' } },
];

const T = {
  en: {
    locale: 'en_US',
    home: '/',
    blogPath: '/blog/',
    blog: 'Blog',
    blogTitle: 'Daily blog: planning, habits and remembering things',
    blogH1: 'Plan less, <em>do more</em>',
    blogLead: 'Short, practical guides on planning your day, building habits and never forgetting what matters. From the team behind Daily, the planner that understands plain words.',
    blogDescription: 'Practical guides on planning your day, building habits, reminders and not forgetting things. From the team behind the Daily planner app for iPhone.',
    home_: 'Home',
    skip: 'Skip to content',
    otherLang: 'RU',
    otherLangLabel: 'Читать по-русски',
    readingTime: (m) => `${m} min read`,
    updated: 'Updated',
    toc: 'In this article',
    related: 'Read next',
    allPosts: 'All posts',
    by: 'By',
    aboutTitle: 'About this blog',
    aboutBody: 'We write about planning and remembering things because that is what we work on every day: we make <a href="/">Daily</a>, a planner for iPhone that understands tasks written in plain words.',
    footerPrivacy: 'Privacy',
    footerSupport: 'Support',
    faq: 'Questions and answers',
    rss: 'Daily blog (RSS)',
  },
  ru: {
    locale: 'ru_RU',
    home: '/?lang=ru',
    blogPath: '/ru/blog/',
    blog: 'Блог',
    blogTitle: 'Блог Daily: планирование, привычки и как ничего не забывать',
    blogH1: 'Планировать проще, <em>успевать больше</em>',
    blogLead: 'Короткие практичные статьи о том, как планировать день, выстраивать привычки и не забывать важное. От команды Daily, ежедневника, который понимает обычные слова.',
    blogDescription: 'Практичные статьи о планировании дня, привычках, напоминаниях и о том, как ничего не забывать. От команды ежедневника Daily для iPhone.',
    home_: 'Главная',
    skip: 'Перейти к содержанию',
    otherLang: 'EN',
    otherLangLabel: 'Read in English',
    readingTime: (m) => `${m} мин чтения`,
    updated: 'Обновлено',
    toc: 'В этой статье',
    related: 'Читайте также',
    allPosts: 'Все статьи',
    by: 'Автор:',
    aboutTitle: 'Об этом блоге',
    aboutBody: 'Мы пишем о планировании и о том, как ничего не забывать, потому что занимаемся этим каждый день: делаем <a href="/?lang=ru">Daily</a>, ежедневник для iPhone, который понимает задачи, написанные обычными словами.',
    footerPrivacy: 'Конфиденциальность',
    footerSupport: 'Поддержка',
    faq: 'Вопросы и ответы',
    rss: 'Блог Daily (RSS)',
  },
};

// ---------------------------------------------------------------- helpers
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const abs = (p) => (/^https?:/.test(p) ? p : ORIGIN + p);
const fail = (file, msg) => { throw new Error(`${path.relative(ROOT, file)}: ${msg}`); };

const TRANSLIT = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' };
function slugify(s) {
  return s.toLowerCase().replace(/[а-яё]/g, (c) => TRANSLIT[c]).replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function formatDate(iso, lang) {
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'ru-RU', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${iso}T00:00:00Z`)).replace(/\s?г\.$/, '');
}

/** Width and height of a webp, png or jpeg, so images reserve their space (no layout shift). */
function imageSize(file) {
  const b = fs.readFileSync(file);
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const kind = b.toString('ascii', 12, 16);
    if (kind === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    if (kind === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L') { const n = b.readUInt32LE(21); return { w: (n & 0x3fff) + 1, h: ((n >> 14) & 0x3fff) + 1 }; }
  }
  if (b.readUInt32BE(0) === 0x89504e47) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i < b.length;) {
      const marker = b[i + 1];
      const len = b.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
      i += 2 + len;
    }
  }
  throw new Error(`unknown image format: ${file}`);
}

function img(src, alt, attrs = '') {
  const file = path.join(SITE, src);
  if (!fs.existsSync(file)) throw new Error(`image not found: landing${src}`);
  const { w, h } = imageSize(file);
  return `<img src="${esc(src)}" alt="${esc(alt)}" width="${w}" height="${h}"${attrs}>`;
}

// ---------------------------------------------------------------- front matter
function parsePost(file, lang) {
  const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) fail(file, 'no front matter (--- … ---) at the top');
  const meta = {};
  for (const line of m[1].split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const i = line.indexOf(':');
    if (i < 0) fail(file, `bad front matter line: ${line}`);
    let v = line.slice(i + 1).trim();
    if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
    meta[line.slice(0, i).trim()] = v;
  }
  for (const k of ['title', 'description', 'date', 'id']) if (!meta[k]) fail(file, `front matter needs "${k}"`);
  for (const k of ['date', 'updated']) if (meta[k] && !/^\d{4}-\d{2}-\d{2}$/.test(meta[k])) fail(file, `${k} must be YYYY-MM-DD`);
  const slug = meta.slug || path.basename(file, '.md');
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) fail(file, `slug "${slug}" must be lowercase latin letters, digits and dashes`);
  const seoTitle = meta.seoTitle || meta.title;
  if (seoTitle.length > 65) console.warn(`! ${path.relative(ROOT, file)}: title is ${seoTitle.length} characters, search results cut it after ~60 (set seoTitle)`);
  if (meta.description.length > 165 || meta.description.length < 70) console.warn(`! ${path.relative(ROOT, file)}: description is ${meta.description.length} characters, aim for 120–160`);
  return {
    lang, file, slug,
    id: meta.id,
    title: meta.title,
    seoTitle,
    description: meta.description,
    date: meta.date,
    updated: meta.updated || meta.date,
    image: meta.image || '',
    imageAlt: meta.imageAlt || '',
    tags: (meta.tags || '').split(',').map((s) => s.trim()).filter(Boolean),
    author: meta.author || (lang === 'en' ? 'The Daily team' : 'Команда Daily'),
    draft: meta.draft === 'true',
    body: m[2],
    url: `${T[lang].blogPath}${slug}/`,
  };
}

// ---------------------------------------------------------------- markdown
/**
 * A small Markdown subset, enough for articles:
 *   ## / ### headings (ids made from the text; ## ones go in the table of contents)
 *   paragraphs, - lists, 1. lists, > quotes, --- rules, | tables |, ![alt](/path) figures
 *   **bold**, *italic*, `code`, [links](url), \\* for a literal *
 *   :::tip  … :::     a highlighted box
 *   :::faq  … :::     questions (### lines) and answers: shown on the page and sent as FAQPage data
 *   lines starting with < are passed through as HTML
 */
function inline(s) {
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
  // \* \_ \[ \] \` \\ : the character itself, not formatting (M\*A\*S\*H)
  s = s.replace(/\\([*_`[\]\\])/g, (_, c) => `\u0001${c.charCodeAt(0)}\u0001`);
  s = esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text, href) => {
      const external = /^https?:/.test(href) && !href.startsWith(ORIGIN);
      return `<a href="${href}"${external ? ' rel="noopener"' : ''}>${text}</a>`;
    });
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[i])}</code>`)
    .replace(/\u0001(\d+)\u0001/g, (_, n) => String.fromCharCode(n));
}
const plain = (s) => inline(s).replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

function markdown(src, post) {
  const lines = src.split('\n');
  const out = [];
  const toc = [];
  const faq = [];
  const ids = new Set();
  const t = T[post.lang];
  let i = 0;

  const headingId = (text) => {
    let id = slugify(plain(text)) || 'section';
    for (let n = 2; ids.has(id); n++) id = `${slugify(plain(text))}-${n}`;
    ids.add(id);
    return id;
  };

  function block(stop) {
    const html = [];
    let para = [];
    const flush = () => { if (para.length) html.push(`<p>${inline(para.join(' '))}</p>`); para = []; };
    while (i < lines.length) {
      const line = lines[i];
      const s = line.trim();
      if (stop && s === ':::') { i++; break; }
      if (!s) { flush(); i++; continue; }
      let m;
      if ((m = s.match(/^(#{2,3})\s+(.+)$/))) {
        flush();
        const level = m[1].length;
        const id = headingId(m[2]);
        if (level === 2 && !stop) toc.push({ id, text: inline(m[2]) });
        html.push(`<h${level} id="${id}">${inline(m[2])}</h${level}>`);
        i++;
      } else if ((m = s.match(/^:::(\w+)\s*(.*)$/))) {
        flush();
        i++;
        const kind = m[1];
        if (kind === 'tip') {
          html.push(`<aside class="post__tip">${m[2] ? `<p class="post__tip-title">${inline(m[2])}</p>` : ''}${block(true)}</aside>`);
        } else if (kind === 'faq') {
          const startFaq = faq.length;
          const inner = block(true);
          // questions are the ### headings inside; answers the text up to the next one
          const parts = inner.split(/(?=<h3 )/).filter((p) => p.startsWith('<h3'));
          for (const p of parts) {
            const q = p.match(/<h3[^>]*>([\s\S]*?)<\/h3>/)[1];
            const a = p.replace(/<h3[^>]*>[\s\S]*?<\/h3>/, '').trim();
            faq.push({ q: q.replace(/<[^>]+>/g, ''), a });
          }
          if (faq.length === startFaq) fail(post.file, ':::faq needs ### questions inside');
          const id = headingId(t.faq);
          if (!stop) toc.push({ id, text: esc(m[2] || t.faq) });
          html.push(`<section class="post__faq" aria-labelledby="${id}"><h2 id="${id}">${m[2] ? inline(m[2]) : t.faq}</h2>${inner}</section>`);
        } else {
          fail(post.file, `unknown block :::${kind}`);
        }
      } else if (/^-{3,}$/.test(s)) {
        flush(); html.push('<hr>'); i++;
      } else if ((m = s.match(/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)$/))) {
        flush();
        html.push(`<figure>${img(m[2], m[1], ' loading="lazy" decoding="async"')}${m[3] ? `<figcaption>${inline(m[3])}</figcaption>` : ''}</figure>`);
        i++;
      } else if (/^[-*]\s+/.test(s) || /^\d+[.)]\s+/.test(s)) {
        flush();
        const ordered = /^\d/.test(s);
        const items = [];
        while (i < lines.length) {
          const l = lines[i].trim();
          if (ordered ? /^\d+[.)]\s+/.test(l) : /^[-*]\s+/.test(l)) items.push(l.replace(/^([-*]|\d+[.)])\s+/, ''));
          else if (l && /^\s{2,}/.test(lines[i]) && items.length) items[items.length - 1] += ' ' + l;
          else break;
          i++;
        }
        const tag = ordered ? 'ol' : 'ul';
        html.push(`<${tag}>${items.map((x) => `<li>${inline(x)}</li>`).join('')}</${tag}>`);
      } else if (s.startsWith('>')) {
        flush();
        const q = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) q.push(lines[i++].trim().replace(/^>\s?/, ''));
        html.push(`<blockquote>${q.join('\n').split(/\n\s*\n/).map((p) => `<p>${inline(p.replace(/\n/g, ' '))}</p>`).join('')}</blockquote>`);
      } else if (s.startsWith('|')) {
        flush();
        const rows = [];
        while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(lines[i++].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
        const head = rows.shift();
        if (rows[0] && rows[0].every((c) => /^:?-+:?$/.test(c))) rows.shift();
        html.push(`<div class="post__table"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      } else if (s.startsWith('<')) {
        flush(); html.push(line); i++;
      } else {
        para.push(s); i++;
      }
    }
    flush();
    return html.join('\n');
  }

  const html = block(false);
  const words = plain(src.replace(/^:::.*$/gm, '')).split(/\s+/).filter(Boolean).length;
  return { html, toc, faq, minutes: Math.max(1, Math.round(words / (post.lang === 'en' ? 230 : 190))) };
}

// ---------------------------------------------------------------- page parts
function head({ lang, title, description, canonical, alternates, type, image, jsonld, extra = '' }) {
  const t = T[lang];
  const other = LANGS.find((l) => l !== lang);
  const alt = alternates
    ? [...LANGS.filter((l) => alternates[l]).map((l) => `<link rel="alternate" hreflang="${l}" href="${abs(alternates[l])}">`),
      `<link rel="alternate" hreflang="x-default" href="${abs(alternates.en || alternates[lang])}">`].join('\n  ')
    : '';
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <link rel="canonical" href="${abs(canonical)}">
  ${alt}
  <meta name="theme-color" content="#F7487A">
  <link rel="icon" type="image/png" href="/assets/img/favicon.png">
  <link rel="apple-touch-icon" href="/assets/img/apple-touch-icon.png">
  <link rel="alternate" type="application/rss+xml" title="${esc(t.rss)}" href="${abs(t.blogPath + 'rss.xml')}">
  <meta property="og:type" content="${type}">
  <meta property="og:site_name" content="Daily">
  <meta property="og:locale" content="${t.locale}">
  ${alternates && alternates[other] ? `<meta property="og:locale:alternate" content="${T[other].locale}">` : ''}
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${abs(canonical)}">
  <meta property="og:image" content="${abs(image || DEFAULT_OG)}">
  <meta name="twitter:card" content="summary_large_image">
  ${extra}
  <link rel="stylesheet" href="/styles.css">
  <link rel="stylesheet" href="/blog.css">
  <script>window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };</script>
  <script defer src="/_vercel/insights/script.js"></script>
  <script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>
</head>`.replace(/\n\s*\n/g, '\n');
}

function nav(lang, otherHref) {
  const t = T[lang];
  const otherLabel = lang === 'en' ? 'Переключить на русский' : 'Switch to English';
  return `<body class="blog">
  <a class="skip" href="#main">${t.skip}</a>
  <header class="nav is-scrolled">
    <div class="wrap nav__row">
      <a class="brand" href="${t.home}"><img src="/assets/img/head.webp" alt="" width="36" height="36"><span>Daily</span></a>
      <nav class="nav__links nav__links--blog" aria-label="${t.blog}"><a href="${t.blogPath}">${t.blog}</a></nav>
      <div class="nav__end">
        <a class="lang" href="${otherHref}" hreflang="${lang === 'en' ? 'ru' : 'en'}" lang="${lang === 'en' ? 'ru' : 'en'}" aria-label="${otherLabel}" title="${t.otherLangLabel}">${t.otherLang}</a>
      </div>
    </div>
  </header>`;
}

function footer(lang) {
  const t = T[lang];
  const q = lang === 'ru' ? '?lang=ru' : '';
  return `  <footer class="footer">
    <div class="wrap footer__row">
      <a class="brand brand--small" href="${t.home}"><img src="/assets/img/head.webp" alt="" width="24" height="24"> Daily</a>
      <nav class="footer__links" aria-label="Daily">
        <a href="${t.blogPath}">${t.blog}</a>
        <a href="/privacy.html${q}">${t.footerPrivacy}</a>
        <a href="/support.html${q}">${t.footerSupport}</a>
        <a href="mailto:hello@dailyplannerai.site">hello@dailyplannerai.site</a>
      </nav>
      <span class="muted">© ${new Date().getFullYear()} Daily</span>
    </div>
  </footer>
</body>
</html>
`;
}

function breadcrumbs(lang, items) {
  return `<nav class="crumbs" aria-label="Breadcrumbs"><ol>${items.map((it, n) => n === items.length - 1
    ? `<li aria-current="page">${esc(it.name)}</li>`
    : `<li><a href="${it.url}">${esc(it.name)}</a></li>`).join('')}</ol></nav>`;
}
const breadcrumbLd = (items) => ({
  '@type': 'BreadcrumbList',
  itemListElement: items.map((it, n) => ({ '@type': 'ListItem', position: n + 1, name: it.name, item: abs(it.url) })),
});

const PUBLISHER = {
  '@type': 'Organization',
  '@id': `${ORIGIN}/#org`,
  name: 'Daily',
  url: `${ORIGIN}/`,
  logo: { '@type': 'ImageObject', url: `${ORIGIN}/assets/img/apple-touch-icon.png` },
  email: 'hello@dailyplannerai.site',
};

function card(p) {
  const t = T[p.lang];
  return `<article class="post-card">
  <a class="post-card__link" href="${p.url}">
    ${p.image ? `<div class="post-card__art">${img(p.image, '', ' loading="lazy" decoding="async"')}</div>` : ''}
    <div class="post-card__body">
      ${p.tags[0] ? `<p class="eyebrow">${esc(p.tags[0])}</p>` : ''}
      <h3>${esc(p.title)}</h3>
      <p>${esc(p.description)}</p>
      <p class="post-card__meta"><time datetime="${p.date}">${formatDate(p.date, p.lang)}</time> · ${t.readingTime(p.minutes)}</p>
    </div>
  </a>
</article>`;
}

// ---------------------------------------------------------------- pages
function postPage(p, all) {
  const t = T[p.lang];
  const twin = all.find((x) => x.id === p.id && x.lang !== p.lang);
  const alternates = { [p.lang]: p.url, ...(twin ? { [twin.lang]: twin.url } : {}) };
  const otherHref = twin ? twin.url : T[p.lang === 'en' ? 'ru' : 'en'].blogPath;
  const crumbs = [{ name: t.home_, url: t.home }, { name: t.blog, url: t.blogPath }, { name: p.title, url: p.url }];
  const related = all.filter((x) => x.lang === p.lang && x !== p)
    .map((x) => ({ x, score: x.tags.filter((tag) => p.tags.includes(tag)).length }))
    .sort((a, b) => b.score - a.score || b.x.date.localeCompare(a.x.date)).slice(0, 3).map((r) => r.x);

  const article = {
    '@type': 'BlogPosting',
    '@id': `${abs(p.url)}#article`,
    headline: p.title,
    description: p.description,
    inLanguage: p.lang,
    datePublished: p.date,
    dateModified: p.updated,
    mainEntityOfPage: abs(p.url),
    image: abs(p.image || DEFAULT_OG),
    author: { '@type': 'Organization', name: p.author, url: `${ORIGIN}/` },
    publisher: { '@id': PUBLISHER['@id'] },
    keywords: p.tags.join(', ') || undefined,
  };
  const graph = [PUBLISHER, article, breadcrumbLd(crumbs)];
  if (p.faq.length) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: p.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a.replace(/<[^>]+>/g, '').trim() } })),
    });
  }

  return head({
    lang: p.lang,
    title: `${p.seoTitle} · Daily`.length <= 65 ? `${p.seoTitle} · Daily` : p.seoTitle,
    description: p.description,
    canonical: p.url,
    alternates,
    type: 'article',
    jsonld: { '@context': 'https://schema.org', '@graph': graph },
    extra: [
      `<meta property="article:published_time" content="${p.date}">`,
      `<meta property="article:modified_time" content="${p.updated}">`,
      ...p.tags.map((tag) => `<meta property="article:tag" content="${esc(tag)}">`),
    ].join('\n  '),
  }) + '\n' + nav(p.lang, otherHref) + `
  <main id="main" class="wrap post">
    ${breadcrumbs(p.lang, crumbs)}
    <article class="post__article">
      <header class="post__head">
        ${p.tags[0] ? `<p class="eyebrow">${esc(p.tags[0])}</p>` : ''}
        <h1>${esc(p.title)}</h1>
        <p class="post__lead">${esc(p.description)}</p>
        <p class="post__meta">${t.by} ${esc(p.author)} · <time datetime="${p.date}">${formatDate(p.date, p.lang)}</time>${p.updated !== p.date ? ` · ${t.updated} <time datetime="${p.updated}">${formatDate(p.updated, p.lang)}</time>` : ''} · ${t.readingTime(p.minutes)}</p>
      </header>
      ${p.image ? `<figure class="post__hero">${img(p.image, p.imageAlt, ' fetchpriority="high" decoding="async"')}</figure>` : ''}
      ${p.toc.length >= 3 ? `<nav class="post__toc" aria-labelledby="toc-title"><p id="toc-title">${t.toc}</p><ol>${p.toc.map((h) => `<li><a href="#${h.id}">${h.text}</a></li>`).join('')}</ol></nav>` : ''}
      <div class="post__body">
${p.html}
      </div>
    </article>
    <aside class="post__about" aria-labelledby="about-title">
      <img src="/assets/img/head.webp" alt="" width="56" height="56" loading="lazy">
      <div><p id="about-title" class="post__about-title">${t.aboutTitle}</p><p>${t.aboutBody}</p></div>
    </aside>
    ${related.length ? `<section class="post__related" aria-labelledby="related-title">
      <h2 id="related-title">${t.related}</h2>
      <div class="post-grid">${related.map(card).join('\n')}</div>
      <p><a class="post__all" href="${t.blogPath}">${t.allPosts} →</a></p>
    </section>` : ''}
  </main>
` + footer(p.lang);
}

function indexPage(lang, posts) {
  const t = T[lang];
  const other = lang === 'en' ? 'ru' : 'en';
  const crumbs = [{ name: t.home_, url: t.home }, { name: t.blog, url: t.blogPath }];
  const graph = [
    PUBLISHER,
    {
      '@type': 'Blog',
      '@id': `${abs(t.blogPath)}#blog`,
      name: t.blogTitle,
      description: t.blogDescription,
      url: abs(t.blogPath),
      inLanguage: lang,
      publisher: { '@id': PUBLISHER['@id'] },
      blogPost: posts.map((p) => ({ '@type': 'BlogPosting', headline: p.title, url: abs(p.url), datePublished: p.date, dateModified: p.updated })),
    },
    breadcrumbLd(crumbs),
  ];
  return head({
    lang,
    title: t.blogTitle,
    description: t.blogDescription,
    canonical: t.blogPath,
    alternates: { [lang]: t.blogPath, [other]: T[other].blogPath },
    type: 'website',
    jsonld: { '@context': 'https://schema.org', '@graph': graph },
  }) + '\n' + nav(lang, T[other].blogPath) + `
  <main id="main" class="wrap blog-index">
    ${breadcrumbs(lang, crumbs)}
    <header class="blog-index__head">
      <div>
        <p class="eyebrow">${t.blog} Daily</p>
        <h1>${t.blogH1}</h1>
        <p class="post__lead">${t.blogLead}</p>
      </div>
      ${img('/assets/img/planner.webp', '', ' class="blog-index__dog" fetchpriority="high" decoding="async"')}
    </header>
    <div class="post-grid">
${posts.map(card).join('\n')}
    </div>
  </main>
` + footer(lang);
}

function rss(lang, posts) {
  const t = T[lang];
  const items = posts.slice(0, 30).map((p) => `    <item>
      <title>${esc(p.title)}</title>
      <link>${abs(p.url)}</link>
      <guid isPermaLink="true">${abs(p.url)}</guid>
      <description>${esc(p.description)}</description>
      <pubDate>${new Date(`${p.date}T09:00:00Z`).toUTCString()}</pubDate>
    </item>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${esc(t.blogTitle)}</title>
    <link>${abs(t.blogPath)}</link>
    <description>${esc(t.blogDescription)}</description>
    <language>${lang}</language>
    <atom:link href="${abs(t.blogPath + 'rss.xml')}" rel="self" type="application/rss+xml"/>
${items}
  </channel>
</rss>
`;
}

function sitemap(posts) {
  const entry = (loc, alt, xdefault, lastmod) => `  <url>
    <loc>${esc(abs(loc))}</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ''}
${Object.entries(alt).map(([l, href]) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${esc(abs(href))}"/>`).join('\n')}${xdefault ? `\n    <xhtml:link rel="alternate" hreflang="x-default" href="${esc(abs(xdefault))}"/>` : ''}
  </url>`;
  const out = STATIC_PAGES.map((p) => entry(p.loc, p.alt, p.xdefault));
  const newest = (lang) => posts.filter((p) => p.lang === lang).reduce((m, p) => (p.updated > m ? p.updated : m), '');
  for (const lang of LANGS) {
    if (!newest(lang)) continue;
    const alt = Object.fromEntries(LANGS.map((l) => [l, T[l].blogPath]));
    out.push(entry(T[lang].blogPath, alt, T.en.blogPath, newest(lang)));
  }
  for (const p of posts) {
    const twin = posts.find((x) => x.id === p.id && x.lang !== p.lang);
    const alt = { [p.lang]: p.url, ...(twin ? { [twin.lang]: twin.url } : {}) };
    out.push(entry(p.url, alt, twin ? (p.lang === 'en' ? p.url : twin.url) : null, p.updated));
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${out.join('\n')}
</urlset>
`;
}

// ---------------------------------------------------------------- build
function write(rel, content) {
  const file = path.join(SITE, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function build() {
  const posts = [];
  for (const lang of LANGS) {
    const dir = path.join(SRC, lang);
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort()) {
      const p = parsePost(path.join(dir, name), lang);
      if (p.draft && !WITH_DRAFTS) continue;
      Object.assign(p, markdown(p.body, p));
      posts.push(p);
    }
  }
  posts.sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));

  const seen = new Map();
  for (const p of posts) {
    const key = `${p.lang}:${p.slug}`;
    if (seen.has(key)) throw new Error(`two posts with the slug ${key}`);
    const idKey = `${p.lang}#${p.id}`;
    if (seen.has(idKey)) throw new Error(`two ${p.lang} posts with the id ${p.id}`);
    seen.set(key, 1).set(idKey, 1);
  }

  // Clear what the previous build wrote, so a renamed or removed post does not stay online.
  for (const dir of ['blog', 'ru/blog']) fs.rmSync(path.join(SITE, dir), { recursive: true, force: true });

  for (const lang of LANGS) {
    const list = posts.filter((p) => p.lang === lang);
    write(path.join(T[lang].blogPath, 'index.html'), indexPage(lang, list));
    write(path.join(T[lang].blogPath, 'rss.xml'), rss(lang, list));
  }
  for (const p of posts) write(path.join(p.url, 'index.html'), postPage(p, posts));
  write('sitemap.xml', sitemap(posts));

  console.log(`Blog: ${posts.length} posts (${LANGS.map((l) => `${l} ${posts.filter((p) => p.lang === l).length}`).join(', ')})${WITH_DRAFTS ? ', drafts included' : ''}`);
  for (const p of posts) console.log(`  ${abs(p.url)}${p.draft ? '  [draft]' : ''}`);
}

build();
