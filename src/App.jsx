const inflightMap = new Map();

function corsHeaders(origin = '*') {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Expose-Headers': 'Retry-After',
  };
}

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(),
      ...extraHeaders,
    },
  });
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function handleEarnings(request, env, ctx) {
  const url = new URL(request.url);
  const from = url.searchParams.get('from') || '';
  const to = url.searchParams.get('to') || '';
  const symbol = (url.searchParams.get('symbol') || '').toUpperCase().trim();

  if (!from || !to) {
    return jsonResponse({ error: 'from and to query params are required' }, 400);
  }

  const cache = caches.default;
  const cacheUrl = new URL(`https://cache.sp500-earnings.local/earnings?from=${from}&to=${to}&symbol=${symbol}`);
  const cacheReq = new Request(cacheUrl.toString(), { method: 'GET' });

  const cached = await cache.match(cacheReq);
  if (cached) {
    const cloned = new Response(cached.body, cached);
    Object.entries(corsHeaders()).forEach(([k, v]) => cloned.headers.set(k, v));
    cloned.headers.set('X-Cache', 'HIT');
    return cloned;
  }

  const coalesceKey = cacheUrl.toString();
  if (!inflightMap.has(coalesceKey)) {
    const promise = (async () => {
      try {
        const fhUrl = new URL('https://finnhub.io/api/v1/calendar/earnings');
        fhUrl.searchParams.set('from', from);
        fhUrl.searchParams.set('to', to);
        if (symbol) fhUrl.searchParams.set('symbol', symbol);
        fhUrl.searchParams.set('token', env.FINNHUB_API_KEY);

        const upstream = await fetch(fhUrl.toString());
        if (upstream.status === 429) {
          const retryAfter = upstream.headers.get('Retry-After') || '45';
          return {
            status: 200,
            payload: { earningsCalendar: [], rateLimited: true, retryAfterSec: Number(retryAfter) || 45 },
            retryAfter,
            cacheable: false,
          };
        }

        if (!upstream.ok) {
          return {
            status: upstream.status,
            payload: { error: `Upstream earnings error (${upstream.status})` },
            cacheable: false,
          };
        }

        const data = await upstream.json();
        return {
          status: 200,
          payload: { earningsCalendar: Array.isArray(data?.earningsCalendar) ? data.earningsCalendar : [] },
          cacheable: true,
        };
      } finally {
        inflightMap.delete(coalesceKey);
      }
    })();

    inflightMap.set(coalesceKey, promise);
  }

  const result = await inflightMap.get(coalesceKey);
  const extraHeaders = result.retryAfter ? { 'Retry-After': result.retryAfter, 'X-Cache': 'MISS' } : { 'X-Cache': 'MISS' };
  const res = jsonResponse(result.payload, result.status, extraHeaders);

  if (result.cacheable && result.status === 200) {
    const toCache = res.clone();
    toCache.headers.set('Cache-Control', 'public, max-age=1800'); // 30분 캐시
    ctx.waitUntil(cache.put(cacheReq, toCache));
  }

  return res;
}

async function handleSummary(request, env, ctx) {
  const body = await request.json().catch(() => ({}));
  const prompt = String(body?.prompt || '').trim();
  const forceRefresh = Boolean(body?.forceRefresh);
  const rawKey = String(body?.cacheKey || '') || (await sha256Hex(prompt));
  const preferredModels = Array.isArray(body?.preferredModels) && body.preferredModels.length > 0
    ? body.preferredModels
    : ['gemini-3.1-flash-lite-preview', 'gemini-3-flash-preview'];

  const modelsToTry = Array.from(new Set([...preferredModels, 'gemini-2.5-flash']));

  if (!prompt) {
    return jsonResponse({ error: 'prompt is required' }, 400);
  }

  const cache = caches.default;
  const keyHash = await sha256Hex(rawKey);
  const cacheReq = new Request(`https://cache.sp500-earnings.local/summary/${keyHash}`, { method: 'GET' });

  if (!forceRefresh) {
    const cached = await cache.match(cacheReq);
    if (cached) {
      const cloned = new Response(cached.body, cached);
      Object.entries(corsHeaders()).forEach(([k, v]) => cloned.headers.set(k, v));
      cloned.headers.set('X-Cache', 'HIT');
      return cloned;
    }
  }

  const coalesceKey = `summary:${keyHash}:${forceRefresh ? '1' : '0'}`;
  if (!inflightMap.has(coalesceKey)) {
    const promise = (async () => {
      try {
        let lastRetryAfter = 60;
        let lastErr = 'All Gemini models failed';

        for (const model of modelsToTry) {
          const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;

          const gRes = await fetch(apiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: { temperature: 0.3, maxOutputTokens: 1200 },
            }),
          });

          if (gRes.status === 429) {
            lastRetryAfter = Number(gRes.headers.get('Retry-After')) || 60;
            lastErr = `Rate limited on ${model}`;
            continue; // 다음 모델로 즉시 폴백
          }

          if (!gRes.ok) {
            const errJson = await gRes.json().catch(() => ({}));
            lastErr = errJson?.error?.message || `Gemini error (${gRes.status})`;
            continue;
          }

          const gData = await gRes.json();
          const text = gData?.candidates?.[0]?.content?.parts
            ?.map((p) => p.text || '')
            .join('')
            .trim();

          if (text) {
            return { status: 200, payload: { text, model }, cacheable: true };
          }
        }

        return {
          status: 429,
          payload: { error: lastErr, retryAfterSec: lastRetryAfter },
          retryAfter: String(lastRetryAfter),
          cacheable: false,
        };
      } finally {
        inflightMap.delete(coalesceKey);
      }
    })();

    inflightMap.set(coalesceKey, promise);
  }

  const result = await inflightMap.get(coalesceKey);
  const extraHeaders = result.retryAfter ? { 'Retry-After': result.retryAfter, 'X-Cache': 'MISS' } : { 'X-Cache': 'MISS' };
  const res = jsonResponse(result.payload, result.status, extraHeaders);

  if (result.cacheable && result.status === 200) {
    const toCache = res.clone();
    toCache.headers.set('Cache-Control', 'public, max-age=86400'); // 24시간 캐시
    ctx.waitUntil(cache.put(cacheReq, toCache));
  }

  return res;
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/earnings') {
      return handleEarnings(request, env, ctx);
    }
    if (request.method === 'POST' && url.pathname === '/summary') {
      return handleSummary(request, env, ctx);
    }

    return jsonResponse({ error: 'Not Found' }, 404);
  },
};
