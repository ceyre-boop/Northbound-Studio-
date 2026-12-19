/* scripts/dev.ts — local dev server: static files + /api/<name> -> api/<name>.ts POST.
 *
 *   bun scripts/dev.ts [port]      (default 8097)
 *
 * DRY MODE (STRIPE_SECRET_KEY not set): fake env values for this process only,
 * Stripe and Resend are faked, nothing is charged or sent. RDAP lookups go to
 * the real network. No .env file is read and no real key is printed. */
import { existsSync, statSync } from 'node:fs';
import { join, normalize, extname, resolve, sep } from 'node:path';

const ROOT = resolve(join(import.meta.dir, '..'));
const port = Number(process.argv[2] ?? 8097) || 8097;
const dry = !process.env.STRIPE_SECRET_KEY;
const rand = () => Math.random().toString(36).slice(2, 12);

if (dry) {
  process.env.STRIPE_SECRET_KEY = 'sk_test_dev_fake';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_dev_fake';
  process.env.RESEND_API_KEY = 're_dev_fake';
  process.env.QUOTE_TO = 'studio@localhost.test';
  const real = globalThis.fetch.bind(globalThis);
  // @ts-expect-error — wrapper, not the full fetch signature
  globalThis.fetch = async (input: unknown, init?: { body?: unknown }) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
    if (url.startsWith('https://api.stripe.com/')) {
      // Like Stripe: the payer lands on the session's own success page, here on localhost.
      const id = `cs_dev_${rand()}`;
      const success = new URLSearchParams(String(init?.body ?? '')).get('success_url');
      let next = `/order-paid.html?session_id=${id}`;
      try {
        if (success) { const u = new URL(success.replace('{CHECKOUT_SESSION_ID}', id)); next = u.pathname + u.search; }
      } catch { /* keep the default */ }
      return Response.json({ id, url: next });
    }
    if (url.startsWith('https://api.resend.com/')) {
      try {
        const e = JSON.parse(String(init?.body ?? '{}')) as { to?: string[]; subject?: string };
        console.log(`[dry resend] to=${(e.to ?? []).join(',')} subject=${e.subject ?? ''}`);
      } catch { /* ignore */ }
      return Response.json({ id: `dev_${rand()}` });
    }
    return real(input as RequestInfo, init as RequestInit);
  };
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml', '.glb': 'model/gltf-binary', '.mp4': 'video/mp4', '.webm': 'video/webm',
};

Bun.serve({
  port,
  async fetch(req) {
    const url = new URL(req.url);
    let path: string;
    try { path = decodeURIComponent(url.pathname); } catch { return new Response('Bad request', { status: 400 }); }
    if (path.includes('\0')) return new Response('Bad request', { status: 400 });

    const api = /^\/api\/([a-z0-9-]+)\/?$/.exec(path);
    if (api) {
      const file = join(ROOT, 'api', `${api[1]}.ts`);
      if (!existsSync(file)) return new Response('Not found', { status: 404 });
      const mod = await import(`${file}?t=${Date.now()}`);
      if (req.method !== 'POST' || typeof mod.POST !== 'function') {
        return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } });
      }
      try { return await mod.POST(req); } catch (err) {
        console.error('[dev] handler threw', err instanceof Error ? err.message : err);
        return Response.json({ ok: false, error: 'handler error' }, { status: 500 });
      }
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
    let full = resolve(join(ROOT, normalize(path)));
    if (full !== ROOT && !full.startsWith(ROOT + sep)) return new Response('Forbidden', { status: 403 });
    if (existsSync(full) && statSync(full).isDirectory()) full = join(full, 'index.html');
    if (!existsSync(full) && existsSync(`${full}.html`)) full += '.html'; // /desk, /free: vercel.json's short addresses
    if (!existsSync(full) || !statSync(full).isFile()) return new Response('Not found', { status: 404 });
    return new Response(Bun.file(full), { headers: { 'Content-Type': TYPES[extname(full).toLowerCase()] ?? 'application/octet-stream' } });
  },
});

if (dry) console.log('\n*** DRY MODE: nothing is charged or sent. Stripe and email are faked. ***\n');
console.log(`dev server: http://localhost:${port}`);
