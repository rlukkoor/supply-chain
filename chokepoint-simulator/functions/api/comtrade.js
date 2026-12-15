// Cloudflare Pages Function: relays UN Comtrade's public preview API so the browser can use it.
// Comtrade does not send CORS headers, so the page cannot call it directly. Responses are cached for a day.
const ALLOWED = ['reporterCode', 'period', 'flowCode', 'cmdCode', 'partnerCode', 'includeDesc'];

export async function onRequestGet({ request }) {
  const url = new URL(request.url);
  const q = new URLSearchParams();
  for (const k of ALLOWED) if (url.searchParams.has(k)) q.set(k, url.searchParams.get(k));
  // Either a reporter (own reports) or a partner (mirror data: what others report trading with it) is required.
  const ok = (/^\d{1,4}$/.test(q.get('reporterCode') || '') || (!q.has('reporterCode') && /^\d{1,4}$/.test(q.get('partnerCode') || ''))) && /^\d{4}$/.test(q.get('period') || '')
    && /^(M|X)$/.test(q.get('flowCode') || 'M') && /^(TOTAL|\d{2,6})$/.test(q.get('cmdCode') || 'TOTAL');
  if (!ok) return json({ error: 'Bad request' }, 400);

  const target = 'https://comtradeapi.un.org/public/v1/preview/C/A/HS?' + q.toString();
  const cache = caches.default;
  const key = new Request(target);
  const hit = await cache.match(key);
  if (hit) return hit;

  let upstream;
  try {
    upstream = await fetch(target, { headers: { accept: 'application/json', 'user-agent': 'chokepoint-simulator' } });
  } catch (e) {
    return json({ error: 'Comtrade unreachable' }, 502);
  }
  const body = await upstream.text();
  const res = new Response(body, {
    status: upstream.status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': upstream.ok ? 'public, max-age=86400' : 'no-store' },
  });
  if (upstream.ok) await cache.put(key, res.clone());
  return res;
}

function json(obj, status) {
  return new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
}
