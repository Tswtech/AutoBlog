// Builds the whole website into dist/ from content/posts/*.json.
// Plain HTML + one CSS file: loads fast, costs nothing to host, nothing to hack.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { marked } from 'marked';
import { sized } from './lib/images.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist');
const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8'));

// GitHub Pages serves a project at /<repo>/; the deploy workflow passes that in.
const BASE = (process.env.BASE_PATH || '').replace(/\/+$/, '');
const SITE_URL = (process.env.SITE_URL || (config.customDomain ? `https://${config.customDomain}` : 'http://localhost:4321')).replace(/\/+$/, '');
const u = (p = '/') => `${BASE}${p}`;
const abs = (p = "/") => `${SITE_URL}${BASE}${p}`;

// ---- helpers ---------------------------------------------------------------------
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// The AI writes markdown; never let it inject raw HTML into the page.
marked.use({ renderer: { html: ({ text }) => esc(text) } });

const slugify = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const lang = config.language || 'en';
const fmtDate = (iso, opts = { month: 'long', day: 'numeric', year: 'numeric' }) =>
  new Date(iso).toLocaleDateString(lang, { ...opts, timeZone: 'UTC' });
const shortDate = (iso) => fmtDate(iso, { month: 'short', day: 'numeric' });

function write(rel, html) {
  const file = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html);
}

fs.rmSync(OUT, { recursive: true, force: true });

// ---- load posts --------------------------------------------------------------------
const POSTS_DIR = process.env.POSTS_DIR || path.join(ROOT, 'content/posts');
fs.mkdirSync(POSTS_DIR, { recursive: true }); // git doesn't keep empty folders
const posts = fs
  .readdirSync(POSTS_DIR)
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(fs.readFileSync(path.join(POSTS_DIR, f), 'utf8')))
  .sort((a, b) => new Date(b.date) - new Date(a.date));

const postUrl = (p) => u(`/news/${p.slug}/`);
const catUrl = (c) => u(`/category/${slugify(c)}/`);

// ---- page shell ------------------------------------------------------------------------
// Responsive photo: the browser downloads only the size it needs.
function pic(p, { sizes, eager = false, link = true } = {}) {
  if (!p.image) return '';
  const im = p.image;
  const srcset = [480, 800, 1200, 1600].map((w) => `${esc(sized(im.src, w, Math.round((w * 9) / 16)))} ${w}w`).join(', ');
  const img = `<img src="${esc(sized(im.src, 1200, 675))}" srcset="${srcset}" sizes="${sizes}" width="1200" height="675" alt="${esc(im.alt)}"${eager ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async"${im.color ? ` style="background:${esc(im.color)}"` : ''}>`;
  return link ? `<a class="pic" href="${postUrl(p)}" tabindex="-1" aria-hidden="true">${img}</a>` : `<div class="pic">${img}</div>`;
}

function layout({ title, description, canonical, body, head = '', active = '', image = null }) {
  const pageTitle = title ? `${title} · ${config.siteName}` : `${config.siteName} · ${config.tagline}`;
  const nav = config.categories
    .map((c) => `<a href="${catUrl(c)}"${active === c ? ' aria-current="page"' : ''}>${esc(c)}</a>`)
    .join('');
  const ads = config.adsenseClient
    ? `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${esc(config.adsenseClient)}" crossorigin="anonymous"></script>`
    : '';
  return `<!DOCTYPE html>
<html lang="${esc(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(pageTitle)}</title>
<meta name="description" content="${esc(description || config.description)}">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:site_name" content="${esc(config.siteName)}">
<meta property="og:title" content="${esc(title || config.siteName)}">
<meta property="og:description" content="${esc(description || config.description)}">
<meta property="og:url" content="${esc(canonical)}">
${image ? `<meta property="og:image" content="${esc(sized(image.src, 1200, 630))}">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n<meta name="twitter:card" content="summary_large_image">` : '<meta name="twitter:card" content="summary">'}
<link rel="icon" href="${u('/favicon.svg')}" type="image/svg+xml">
<link rel="alternate" type="application/rss+xml" title="${esc(config.siteName)}" href="${u('/feed.xml')}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,700;1,6..72,400&family=IBM+Plex+Sans+Condensed:wght@500;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="${u('/styles.css')}">
${head}${ads}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="masthead">
  <div class="topline wrap">
    <span>${esc(fmtDate(new Date().toISOString(), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }))}</span>
    <span class="topline-tag">${esc(config.tagline)}</span>
  </div>
  <div class="wrap">
    <a class="nameplate" href="${u('/')}">${esc(config.siteName)}</a>
  </div>
  <nav class="sections wrap" aria-label="Sections"><a href="${u('/')}"${active === 'home' ? ' aria-current="page"' : ''}>Latest</a>${nav}</nav>
</header>
<main id="main">
${body}
</main>
<footer class="footer">
  <div class="wrap footer-grid">
    <div>
      <a class="footer-name" href="${u('/')}">${esc(config.siteName)}</a>
      <p>${esc(config.description)}</p>
    </div>
    <nav aria-label="Site">
      <a href="${u('/about/')}">About</a>
      <a href="${u('/privacy/')}">Privacy</a>
      <a href="${u('/feed.xml')}">RSS feed</a>
    </nav>
  </div>
  <p class="wrap footer-note">Stories are written with AI assistance from the reporting of the outlets credited on each article.${posts.some((p) => p.image?.provider === 'Pexels') ? ' Photos provided by <a href="https://www.pexels.com" rel="noopener">Pexels</a>.' : ''} © ${new Date().getUTCFullYear()} ${esc(config.siteName)}</p>
</footer>
</body>
</html>`;
}

// ---- building blocks -----------------------------------------------------------------
const meta = (p) =>
  `<p class="meta"><time datetime="${esc(p.date)}">${esc(shortDate(p.date))}</time><span>${p.readingMinutes} min read</span></p>`;
const kicker = (p) => `<a class="kicker" href="${catUrl(p.category)}">${esc(p.category)}</a>`;

const card = (p, size = '') => `<article class="story ${size}">
  ${size === 'text' ? '' : pic(p, { sizes: '(max-width: 600px) 100vw, (max-width: 900px) 50vw, 380px' })}
  ${kicker(p)}
  <h3><a href="${postUrl(p)}">${esc(p.title)}</a></h3>
  ${size === 'compact' ? '' : `<p class="dek">${esc(p.description)}</p>`}
  ${meta(p)}
</article>`;

function pager(page, pages, baseFn) {
  if (pages <= 1) return '';
  const prev = page > 1 ? `<a rel="prev" href="${baseFn(page - 1)}">← Newer</a>` : '<span></span>';
  const next = page < pages ? `<a rel="next" href="${baseFn(page + 1)}">Older →</a>` : '<span></span>';
  return `<nav class="pager wrap" aria-label="Pages">${prev}<span>Page ${page} of ${pages}</span>${next}</nav>`;
}

const empty = `<section class="wrap empty">
  <p class="kicker">The presses are warming up</p>
  <h1>The first stories are on their way.</h1>
  <p>This newsroom writes and publishes on its own every few hours. Check back soon.</p>
</section>`;

// ---- front page + pagination --------------------------------------------------------
const PER = config.postsPerPage || 12;
const pageUrl = (n) => (n === 1 ? u('/') : u(`/page/${n}/`));
const frontPages = Math.max(1, Math.ceil(posts.length / PER));

for (let page = 1; page <= frontPages; page++) {
  const slice = posts.slice((page - 1) * PER, page * PER);
  let body;
  if (!posts.length) body = empty;
  else if (page === 1) {
    const [lead, ...rest] = slice;
    const side = rest.slice(0, 3);
    const more = rest.slice(3);
    body = `<section class="wrap front">
  <article class="lead">
    ${pic(lead, { sizes: '(max-width: 900px) 100vw, 700px', eager: true })}
    ${kicker(lead)}
    <h1><a href="${postUrl(lead)}">${esc(lead.title)}</a></h1>
    <p class="dek">${esc(lead.description)}</p>
    ${lead.keyPoints?.length ? `<ul class="points">${lead.keyPoints.map((k) => `<li>${esc(k)}</li>`).join('')}</ul>` : ''}
    ${meta(lead)}
  </article>
  ${side.length ? `<div class="side">${side.map((p) => card(p, 'text')).join('')}</div>` : ''}
</section>
${more.length ? `<section class="wrap"><h2 class="rule-head"><span>More news</span></h2><div class="grid">${more.map((p) => card(p)).join('')}</div></section>` : ''}
${pager(page, frontPages, pageUrl)}`;
  } else {
    body = `<section class="wrap"><h1 class="rule-head"><span>Archive · page ${page}</span></h1><div class="grid">${slice.map((p) => card(p)).join('')}</div></section>${pager(page, frontPages, pageUrl)}`;
  }
  write(page === 1 ? 'index.html' : `page/${page}/index.html`, layout({ canonical: abs(page === 1 ? '/' : `/page/${page}/`), body, active: 'home' }));
}

// ---- category pages ------------------------------------------------------------------
for (const c of config.categories) {
  const list = posts.filter((p) => p.category === c);
  const pages = Math.max(1, Math.ceil(list.length / PER));
  const cUrl = (n) => (n === 1 ? catUrl(c) : u(`/category/${slugify(c)}/page/${n}/`));
  for (let page = 1; page <= pages; page++) {
    const slice = list.slice((page - 1) * PER, page * PER);
    const body = `<section class="wrap">
  <h1 class="rule-head"><span>${esc(c)}</span></h1>
  ${slice.length ? `<div class="grid">${slice.map((p) => card(p)).join('')}</div>` : `<p class="none">No ${esc(c)} stories yet. New ones arrive automatically.</p>`}
</section>${pager(page, pages, cUrl)}`;
    const rel = `category/${slugify(c)}/${page === 1 ? '' : `page/${page}/`}index.html`;
    write(rel, layout({ title: c, description: `The latest ${c} news from ${config.siteName}.`, canonical: abs(`/category/${slugify(c)}/${page === 1 ? '' : `page/${page}/`}`), body, active: c }));
  }
}

// ---- article pages --------------------------------------------------------------------
for (const p of posts) {
  const related = posts.filter((x) => x.slug !== p.slug && x.category === p.category).slice(0, 3);
  const fill = related.length < 3 ? posts.filter((x) => x.slug !== p.slug && !related.includes(x)).slice(0, 3 - related.length) : [];
  const canonical = abs(`/news/${p.slug}/`);
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: p.title,
    description: p.description,
    datePublished: p.date,
    dateModified: p.date,
    articleSection: p.category,
    keywords: (p.tags || []).join(', '),
    mainEntityOfPage: canonical,
    author: { '@type': 'Organization', name: `${config.siteName} Staff` },
    publisher: { '@type': 'Organization', name: config.siteName },
    ...(p.image ? { image: [sized(p.image.src, 1200, 675)] } : {}),
  };
  const body = `<article class="article">
  <header class="article-head">
    ${kicker(p)}
    <h1>${esc(p.title)}</h1>
    <p class="dek">${esc(p.description)}</p>
    <p class="meta"><span>By ${esc(config.siteName)} Staff</span><time datetime="${esc(p.date)}">${esc(fmtDate(p.date))}</time><span>${p.readingMinutes} min read</span></p>
  </header>
  ${p.image ? `<figure class="hero">${pic(p, { sizes: '(max-width: 760px) 100vw, 720px', eager: true, link: false })}<figcaption>Photo: <a href="${esc(p.image.creditUrl)}" rel="noopener" target="_blank">${esc(p.image.credit)}</a> / <a href="${esc(p.image.pageUrl)}" rel="noopener" target="_blank">${esc(p.image.provider)}</a></figcaption></figure>` : ''}
  ${p.keyPoints?.length ? `<aside class="brief"><h2>The short version</h2><ul>${p.keyPoints.map((k) => `<li>${esc(k)}</li>`).join('')}</ul></aside>` : ''}
  <div class="prose">${marked.parse(p.body)}</div>
  ${p.tags?.length ? `<p class="tags">${p.tags.map((t) => `<span>#${esc(t)}</span>`).join('')}</p>` : ''}
  <section class="sources">
    <h2>Sources</h2>
    <ul>${p.sources.map((s) => `<li><a href="${esc(s.url)}" rel="nofollow noopener" target="_blank">${esc(s.title)}</a><span>${esc(s.publisher)}</span></li>`).join('')}</ul>
    <p>This article was written with AI assistance from the reporting above. Read the originals for full detail.</p>
  </section>
</article>
${related.length + fill.length ? `<section class="wrap"><h2 class="rule-head"><span>Read next</span></h2><div class="grid">${[...related, ...fill].map((x) => card(x)).join('')}</div></section>` : ''}`;
  write(`news/${p.slug}/index.html`, layout({
    title: p.title,
    description: p.description,
    canonical,
    body,
    active: p.category,
    image: p.image,
    head: `<meta property="og:type" content="article">\n<meta property="article:published_time" content="${esc(p.date)}">\n<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>\n`,
  }));
}

// ---- static pages ------------------------------------------------------------------------
const contact = config.contactEmail ? `<p>Questions, corrections or press enquiries: <a href="mailto:${esc(config.contactEmail)}">${esc(config.contactEmail)}</a>.</p>` : '';
write('about/index.html', layout({
  title: 'About',
  canonical: abs('/about/'),
  body: `<article class="article page"><header class="article-head"><h1>About ${esc(config.siteName)}</h1><p class="dek">${esc(config.tagline)}</p></header>
<div class="prose">
<p>${esc(config.siteName)} covers ${esc(config.niche)}. We follow what the major outlets are reporting and publish clear, readable explainers several times a day.</p>
<h2>How we work</h2>
<p>Our articles are written with the help of AI, using the reporting of established news organizations as source material. Every article links to the outlets it draws on, so you can always read the original reporting. We do not invent facts or quotes, and drafts that copy source wording too closely are rejected before publication.</p>
<h2>Corrections</h2>
<p>If you spot an error, let us know and we will fix it.</p>
${contact}
</div></article>`,
}));

write('privacy/index.html', layout({
  title: 'Privacy policy',
  canonical: abs('/privacy/'),
  body: `<article class="article page"><header class="article-head"><h1>Privacy policy</h1><p class="dek">Last updated ${esc(fmtDate(new Date().toISOString()))}</p></header>
<div class="prose">
<p>${esc(config.siteName)} does not ask you to create an account and does not collect personal information directly.</p>
<h2>Fonts</h2>
<p>Pages load typefaces from Google Fonts, which receives your IP address when your browser requests them.</p>
${config.adsenseClient ? `<h2>Advertising and cookies</h2>
<p>We use Google AdSense to show ads. Google and its partners may use cookies to serve ads based on your visits to this and other websites. You can opt out of personalized advertising in <a href="https://adssettings.google.com" rel="noopener">Google Ads Settings</a>. See <a href="https://policies.google.com/technologies/partner-sites" rel="noopener">how Google uses data from partner sites</a>.</p>` : ''}
<h2>Hosting</h2>
<p>This site is hosted on GitHub Pages, which may log technical data such as IP addresses for security purposes.</p>
${contact}
</div></article>`,
}));

write('404.html', layout({
  title: 'Page not found',
  canonical: abs('/404.html'),
  body: `<section class="wrap empty"><p class="kicker">404</p><h1>This page isn't here.</h1><p><a href="${u('/')}">Go to the latest news →</a></p></section>`,
}));

// ---- feeds, sitemap, extras ----------------------------------------------------------
const xml = (s) => esc(s);
write('feed.xml', `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>${xml(config.siteName)}</title>
<link>${abs('/')}</link>
<description>${xml(config.description)}</description>
<language>${xml(lang)}</language>
<atom:link href="${abs('/feed.xml')}" rel="self" type="application/rss+xml"/>
${posts.slice(0, 30).map((p) => `<item><title>${xml(p.title)}</title><link>${abs(`/news/${p.slug}/`)}</link><guid>${abs(`/news/${p.slug}/`)}</guid><pubDate>${new Date(p.date).toUTCString()}</pubDate><category>${xml(p.category)}</category><description>${xml(p.description)}</description></item>`).join('\n')}
</channel>
</rss>`);

const urls = ['/', '/about/', '/privacy/', ...config.categories.map((c) => `/category/${slugify(c)}/`)];
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((p) => `<url><loc>${abs(p)}</loc></url>`).join('\n')}
${posts.map((p) => `<url><loc>${abs(`/news/${p.slug}/`)}</loc><lastmod>${p.date.slice(0, 10)}</lastmod></url>`).join('\n')}
</urlset>`);

write('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${abs('/sitemap.xml')}\n`);
if (config.customDomain) write('CNAME', `${config.customDomain}\n`);
if (config.adsenseClient) write('ads.txt', `google.com, ${config.adsenseClient.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0\n`);

for (const f of fs.readdirSync(path.join(ROOT, 'public'))) fs.copyFileSync(path.join(ROOT, 'public', f), path.join(OUT, f));

console.log(`Built ${posts.length} articles → dist/ (${SITE_URL}${BASE || ''})`);
