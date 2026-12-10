/** Detects phones, links and e-mails in task text → one-tap actions. */
export interface SmartAction {
  key: string;
  kind: 'call' | 'link' | 'mail';
  label: string;
  url: string;
}

const PHONE = /(?:\+?\d[\d\s().-]{7,}\d)/g;
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;
const EMAIL = /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g;

export function detectActions(text: string): SmartAction[] {
  const out: SmartAction[] = [];
  const seen = new Set<string>();
  const add = (a: SmartAction) => {
    if (seen.has(a.url)) return;
    seen.add(a.url);
    out.push(a);
  };

  const emails = text.match(EMAIL) ?? [];
  for (const e of emails) add({ key: `m:${e}`, kind: 'mail', label: e, url: `mailto:${e}` });

  for (const raw of text.match(URL_RE) ?? []) {
    const clean = raw.replace(/[.,;:!?)]+$/, '');
    const url = clean.startsWith('http') ? clean : `https://${clean}`;
    let host = clean;
    try {
      host = new URL(url).host.replace(/^www\./, '');
    } catch {}
    add({ key: `u:${url}`, kind: 'link', label: host, url });
  }

  const withoutUrls = text.replace(URL_RE, ' ').replace(EMAIL, ' ');
  for (const raw of withoutUrls.match(PHONE) ?? []) {
    const digits = raw.replace(/[^\d+]/g, '');
    const count = digits.replace(/\D/g, '').length;
    if (count < 7 || count > 15) continue;
    // Skip things that look like dates/times (15.03.2027, 10:30-11:00).
    if (/^\d{1,2}[./]\d{1,2}[./]\d{2,4}$/.test(raw.trim())) continue;
    add({ key: `t:${digits}`, kind: 'call', label: raw.trim(), url: `tel:${digits}` });
  }
  return out.slice(0, 6);
}
