# Daily landing

Static page with the waitlist: plain HTML, CSS and JS, no build step and no dependencies.
Lives apart from the app on purpose; nothing here is bundled into it.

```
landing/
  index.html        page (Russian text is in the HTML; main.js applies English, the default, on load)
  styles.css        all pages
  main.js           English texts, language switch, typing demo, scroll effects, waitlist form, counter, share
  parse.js          phrase reader for the live demo ("стоматолог 15 марта в 10"): ru + en, not the app's parser
  config.js         waitlistUrl ('' = demo mode, nothing is sent), showCountFrom, proPrice
  privacy.html      privacy policy, ru + en (doc.js picks the language)
  unsubscribe.html  the unsubscribe link of the launch e-mail: unsubscribe.html?t=<unsubscribe_token>
  doc.js            language and the unsubscribe button for the two pages above
  robots.txt, sitemap.xml
  assets/img/       hero (hero-dog.webp still + hero-atlas.webp layers), app illustrations, favicon, og.jpg
  hero-scene.js     layer positions for the hero scene, generated from the hero picture (main.js plays it)
  scenes.js         layer positions for the illustration scenes (img[data-scene]); atlases in assets/img/scenes/
                    Each illustration is cut into blob / character / items / doodles and plays once when it
                    scrolls into view, ending on the picture itself. Reduced motion or no JS: the plain picture.
```

Language: English by default. `?lang=ru` / `?lang=en`, or the visitor's own choice with the RU/EN button
(saved as `daily-lang-choice`). The browser language is not used. index.html keeps the Russian text in the
markup and main.js swaps in English on load (the page stays hidden until then); privacy, support and
unsubscribe have both languages in the markup with English shown.

The demo phone plays three phrases; a tap on the field stops it and the chips follow what the visitor types
(parse.js). Left empty, it goes back to playing.

Analytics: Vercel Web Analytics (cookieless) on index.html and privacy.html, not on unsubscribe.html (its URL
carries the person's token). Switch it on in the Vercel project: Analytics → Enable. Custom events need Pro.

Contact address on the page and in the policy: `hello@dailyplannerai.site`. That mailbox has to exist.

## Run locally

```bash
npx serve landing        # or: python -m http.server -d landing 8080
```

## Waitlist backend (Supabase)

- Table `public.waitlist`: migrations `supabase/migrations/20261218120000_waitlist.sql` and
  `20261218130000_waitlist_unsubscribe.sql` (`unsubscribe_token`). RLS on, no access with the public key; only the
  edge function writes to it.
- Edge function `supabase/functions/waitlist`:
  - `POST` sign-up: checks the e-mail, a honeypot field, at most 8 sign-ups per IP an hour (IP stored only as a
    salted hash), one row per address. Answers `{ status: 'ok' | 'already' }`. Signing up after unsubscribing puts
    the address back on the list.
  - `POST { action: 'unsubscribe', token }`: sets `unsubscribed_at`. Always `ok` for a well-formed token.
  - `GET`: `{ count }` of addresses still waiting, cached 5 minutes. The page shows it from `showCountFrom` up.
- Allowed origins: `https://dailyplannerai.site`, `https://www.dailyplannerai.site`, localhost. Others (a preview
  deploy) go in the function secret `WAITLIST_ORIGINS` (comma-separated). Optional secret `WAITLIST_SALT`.

```bash
npx supabase db push                                  # creates the table and the token column
npx supabase functions deploy waitlist --no-verify-jwt
```

Export for the launch e-mail, with each person's unsubscribe link:

```sql
select email, platform, locale,
       'https://dailyplannerai.site/unsubscribe.html?t=' || unsubscribe_token as unsubscribe_url
from waitlist where unsubscribed_at is null order by created_at;
```

Put the same link in the e-mail's `List-Unsubscribe` header as well, so mail apps show their own unsubscribe button.

## Deploy

Any static host, folder `landing/` as the site root: Cloudflare Pages, Netlify, Vercel ("Other" framework, no build
command), GitHub Pages. Point `dailyplannerai.site` at it. `og:image`, `og:url`, the hreflang links, robots.txt and
sitemap.xml use absolute `https://dailyplannerai.site/...` addresses: change them if the page lives on another domain.
