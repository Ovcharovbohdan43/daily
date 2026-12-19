#!/usr/bin/env node
/**
 * Tells Bing, Yandex and the other IndexNow search engines that pages changed, so they crawl them within
 * hours instead of weeks. Google does not use IndexNow: for Google, submit the sitemap in Search Console.
 *
 *   node scripts/blog/indexnow.mjs                 every blog URL in landing/sitemap.xml
 *   node scripts/blog/indexnow.mjs <url> [<url>…]  only these
 *
 * Run it after the deploy is live (the engines fetch the key file from the site to check it).
 * The key is the name of landing/<key>.txt, a file that only holds the key itself.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SITE = path.join(ROOT, 'landing');
const HOST = 'dailyplannerai.site';

const keyFile = fs.readdirSync(SITE).find((f) => /^[a-f0-9]{32}\.txt$/.test(f));
if (!keyFile) throw new Error('No IndexNow key file (landing/<32 hex>.txt)');
const key = keyFile.slice(0, -4);

let urls = process.argv.slice(2);
if (!urls.length) {
  const sitemap = fs.readFileSync(path.join(SITE, 'sitemap.xml'), 'utf8');
  urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&')).filter((u) => u.includes('/blog/'));
}
if (!urls.length) throw new Error('No URLs to submit');

const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: HOST, key, keyLocation: `https://${HOST}/${keyFile}`, urlList: urls }),
});
// 200 and 202 both mean accepted; 403 = key file not reachable yet, 422 = URLs not on this host.
console.log(`IndexNow: HTTP ${res.status} for ${urls.length} URLs`);
if (res.status >= 300) {
  console.log(await res.text());
  process.exit(1);
}
