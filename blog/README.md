# Blog

Articles for the blog on dailyplannerai.site. Markdown here, static HTML in `landing/` after the build.

```
blog/posts/en/<slug>.md   → https://dailyplannerai.site/blog/<slug>/
blog/posts/ru/<slug>.md   → https://dailyplannerai.site/ru/blog/<slug>/
```

## Publishing a post

1. Write `blog/posts/<lang>/<slug>.md` (format below). The slug is the URL: lowercase latin, words joined
   with dashes, built around the search phrase (`how-to-plan-your-day`, `kak-planirovat-den`).
2. `npm run blog:build` (or `node scripts/blog/build.mjs`). It rewrites `landing/blog/`, `landing/ru/blog/`,
   both RSS feeds and `landing/sitemap.xml`, and warns about titles and descriptions that are too long.
   Preview: `npx serve landing` and open http://localhost:3000/blog/. `--drafts` builds drafts too (do not commit that).
3. Commit the `.md` and everything the build changed in `landing/`, deploy.
4. After the deploy is live: `npm run blog:ping` (IndexNow: Bing, Yandex, Seznam, Naver crawl within hours).
   For Google: Search Console → URL inspection → paste the new URL → Request indexing.

Do not rename a published slug: the old URL stops working and loses its place in search.
Changed a post substantially? Set `updated:` so the sitemap and the page show the new date.

## Post format

```markdown
---
id: plan-your-day                 # same id in the en and ru versions: they are linked as translations (hreflang)
title: How to Plan Your Day: …    # the H1 on the page
seoTitle: How to Plan Your Day    # optional, the <title> in search results if `title` is longer than ~60 characters
description: …                    # 120–160 characters, the snippet under the title in search results
date: 2026-12-19
updated: 2027-01-10               # optional
image: /assets/img/morning.webp   # optional, a picture from landing/assets/img
imageAlt: …
tags: Planning, Routines          # the first one is shown above the title; shared tags pick "Read next"
author: The Daily team            # optional
draft: true                       # optional, not built without --drafts
---

Text in Markdown: ## and ### headings, lists, **bold**, *italic*, [links](/blog/other-post/), > quotes,
| tables |, ![alt](/assets/img/x.webp "caption").

:::tip Optional title
A highlighted box.
:::

:::faq
### A question people search for?
The answer, two or three sentences.
:::
```

The page gets on its own: canonical, hreflang, Open Graph, BlogPosting + BreadcrumbList (+ FAQPage) structured
data, a table of contents (3+ `##` headings), reading time, a short "About this blog" note and "Read next".
There are deliberately no App Store buttons, banners or ad cards: the blog earns trust by being useful.

## Writing posts that rank

- **One search question per post.** Pick the phrase people type ("how to plan your day", "как не забывать дни
  рождения") and put it in the slug, the title, the description, the first paragraph and one `##` heading.
- **Answer first.** The first two paragraphs should already help. Then the details, examples and a table or list.
- **Long-tail beats broad.** A new site will not rank for "productivity" soon; it can rank for "how to remember
  to take medicine every day" within weeks.
- **Useful first, no selling.** The post must fully answer the question without the app. Recommend tools
  neutrally (built-in Calendar and Reminders count too). Daily gets at most one plain mention, only where
  the text is already talking about apps, and some posts need none. Never in FAQ answers (they go to search
  engines as structured data). Only claim what the app really does.
- **Link posts to each other.** Every new post links to 1–2 older ones and gets a link from one of them.
- **FAQ with real questions.** Take them from Google's "People also ask" and Yandex suggestions.
- **Steady rhythm.** One or two posts a week is better than ten at once and then silence.
- **Both languages are separate audiences.** Translate when the topic works in both; adapt examples
  (ОСАГО, not car insurance) instead of translating word for word.
