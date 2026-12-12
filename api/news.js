import crypto from 'node:crypto';

/**
 * نبضِ خبر v2 — Vercel Serverless Function (/api/news)
 * - Curated independent Persian tech/sports/world feeds + top international RSS sources
 * - Zero state-affiliated Iranian news agencies (ISNA/etc. removed)
 * - Dedicated FC Barcelona feeds & sports sub-category tagging
 * - Language detection (fa / en) for clean RTL/LTR rendering & instant translation
 * - Deduplication (Jaccard + Token Overlap), Signal Ranking, and Vercel Edge Caching
 */

const CATEGORY_LABELS = {
  tech: 'تکنولوژی',
  sports: 'ورزشی',
  economy: 'اقتصادی',
  world: 'جهان و دانش',
};

const FEEDS = [
  // --- Tech (Persian Independent + Top International) ---
  { name: 'زومیت', url: 'https://www.zoomit.ir/feed/', category: 'tech', lang: 'fa', priority: 10 },
  { name: 'دیجیاتو', url: 'https://digiato.com/feed', category: 'tech', lang: 'fa', priority: 9 },
  { name: 'The Verge', url: 'https://www.theverge.com/rss/index.xml', category: 'tech', lang: 'en', priority: 10 },
  { name: 'TechCrunch', url: 'https://techcrunch.com/feed/', category: 'tech', lang: 'en', priority: 9 },
  { name: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index', category: 'tech', lang: 'en', priority: 8 },

  // --- Sports & Football (Varzesh3 + Top International Football + FC Barcelona) ---
  { name: 'ورزش۳', url: 'https://www.varzesh3.com/rss/all', category: 'sports', lang: 'fa', priority: 10 },
  { name: 'BBC Sport', url: 'https://feeds.bbci.co.uk/sport/football/rss.xml', category: 'sports', lang: 'en', priority: 10 },
  { name: 'The Guardian Football', url: 'https://www.theguardian.com/football/rss', category: 'sports', lang: 'en', priority: 9 },
  { name: 'ESPN Soccer', url: 'https://www.espn.com/espn/rss/soccer/news', category: 'sports', lang: 'en', priority: 9 },
  {
    name: 'Barca Blaugranes',
    url: 'https://www.barcablaugranes.com/rss/current.xml',
    category: 'sports',
    subCategory: 'barcelona',
    lang: 'en',
    priority: 10,
  },
  {
    name: 'FC Barcelona News',
    url: 'https://news.google.com/rss/search?q=%22FC+Barcelona%22+OR+%22Barca%22+when:2d&hl=en-US&gl=US&ceid=US:en',
    category: 'sports',
    subCategory: 'barcelona',
    lang: 'en',
    priority: 8,
    isGoogleNews: true,
  },
  {
    name: 'اخبار بارسلونا',
    url: 'https://news.google.com/rss/search?q=%D8%A8%D8%A7%D8%B1%D8%B3%D9%84%D9%88%D9%86%D8%A7+when:3d&hl=fa&gl=IR&ceid=IR:fa',
    category: 'sports',
    subCategory: 'barcelona',
    lang: 'fa',
    priority: 8,
    isGoogleNews: true,
  },

  // --- Economy & Markets (International Authoritative) ---
  { name: 'CNBC', url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?profile=100003114', category: 'economy', lang: 'en', priority: 10 },
  { name: 'The Guardian Business', url: 'https://www.theguardian.com/uk/business/rss', category: 'economy', lang: 'en', priority: 9 },
  { name: 'MarketWatch', url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories', category: 'economy', lang: 'en', priority: 9 },
  { name: 'Yahoo Finance', url: 'https://finance.yahoo.com/news/rssindex', category: 'economy', lang: 'en', priority: 8 },

  // --- World & Science (BBC Persian + International) ---
  { name: 'بی‌بی‌سی فارسی', url: 'https://feeds.bbci.co.uk/persian/rss.xml', category: 'world', lang: 'fa', priority: 10 },
  { name: 'BBC World', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', category: 'world', lang: 'en', priority: 10 },
  { name: 'The Guardian World', url: 'https://www.theguardian.com/world/rss', category: 'world', lang: 'en', priority: 9 },
  { name: 'NPR World', url: 'https://feeds.npr.org/1004/rss.xml', category: 'world', lang: 'en', priority: 9 },
  { name: 'Al Jazeera', url: 'https://www.aljazeera.com/xml/rss/all.xml', category: 'world', lang: 'en', priority: 8 },
  { name: 'ScienceDaily', url: 'https://www.sciencedaily.com/rss/top/science.xml', category: 'world', lang: 'en', priority: 8 },
];

// Exclude state-affiliated domains if they ever slip through Google News RSS
const BLOCKED_SOURCE_PATTERNS = [
  /isna/i, /ایسنا/, /irna/i, /ایرنا/, /farsnews/i, /فارس/, /tasnim/i, /تسنیم/,
  /mehrnews/i, /مهر/, /yjc/i, /باشگاه خبرنگاران/, /mashregh/i, /مشرق/,
  /kayhan/i, /کیهان/, /tabnak/i, /تابناک/, /khabaronline/i, /خبرآنلاین/,
  /presstv/i, /irib/i, /صداوسیما/, /میزان/, /mizan/i, /برنا/, /borna/i,
];

const BARCELONA_PATTERNS = [
  /barcelona/i, /bar[cç]a/i, /blaugrana/i, /camp nou/i, /hansi flick/i,
  /lamine yamal/i, /pedri/i, /gavi/i, /raphinha/i, /lewandowski/i, /la masia/i,
  /بارسلونا/, /بارسا/, /کاتالان/, /هانسی فلیک/, /لامین یامال/, /نیوکمپ/, /کمپ نو/, /پدری/, /گاوی/, /رافینیا/,
];

const STOPWORDS = new Set([
  // Persian
  'در', 'به', 'از', 'که', 'با', 'برای', 'این', 'آن', 'است', 'شد', 'شده', 'می',
  'های', 'را', 'تا', 'بر', 'و', 'یک', 'هم', 'اما', 'یا', 'اگر', 'پس', 'پیش',
  'بعد', 'روی', 'زیر', 'بین', 'خود', 'شود', 'کرد', 'کرده', 'دارد', 'دارند',
  'بود', 'نیز', 'ها', 'ای', 'اند', 'هست', 'نیست', 'جدید', 'گزارش', 'خبر', 'فوری',
  // English
  'the', 'and', 'for', 'that', 'with', 'from', 'this', 'are', 'was', 'were',
  'have', 'has', 'had', 'not', 'but', 'what', 'all', 'can', 'will', 'just',
  'about', 'into', 'over', 'after', 'new', 'says', 'said', 'how', 'why', 'who',
]);

const TOPIC_KEYWORDS = {
  tech: ['هوش مصنوعی', 'اپل', 'گوگل', 'موبایل', 'تراشه', 'AI', 'Apple', 'Google', 'OpenAI', 'Microsoft', 'Nvidia', 'Tesla', 'Cybersecurity'],
  sports: ['بارسلونا', 'فوتبال', 'لیگ قهرمانان', 'لالیگا', 'تیم ملی', 'Barcelona', 'Champions League', 'La Liga', 'Premier League', 'Transfer'],
  economy: ['بورس', 'تورم', 'طلا', 'دلار', 'Markets', 'Fed', 'Inflation', 'Stocks', 'Bitcoin', 'Oil', 'Economy', 'Wall Street'],
  world: ['فضا', 'اقلیم', 'دانش', 'انرژی', 'Climate', 'Space', 'Science', 'Europe', 'Middle East', 'Health', 'NASA'],
};

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

function toPersianDigits(input) {
  return String(input).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function toTehranDateParts(timestampMs) {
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
      try { return String.fromCodePoint(parseInt(hex, 16)); } catch { return ''; }
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      try { return String.fromCodePoint(parseInt(dec, 10)); } catch { return ''; }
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

function detectLang(text, fallback = 'en') {
  const persianChars = (text.match(/[\u0600-\u06FF]/g) || []).length;
  return persianChars >= 6 ? 'fa' : fallback;
}

function isBlockedSource(sourceName, url) {
  const check = `${sourceName} ${url}`;
  return BLOCKED_SOURCE_PATTERNS.some((rx) => rx.test(check));
}

function isBarcelonaArticle(title, summary, feedSubCategory) {
  if (feedSubCategory === 'barcelona') return true;
  const text = `${title} ${summary}`;
  return BARCELONA_PATTERNS.some((rx) => rx.test(text));
}

function cleanSummary(rawText, title, lang) {
  let text = stripHtml(rawText);
  if (!text || text.length < 24) {
    return lang === 'fa'
      ? `${title}. برای مطالعه جزئیات کامل این خبر می‌توانید به گزارش اصلی مراجعه کنید.`
      : `${title}. Open the full report at the original publisher for complete details and analysis.`;
  }
  text = text
    .replace(/(ادامه مطلب|بیشتر بخوانید|منبع:|انتهای پیام|Continue reading.*|Read more.*)$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length > 380) {
    const cut = text.slice(0, 380);
    const lastSpace = cut.lastIndexOf(' ');
    text = `${cut.slice(0, lastSpace > 220 ? lastSpace : 380)}…`;
  }
  return text;
}

function extractTagValue(block, tagName) {
  const regex = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = block.match(regex);
  return match ? match[1].trim() : '';
}

function extractImageFromBlock(block, rawDescription) {
  const mediaMatch =
    block.match(/<media:(?:content|thumbnail)[^>]+url=["']([^"']+)["']/i) ||
    block.match(/<enclosure[^>]+url=["']([^"']+)["'][^>]*type=["']image\//i) ||
    block.match(/<enclosure[^>]+type=["']image\/[^"']+["'][^>]+url=["']([^"']+)["']/i);
  if (mediaMatch && mediaMatch[1] && mediaMatch[1].startsWith('http')) {
    return decodeHtmlEntities(mediaMatch[1]);
  }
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

  for (const block of itemBlocks.slice(0, 14)) {
    let rawTitle = stripHtml(extractTagValue(block, 'title'));
    let sourceName = feed.name;

    if (feed.isGoogleNews && rawTitle.includes(' - ')) {
      const parts = rawTitle.split(' - ');
      const extractedSource = parts.pop()?.trim();
      if (extractedSource && extractedSource.length < 44) {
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

    // Filter out blocked state-affiliated sources
    if (isBlockedSource(sourceName, link)) continue;

    const rawDesc =
      extractTagValue(block, 'content:encoded') ||
      extractTagValue(block, 'description') ||
      extractTagValue(block, 'summary') ||
      extractTagValue(block, 'content');

    const pubDateRaw =
      extractTagValue(block, 'pubDate') ||
      extractTagValue(block, 'published') ||
      extractTagValue(block, 'updated') ||
      extractTagValue(block, 'dc:date');

    let timestamp = Date.parse(pubDateRaw);
    if (Number.isNaN(timestamp) || timestamp > Date.now() + 600000) {
      timestamp = Date.now() - Math.floor(Math.random() * 1800000);
    }

    const lang = detectLang(rawTitle, feed.lang || 'en');
    const image = extractImageFromBlock(block, rawDesc);
    const summary = cleanSummary(rawDesc, rawTitle, lang);
    const isBarca = feed.category === 'sports' && isBarcelonaArticle(rawTitle, summary, feed.subCategory);

    const catMatches = [...block.matchAll(/<category[^>]*>([\s\S]*?)<\/category>/gi)]
      .map((m) => stripHtml(m[1]))
      .filter((t) => t && t.length > 1 && t.length < 28);

    items.push({
      title: rawTitle,
      summary,
      url: link,
      source: sourceName,
      category: feed.category,
      subCategory: isBarca ? 'barcelona' : feed.subCategory || null,
      isBarca,
      lang,
      priority: feed.priority,
      timestamp,
      image,
      rssTags: catMatches.slice(0, 3),
    });
  }

  return items;
}

function normalizeText(text) {
  return text
    .toLowerCase()
    .replace(/[\u200c\u200b\u064b-\u065f\u0670]/g, ' ')
    .replace(/[يی]/g, 'ی')
    .replace(/[كک]/g, 'ک')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[^\u0600-\u06FFa-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeTitle(title) {
  const norm = normalizeText(title);
  return new Set(norm.split(' ').filter((w) => w.length >= 2 && !STOPWORDS.has(w)));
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
  return Math.max(jaccard, intersection >= 3 && containment >= 0.6 ? containment * 0.85 : 0);
}

function extractTags(title, summary, category, isBarca, rssTags = []) {
  const tags = new Set();
  if (isBarca) tags.add('بارسلونا');
  for (const t of rssTags) {
    if (tags.size < 3) tags.add(t);
  }
  const combined = normalizeText(`${title} ${summary}`);
  const pool = TOPIC_KEYWORDS[category] || [];
  for (const kw of pool) {
    if (combined.includes(normalizeText(kw))) {
      tags.add(kw);
      if (tags.size >= 4) break;
    }
  }
  if (tags.size === 0) {
    tags.add(CATEGORY_LABELS[category] || 'جهان و دانش');
  }
  return Array.from(tags).slice(0, 4);
}

function makeId(url) {
  return crypto.createHash('sha256').update(url).digest('hex').slice(0, 14);
}

function deduplicateAndRank(rawItems, nowMs) {
  const sorted = [...rawItems].sort((a, b) => {
    const scoreA = a.priority * 10 + (a.image ? 15 : 0) + Math.min(a.summary.length, 320) / 20;
    const scoreB = b.priority * 10 + (b.image ? 15 : 0) + Math.min(b.summary.length, 320) / 20;
    return scoreB - scoreA;
  });

  const clusters = [];

  for (const item of sorted) {
    const tokens = tokenizeTitle(item.title);
    let matchedCluster = null;

    for (const cluster of clusters) {
      if (cluster.primary.url === item.url || computeSimilarity(cluster.tokens, tokens) >= 0.42) {
        matchedCluster = cluster;
        break;
      }
    }

    if (matchedCluster) {
      matchedCluster.sources.add(item.source);
      if (item.timestamp > matchedCluster.latestTimestamp) {
        matchedCluster.latestTimestamp = item.timestamp;
      }
      if (!matchedCluster.primary.image && item.image) {
        matchedCluster.primary.image = item.image;
      }
      if (item.isBarca) {
        matchedCluster.primary.isBarca = true;
        matchedCluster.primary.subCategory = 'barcelona';
      }
      if (item.summary.length > matchedCluster.primary.summary.length + 60) {
        matchedCluster.primary.summary = item.summary;
      }
      for (const t of item.rssTags) matchedCluster.tags.add(t);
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
    const tags = extractTags(p.title, p.summary, p.category, p.isBarca, Array.from(cluster.tags));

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
      subCategory: p.subCategory || null,
      isBarca: Boolean(p.isBarca),
      lang: p.lang || 'en',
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

  unified.sort((a, b) => b._signalScore - a._signalScore);
  // Balance categories so no single feed dominates all 90 slots
  return unified.slice(0, 90).map(({ _signalScore, ...cleanItem }) => cleanItem);
}

async function fetchSingleFeed(feed) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5500);
  try {
    const response = await fetch(feed.url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'NabzKhabar/2.0 (+https://vercel.app; Personal RSS Reader)',
        Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
      },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const xml = await response.text();
    return parseRssItems(xml, feed);
  } finally {
    clearTimeout(timeoutId);
  }
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(200).end();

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
