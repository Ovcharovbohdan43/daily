/**
 * Grant or revoke Pro by e-mail (admin only, uses your Supabase access token):
 *   SUPABASE_ACCESS_TOKEN=sbp_... npm run pro -- me@example.com 2027-12-31
 *   SUPABASE_ACCESS_TOKEN=sbp_... npm run pro -- me@example.com forever
 *   SUPABASE_ACCESS_TOKEN=sbp_... npm run pro -- me@example.com off
 * Later the App Store purchase will set the same column from the server.
 */
const PROJECT = 'pcrlfulofryrayvywbzl';

async function main() {
  const [email, until] = process.argv.slice(2);
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  if (!email || !until || !token) {
    console.log('Usage: SUPABASE_ACCESS_TOKEN=... npm run pro -- <email> <YYYY-MM-DD | forever | off>');
    process.exit(1);
  }
  const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
  const value = until === 'off' ? 'null' : until === 'forever' ? `'2999-12-31'::timestamptz` : `${q(`${until}T23:59:59`)}::timestamptz`;
  if (until !== 'off' && until !== 'forever' && !/^\d{4}-\d{2}-\d{2}$/.test(until)) throw new Error('Date must be YYYY-MM-DD');
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: `select public.set_pro(${q(email)}, ${value}) as result;` }),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${body}`);
  console.log(JSON.parse(body)[0]?.result === 'ok' ? `Done: ${email} ${until === 'off' ? 'is on the free plan' : `has Pro until ${until}`}` : `No account with e-mail ${email}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
