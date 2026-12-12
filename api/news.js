import crypto from 'node:crypto';

/**
 * نبضِ خبر — Vercel Serverless Function (/api/news)
 * Zero-dependency concurrent RSS aggregator with Persian normalization,
 * Jaccard/Token-Overlap deduplication, signal ranking, Jalali date formatting,
 * and Vercel Edge Caching (s-maxage=900, stale-while-revalidate=300).
 */

const CATEGORY_LABELS = {
  tech: 'تکنولوژی',
  sports: 'ورزشی',
  economy: 'اقتصادی',
  world: 'جهان و دانش',
};

const FEEDS = [
  // Official Persian & International RSS Feeds
  {
    name: 'زومیت',
    url: 'https://www.zoomit.ir/feed/',
    category: 'tech',
    priority: 10,
  },
  {
    name: 'دیجیاتو',
    url: 'https://digiato.com/feed',
    category: 'tech',
    priority: 9,
  },
  {
    name: 'ورزش۳',
    url: 'https://www.varzesh3.com/rss/all',
    category: 'sports',
    priority: 10,
  },
  {
    name: 'دنیای اقتصاد',
    url: 'https://donya-e-eqtesad.com/fa/feeds/',
    category: 'economy',
    priority: 10,
  },
  {
    name: 'ایسنا',
    url: 'https://www.isna.ir/rss',
    category: 'world',
    priority: 9,
  },
  {
    name: 'بی‌بی‌سی فارسی',
    url: 'https://feeds.bbci.co.uk/persian/rss.xml',
    category: 'world',
    priority: 10,
  },
  // Google News RSS (Topic & Persian Language Filtered)
  {
    name: 'گوگل نیوز فناوری',
    url: 'https://news.google.com/rss/search?q=%D9%81%D9%86%D8%A7%D9%88%D8%B1%DB%8C+OR+%D9%87%D9%88%D8%B4+%D9%85%D8%B5%D9%86%D9%88%D8%B9%DB%8C&hl=fa&gl=IR&ceid=IR:fa',
    category: 'tech',
    priority: 6,
    isGoogleNews: true,
  },
  {
    name: 'گوگل نیوز ورزش',
    url: 'https://news.google.com/rss/search?q=%D9%81%D9%88%D8%AA%D8%A8%D8%A7%D9%84+OR+%D9%88%D8%B1%D8%B2%D8%B4&hl=fa&gl=IR&ceid=IR:fa',
    category: 'sports',
    priority: 6,
    isGoogleNews: true,
  },
  {
    name: 'گوگل نیوز اقتصاد',
    url: 'https://news.google.com/rss/search?q=%D8%A7%D9%82%D8%AA%D8%B5%D8%A7%D8%AF+OR+%D8%A8%D9%88%D8%B1%D8%B3+OR+%D8%A8%D8%A7%D8%B2%D8%A7%D8%B1&hl=fa&gl=IR&ceid=IR:fa',
    category: 'economy',
    priority: 6,
    isGoogleNews: true,
  },
  {
    name: 'گوگل نیوز جهان',
    url: 'https://news.google.com/rss/search?q=%D8%AC%D9%87%D8%A7%D9%86+OR+%D8%AF%D8%A7%D9%86%D8%B4+OR+%D8%B9%D9%84%D9%85&hl=fa&gl=IR&ceid=IR:fa',
    category: 'world',
    priority: 6,
    isGoogleNews: true,
  },
];

const PERSIAN_STOPWORDS = new Set([
  'در', 'به', 'از', 'که', 'با', 'برای', 'این', 'آن', 'است', 'شد', 'شده', 'می',
  'های', 'را', 'تا', 'بر', 'و', 'یک', 'هم', 'اما', 'یا', 'اگر', 'پس', 'پیش',
  'بعد', 'روی', 'زیر', 'بین', 'خود', 'شود', 'کرد', 'کرده', 'دارد', 'دارند',
  'بود', 'باشند', 'باشد', 'نیز', 'هایش', 'ها', 'ای', 'اند', 'هست', 'نیست',
  'چرا', 'چگونه', 'کدام', 'چه', 'همه', 'هر', 'هیچ', 'فقط', 'تنها', 'بسیار',
  'جدید', 'گزارش', 'خبر', 'فوری', 'ببینید', 'بخوانید', 'عکس', 'فیلم', 'ویدیو',
]);

const TOPIC_KEYWORDS = {
  tech: ['هوش مصنوعی', 'اپل', 'گوگل', 'مایکروسافت', 'موبایل', 'تراشه', 'سایبری', 'استارتاپ', 'نرم‌افزار', 'اینترنت', 'سامسونگ', 'تسلا'],
  sports: ['فوتبال', 'لیگ برتر', 'تیم ملی', 'پرسپولیس', 'استقلال', 'لیگ قهرمانان', 'والیبال', 'کشتی', 'المپیک', 'نقل‌وانتقالات'],
  economy: ['بورس', 'تورم', 'طلا', 'دلار', 'بانک مرکزی', 'نفت', 'صادرات', 'ارز دیجیتال', 'مسکن', 'خودرو', 'تجارت'],
  world: ['دیپلماسی', 'انرژی', 'اقلیم', 'فضا', 'ناسا', 'سلامت', 'دانشگاه', 'پژوهش', 'اروپا', 'آسیا', 'اقتصاد جهانی'],
};

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

function toPersianDigits(input) {
  return String(input).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Accurate Gregorian to Jalali (Solar Hijri) conversion in Asia/Tehran (+03:30)
 */
function toTehranDateParts(timestampMs) {
  // Shift timestamp to Tehran time (UTC+3:30 = 210 minutes)
  const tehranMs = timestampMs + 210 * 60 * 1000;
  const d = new Date(tehranMs);
  const gy = d.getUTCFullYear();
  const gm = d.getUTCMonth() + 1;
  const gd = d.getUTCDate();
  const hh = d.getUTCHours();
  const mm = d.getUTCMinutes();

  const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let jy = gy <= 1600 ? 0 : 979;
  let gy2 = gy <= 1600 ? gy - 621 : gy - 1600;
  const gyNext = gm > 2 ? gy2 + 1 : gy2;
  let days =
    365 * gy2 +
    Math.floor((gyNext + 3) / 4) -
    Math.floor((gyNext + 99) / 100) +
    Math.floor((gyNext + 399) / 400) -
    80 +
    gd +
    g_d_m[gm - 1];
  jy += 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    jy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  const jm = days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
  const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);

  return {
    jalaliDate: toPersianDigits(`${jy}/${pad2(jm)}/${pad2(jd)}`),
    time: toPersianDigits(`${pad2(hh)}:${pad2(mm)}`),
  };
}

function formatRelativeTime(timestampMs, nowMs) {
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 60) return 'لحظاتی پیش';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${toPersianDigits(diffMin)} دقیقه پیش`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${toPersianDigits(diffHour)} ساعت پیش`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${toPersianDigits(diffDay)} روز پیش`;
  return `${toPersianDigits(Math.floor(diffDay / 7))} هفته پیش`;
}

function estimateReadTime(title, summary) {
  const words = `${title} ${summary}`.trim().split(/\s+/).filter(Boolean).length;
  // News summaries represent ~25% of full article; clamp between 2 and 7 minutes
  const mins = Math.max(2, Math.min(7, Math.round((words * 4) / 190) || 2));
  return `${toPersianDigits(mins)} دقیقه`;
}

function decodeHtmlEntities(str = '') {
  if (!str) return '';
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&zwnj;/gi, '\u200c')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      try {
        return String.fromCodePoint(parseInt(hex, 16));
      } catch {
        return '';
      }
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      try {
        return String.fromCodePoint(parseInt(dec, 10));
      } catch {
        return '';
      }
    });
}

function stripHtml(html = '') {
  return decodeHtmlEntities(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanSummary(rawText, title) {
  let text = stripHtml(rawText);
  if (!text || text.length < 20) {
    return `${title}. برای مطالعه جزئیات کامل، آمار و تحلیل این خبر می‌توانید به گزارش اصلی مراجعه کنید.`;
  }
  // Remove redundant "ادامه مطلب" or trailing boilerplate
  text = text
    .replace(/(ادامه مطلب|بیشتر بخوانید|منبع:|انتهای پیام).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length > 340) {
    const cut = text.slice(0, 340);
    const lastSpace = cut.lastIndexOf(' ');
    text = `${cut.slice(0, lastSpace > 200 ? lastSpace : 340)}…`;
  }
  return text;
}

function extractTagValue(block, tagName) {
  const regex = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = block.match(regex);
  return match ? match[1].trim() : '';
}

function extractImageFromBlock(block, rawDescription) {
  // 1. media:content or media:thumbnail
  const mediaMatch =
    block.match(/<media:(?:content|thumbnail)[^>]+url=["']([^"']+)["']/i) ||
    block.match(/<enclosure[^>]+url=["']([^"']+)["'][^>]*type=["']image\//i) ||
    block.match(/<enclosure[^>]+type=["']image\/[^"']+["'][^>]+url=["']([^"']+)["']/i);
  if (mediaMatch && mediaMatch[1] && mediaMatch[1].startsWith('http')) {
    return decodeHtmlEntities(mediaMatch[1]);
  }
  // 2. <img src="..."> inside description or content:encoded
  const decodedDesc = decodeHtmlEntities(rawDescription || '');
  const imgMatch = decodedDesc.match(/<img[^>]+src=["']([^"']+)["']/i);
  if (imgMatch && imgMatch[1] && imgMatch[1].startsWith('http')) {
    return imgMatch[1];
  }
  return null;
}

function parseRssItems(xml, feed) {
  const items = [];
  const itemBlocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) || xml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];

  for (const block of itemBlocks.slice(0, 18)) {
    let rawTitle = stripHtml(extractTagValue(block, 'title'));
    let sourceName = feed.name;

    // Google News titles often end with " - SourceName"
    if (feed.isGoogleNews && rawTitle.includes(' - ')) {
      const parts = rawTitle.split(' - ');
      const extractedSource = parts.pop()?.trim();
      if (extractedSource && extractedSource.length < 40) {
        sourceName = extractedSource;
        rawTitle = parts.join(' - ').trim();
      }
    }

    if (!rawTitle || rawTitle.length < 8) continue;

    let link = extractTagValue(block, 'link');
    if (!link) {
      const atomLink = block.match(/<link[^>]+href=["']([^"']+)["']/i);
      link = atomLink ? atomLink[1] : '';
    }
    link = decodeHtmlEntities(link).trim();
    if (!link || !link.startsWith('http')) continue;

    const rawDesc =
      extractTagValue(block, 'content:encoded') ||
      extractTagValue(block, 'description') ||
      extractTagValue(block, 'summary');

    const pubDateRaw =
      extractTagValue(block, 'pubDate') ||
      extractTagValue(block, 'published') ||
      extractTagValue(block, 'updated') ||
      extractTagValue(block, 'dc:date');

    let timestamp = Date.parse(pubDateRaw);
    if (Number.isNaN(timestamp) || timestamp > Date.now() + 600000) {
      timestamp = Date.now() - Math.floor(Math.random() * 1800000);
    }

    const image = extractImageFromBlock(block, rawDesc);
    const summary = cleanSummary(rawDesc, rawTitle);

    // Extract RSS categories if present
    const catMatches = [...block.matchAll(/<category[^>]*>([\s\S]*?)<\/category>/gi)]
      .map((m) => stripHtml(m[1]))
      .filter((t) => t && t.length > 1 && t.length < 28);

    items.push({
      title: rawTitle,
      summary,
      url: link,
      source: sourceName,
      category: feed.category,
      priority: feed.priority,
      timestamp,
      image,
      rssTags: catMatches.slice(0, 3),
    });
  }

  return items;
}

/**
 * Persian Text Normalization & Tokenization for Deduplication
 */
function normalizePersian(text) {
  return text
    .toLowerCase()
    .replace(/[\u200c\u200b\u064b-\u065f\u0670]/g, ' ') // ZWNJ & diacritics
    .replace(/[يی]/g, 'ی')
    .replace(/[كک]/g, 'ک')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[^\u0600-\u06FFa-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeTitle(title) {
  const norm = normalizePersian(title);
  const tokens = norm
    .split(' ')
    .filter((w) => w.length >= 2 && !PERSIAN_STOPWORDS.has(w));
  return new Set(tokens);
}

function computeSimilarity(setA, setB) {
  if (!setA.size || !setB.size) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  const jaccard = union > 0 ? intersection / union : 0;
  const minSize = Math.min(setA.size, setB.size);
  const containment = minSize > 0 ? intersection / minSize : 0;

  // Merge if Jaccard >= 0.42 OR strong subset overlap (>=3 shared words & >=60% containment)
  return Math.max(jaccard, intersection >= 3 && containment >= 0.6 ? containment * 0.85 : 0);
}

function extractTags(title, summary, category, rssTags = []) {
  const tags = new Set();
  for (const t of rssTags) {
    if (tags.size < 3) tags.add(t);
  }
  const combined = normalizePersian(`${title} ${summary}`);
  const pool = TOPIC_KEYWORDS[category] || [];
  for (const kw of pool) {
    if (combined.includes(normalizePersian(kw))) {
      tags.add(kw);
      if (tags.size >= 4) break;
    }
  }
  if (tags.size === 0) {
    tags.add(CATEGORY_LABELS[category] || 'اخبار روز');
  }
  return Array.from(tags).slice(0, 4);
}

function makeId(url) {
  return crypto.createHash('sha256').update(url).digest('hex').slice(0, 14);
}

function deduplicateAndRank(rawItems, nowMs) {
  // Sort raw items by quality (priority + image + summary length) before clustering
  const sorted = [...rawItems].sort((a, b) => {
    const scoreA = a.priority * 10 + (a.image ? 15 : 0) + Math.min(a.summary.length, 300) / 20;
    const scoreB = b.priority * 10 + (b.image ? 15 : 0) + Math.min(b.summary.length, 300) / 20;
    return scoreB - scoreA;
  });

  const clusters = [];

  for (const item of sorted) {
    const tokens = tokenizeTitle(item.title);
    let matchedCluster = null;

    for (const cluster of clusters) {
      // Exact URL match or high title similarity
      if (cluster.primary.url === item.url || computeSimilarity(cluster.tokens, tokens) >= 0.42) {
        matchedCluster = cluster;
        break;
      }
    }

    if (matchedCluster) {
      matchedCluster.sources.add(item.source);
      // Keep the freshest timestamp for breaking relevance
      if (item.timestamp > matchedCluster.latestTimestamp) {
        matchedCluster.latestTimestamp = item.timestamp;
      }
      // Fill missing image if duplicate has one
      if (!matchedCluster.primary.image && item.image) {
        matchedCluster.primary.image = item.image;
      }
      // Upgrade summary if significantly richer
      if (item.summary.length > matchedCluster.primary.summary.length + 60) {
        matchedCluster.primary.summary = item.summary;
      }
      for (const t of item.rssTags) {
        matchedCluster.tags.add(t);
      }
    } else {
      clusters.push({
        primary: item,
        tokens,
        sources: new Set([item.source]),
        latestTimestamp: item.timestamp,
        tags: new Set(item.rssTags),
      });
    }
  }

  const unified = clusters.map((cluster) => {
    const p = cluster.primary;
    const relatedSourcesCount = cluster.sources.size;
    const ageMs = Math.max(0, nowMs - cluster.latestTimestamp);
    const isBreaking = ageMs <= 60 * 60 * 1000 || relatedSourcesCount >= 3;
    const { jalaliDate, time } = toTehranDateParts(cluster.latestTimestamp);
    const tags = extractTags(p.title, p.summary, p.category, Array.from(cluster.tags));

    // Signal Ranking Score (zero AI cost): recency + multi-source boost + richness
    const ageHours = ageMs / (1000 * 60 * 60);
    const recencyScore = 100 / Math.pow(ageHours + 1.5, 0.85);
    const coverageBoost = (relatedSourcesCount - 1) * 28;
    const breakingBoost = isBreaking ? 14 : 0;
    const mediaBoost = p.image ? 8 : 0;
    const signalScore = recencyScore + coverageBoost + breakingBoost + mediaBoost;

    return {
      id: makeId(p.url),
      title: p.title,
      summary: p.summary,
      url: p.url,
      source: p.source,
      category: p.category,
      categoryLabel: CATEGORY_LABELS[p.category] || 'جهان و دانش',
      timestamp: cluster.latestTimestamp,
      jalaliDate,
      time,
      relativeTime: formatRelativeTime(cluster.latestTimestamp, nowMs),
      readTime: estimateReadTime(p.title, p.summary),
      relatedSourcesCount,
      isBreaking,
      tags,
      image: p.image || null,
      _signalScore: signalScore,
    };
  });

  // Sort by Signal Score descending, then strip internal _signalScore
  unified.sort((a, b) => b._signalScore - a._signalScore);
  return unified.slice(0, 60).map(({ _signalScore, ...cleanItem }) => cleanItem);
}

async function fetchSingleFeed(feed) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5500);
  try {
    const response = await fetch(feed.url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'NabzKhabar/1.0 (+https://vercel.app; RSS Reader)',
        Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
      },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const xml = await response.text();
    return parseRssItems(xml, feed);
  } finally {
    clearTimeout(timeoutId);
  }
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const nowMs = Date.now();
  const results = await Promise.allSettled(FEEDS.map((feed) => fetchSingleFeed(feed)));

  const rawItems = [];
  let sourcesOk = 0;

  for (const resItem of results) {
    if (resItem.status === 'fulfilled' && Array.isArray(resItem.value) && resItem.value.length > 0) {
      sourcesOk++;
      rawItems.push(...resItem.value);
    }
  }

  const articles = deduplicateAndRank(rawItems, nowMs);
  const { jalaliDate, time } = toTehranDateParts(nowMs);

  // Vercel Edge Caching: 15 min fresh + 5 min stale-while-revalidate
  res.setHeader('Cache-Control', 's-maxage=900, stale-while-revalidate=300');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  return res.status(200).json({
    ok: articles.length > 0,
    updatedAt: nowMs,
    updatedJalali: jalaliDate,
    updatedTime: time,
    meta: {
      sourcesOk,
      sourcesTotal: FEEDS.length,
      totalArticles: articles.length,
    },
    articles,
  });
}
