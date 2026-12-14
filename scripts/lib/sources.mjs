// Reads news feeds, groups stories that several outlets are covering, and pulls
// the readable text of each source so the AI writes from real facts.
import Parser from 'rss-parser';

const UA = 'Mozilla/5.0 (compatible; SignalDeskBot/1.0; +https://github.com)';
const parser = new Parser({ timeout: 15_000, headers: { 'User-Agent': UA } });

const STOP = new Set(
  'a an the and or but of to in on for with at by from as is are was were be been it its this that these those new how why what who you your our their his her after over into about than more just now says said will can could may has have had not no up out off vs via'.split(
    ' ',
  ),
);

export function words(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
}

export function normTitle(title) {
  return words(title).sort().join(' ');
}

function similarity(a, b) {
  const A = new Set(a);
  const B = new Set(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  if (inter < 3) return 0; // two shared words ("google", "switching") is a coincidence, not the same story
  return inter / Math.min(A.size, B.size);
}

export function decode(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;|&rsquo;|&lsquo;|&#8217;|&#8216;/g, "'")
    .replace(/&ldquo;|&rdquo;|&#8220;|&#8221;/g, '"')
    .replace(/&mdash;|&#8212;/g, '—')
    .replace(/&ndash;|&#8211;/g, '–')
    .replace(/&hellip;|&#8230;/g, '…')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/\s+/g, ' ')
    .trim();
}

export async function fetchFeeds(feedUrls, maxAgeHours, log = console.log) {
  const cutoff = Date.now() - maxAgeHours * 3600_000;
  const results = await Promise.allSettled(feedUrls.map((u) => parser.parseURL(u)));
  const items = [];
  results.forEach((r, i) => {
    if (r.status !== 'fulfilled') {
      log(`  ! feed failed: ${feedUrls[i]} (${String(r.reason?.message || r.reason).slice(0, 80)})`);
      return;
    }
    const publisher = decode(r.value.title) || new URL(feedUrls[i]).hostname;
    for (const it of r.value.items || []) {
      const date = new Date(it.isoDate || it.pubDate || 0).getTime();
      if (!it.link || !it.title || (date && date < cutoff)) continue;
      items.push({
        title: decode(it.title),
        link: it.link,
        publisher,
        feed: feedUrls[i],
        date: date || Date.now(),
        // Some feeds carry the full article; keep it as a fallback source of facts.
        feedText: decode(it['content:encoded'] || it.content || it.contentSnippet || it.summary || ''),
        words: words(it.title),
      });
    }
  });
  log(`  ${items.length} recent stories from ${results.filter((r) => r.status === 'fulfilled').length} feeds`);
  return items;
}

// A story is "hot" when several different outlets cover it. Rank by that, then by freshness.
export function rankStories(items, isSeen) {
  const fresh = items.filter((it) => !isSeen(it));
  const clusters = [];
  for (const it of fresh.sort((a, b) => b.date - a.date)) {
    const home = clusters.find((c) => similarity(c.lead.words, it.words) >= 0.5);
    if (home) {
      if (!home.items.some((x) => x.feed === it.feed)) home.items.push(it);
    } else {
      clusters.push({ lead: it, items: [it] });
    }
  }
  const now = Date.now();
  for (const c of clusters) {
    const ageH = (now - c.lead.date) / 3600_000;
    c.score = c.items.length * 10 - ageH * 0.5;
  }
  return clusters.sort((a, b) => b.score - a.score);
}

// Pull the paragraph text of an article page. Good enough for news sites and
// needs no heavy HTML library. Returns '' when the page blocks bots or is a paywall.
export async function fetchArticleText(url) {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'text/html' },
      redirect: 'follow',
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return '';
    let html = await res.text();
    html = html.replace(/<(script|style|noscript|svg|nav|footer|header|aside|form)[\s\S]*?<\/\1>/gi, ' ');
    const article = html.match(/<article[\s\S]*?<\/article>/i)?.[0] || html;
    const paras = [...article.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
      .map((m) => decode(m[1]))
      .filter((t) => t.length > 60 && !/cookie|subscribe|newsletter|sign up|all rights reserved|affiliate/i.test(t));
    return paras.join('\n').slice(0, 9000);
  } catch {
    return '';
  }
}

export async function gatherSources(cluster, maxSources = 3) {
  const sources = [];
  for (const it of cluster.items.slice(0, maxSources)) {
    let text = await fetchArticleText(it.link);
    if (it.feedText.length > text.length) text = it.feedText.slice(0, 9000);
    sources.push({ title: it.title, url: it.link, publisher: it.publisher, text });
  }
  return sources;
}
