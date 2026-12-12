/**
 * نبضِ خبر v2 — Vercel Serverless Function (/api/translate)
 * Zero-cost on-demand Persian translation for English/international articles.
 * Uses public Google Translate GTX endpoint on the server (no CORS issues, no API key),
 * with 24h Vercel Edge Caching on GET requests.
 */

async function translateText(text) {
  if (!text || !text.trim()) return '';
  const trimmed = text.trim().slice(0, 1800);
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=fa&dt=t&q=${encodeURIComponent(trimmed)}`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; NabzKhabar/2.0)',
      },
    });
    if (!response.ok) throw new Error(`Translate HTTP ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data) || !Array.isArray(data[0])) {
      throw new Error('Unexpected translate payload');
    }
    return data[0].map((part) => (Array.isArray(part) ? part[0] : '')).join('').trim();
  } finally {
    clearTimeout(timeoutId);
  }
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    let title = '';
    let summary = '';

    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      title = body.title || '';
      summary = body.summary || '';
    } else {
      title = req.query?.title || '';
      summary = req.query?.summary || '';
    }

    if (!title && !summary) {
      return res.status(400).json({ ok: false, error: 'Missing title or summary' });
    }

    const [translatedTitle, translatedSummary] = await Promise.all([
      title ? translateText(title) : Promise.resolve(''),
      summary ? translateText(summary) : Promise.resolve(''),
    ]);

    res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=3600');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');

    return res.status(200).json({
      ok: true,
      title: translatedTitle,
      summary: translatedSummary,
    });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: 'Translation service temporarily unavailable',
    });
  }
}
