// The robot editor. Run on a schedule: it finds today's biggest stories in your
// niche, has a free AI write an original article from several sources, checks it,
// and saves it to content/posts/. The site build then publishes it.
//
//   node scripts/autopost.mjs            write and save postsPerRun articles
//   node scripts/autopost.mjs --dry-run  only show which stories would be picked
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateJSON, availableProviders } from './lib/ai.mjs';
import { findPhoto } from './lib/images.mjs';
import { fetchFeeds, rankStories, gatherSources, normTitle, words } from './lib/sources.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8'));
const POSTS = path.join(ROOT, 'content/posts');
const SEEN_FILE = path.join(ROOT, 'content/seen.json');
const DRY = process.argv.includes('--dry-run');
const countArg = process.argv.find((a) => a.startsWith('--count='));
const WANT = countArg ? +countArg.split('=')[1] : config.postsPerRun;

const log = (...a) => console.log(...a);

// ---- memory of what we've already covered -------------------------------------
const seen = JSON.parse(fs.existsSync(SEEN_FILE) ? fs.readFileSync(SEEN_FILE, 'utf8') : '[]');
const seenLinks = new Set(seen.map((s) => s.link));
const seenTitles = seen.map((s) => words(s.title));
// Also remember our own published headlines so the same news from a new link is skipped.
fs.mkdirSync(POSTS, { recursive: true }); // git doesn't keep empty folders
const existingPosts = fs
  .readdirSync(POSTS)
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(fs.readFileSync(path.join(POSTS, f), 'utf8')));
for (const p of existingPosts) for (const s of p.sources || []) seenTitles.push(words(s.title));

function overlap(a, b) {
  const B = new Set(b);
  const A = new Set(a);
  if (!A.size || !B.size) return 0;
  let n = 0;
  for (const w of A) if (B.has(w)) n++;
  return n / Math.min(A.size, B.size);
}
const isSeen = (it) => seenLinks.has(it.link) || seenTitles.some((t) => overlap(t, it.words) >= 0.6);

function remember(items) {
  for (const it of items) seen.push({ link: it.link, title: it.title, at: new Date().toISOString() });
  fs.writeFileSync(SEEN_FILE, JSON.stringify(seen.slice(-3000), null, 1));
}

// ---- quality checks ------------------------------------------------------------
const countWords = (s) => (String(s).match(/\S+/g) || []).length;

// Share of the article's 8-word phrases that also appear in a source. A high share
// means the AI copied instead of writing, which we never publish.
function copiedShare(body, sources) {
  const toks = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  const grams = (t) => {
    const out = new Set();
    for (let i = 0; i + 8 <= t.length; i++) out.add(t.slice(i, i + 8).join(' '));
    return out;
  };
  const mine = grams(toks(body));
  const theirs = grams(toks(sources.map((s) => s.text).join(' ')));
  if (!mine.size) return 0;
  let n = 0;
  for (const g of mine) if (theirs.has(g)) n++;
  return n / mine.size;
}

function slugify(s) {
  return String(s)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70)
    .replace(/-+$/, '') || `story-${Date.now()}`;
}

// ---- the writing prompt --------------------------------------------------------
function buildMessages(sources, attempt) {
  const { min, max } = config.articleWords;
  const system = `You are a senior staff writer for "${config.siteName}", a news site covering ${config.niche}. Your readers are ${config.audience}.

Write ONE original news article in ${config.language === 'en' ? 'English' : `the language with code "${config.language}"`} based ONLY on the source material provided.

Rules you must follow:
- Use only facts found in the sources. Never invent names, numbers, quotes, dates, prices or events. If a detail is unclear, leave it out.
- Write entirely in your own words and structure. Do not copy sentences or long phrases from the sources. Short direct quotes from people named in the sources are allowed only if they appear in the sources word for word, in quotation marks, with attribution.
- Attribute claims ("according to The Verge", "the company said").
- Neutral, clear, engaging tone. No hype, no clickbait, no first person, no mention that you are an AI.
- Structure: a strong opening paragraph that answers who/what/when/why, then 3-5 sections with "## " subheadings, including context and why it matters for readers. End with what happens next, if the sources say.
- Length: ${min}-${max} words in the body.
- Markdown in the body only: paragraphs, "## " subheadings, and "- " bullet lists if useful. No title in the body, no links, no images.

Reply with a JSON object with exactly these keys:
{
  "title": "headline, under 90 characters, factual, no clickbait",
  "description": "one-sentence summary for search engines, 120-155 characters",
  "category": "exactly one of: ${config.categories.join(', ')}",
  "tags": ["3 to 6 short lowercase topic tags"],
  "key_points": ["3 short bullet sentences with the most important facts"],
  "image_query": "2-4 word stock-photo search describing a generic scene that fits the story, with no brand names or people's names (e.g. 'smartphone screen closeup', 'server room lights', 'video game controller')",
  "body": "the article in markdown"
}`;

  const material = sources
    .map((s, i) => `### Source ${i + 1}: ${s.publisher}\nHeadline: ${s.title}\n\n${s.text}`)
    .join('\n\n---\n\n');

  const extra =
    attempt > 0
      ? '\n\nIMPORTANT: your previous draft was rejected for being too short or too close to the source wording. Rewrite more thoroughly in your own words and meet the length requirement.'
      : '';

  return [
    { role: 'system', content: system },
    { role: 'user', content: `Source material:\n\n${material}${extra}` },
  ];
}

async function writeArticle(sources) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, model } = await generateJSON(config, buildMessages(sources, attempt), log);
    const body = String(data.body || '').trim();
    const wc = countWords(body);
    const copied = copiedShare(body, sources);
    log(`  draft by ${model}: ${wc} words, ${(copied * 100).toFixed(1)}% copied phrases`);
    if (!data.title || wc < config.articleWords.min * 0.7 || copied > 0.08) continue;
    return { data, body, model, wc };
  }
  return null;
}

// ---- main ------------------------------------------------------------------------
const usedPhotoIds = new Set(existingPosts.map((p) => p.image?.id).filter(Boolean));

async function photoFor(post, imageQuery) {
  const photo = await findPhoto({
    queries: [imageQuery, post.tags.slice(0, 2).join(' '), `${post.category} technology`],
    usedIds: usedPhotoIds,
    log,
  });
  if (photo) usedPhotoIds.add(photo.id);
  return photo;
}

// Gives older articles a photo, e.g. after you add a Pexels key later.
async function backfillImages() {
  if (!process.env.PEXELS_API_KEY) throw new Error('Set PEXELS_API_KEY to add photos.');
  let n = 0;
  for (const post of existingPosts.filter((p) => !p.image)) {
    log(`→ ${post.title}`);
    const image = await photoFor(post, post.imageQuery);
    if (!image) continue;
    post.image = image;
    fs.writeFileSync(path.join(POSTS, `${post.slug}.json`), JSON.stringify(post, null, 2));
    n++;
  }
  log(`\nAdded photos to ${n} article${n === 1 ? '' : 's'}.`);
}

async function main() {
  if (process.argv.includes('--backfill-images')) return backfillImages();
  log(`\n${config.siteName}: looking for ${WANT} new stor${WANT === 1 ? 'y' : 'ies'}…`);
  if (!DRY && !availableProviders(config).length) {
    throw new Error(
      `No AI key set. Add ${config.ai.providers.map((p) => p.keyEnv).join(' or ')} (see README).`,
    );
  }

  const items = await fetchFeeds(config.feeds, config.maxStoryAgeHours, log);
  const ranked = rankStories(items, isSeen);
  log(`  ${ranked.length} story groups not yet covered`);

  if (DRY) {
    ranked.slice(0, 10).forEach((c, i) =>
      log(`  ${i + 1}. [${c.items.length} outlet${c.items.length > 1 ? 's' : ''}] ${c.lead.title}`),
    );
    return;
  }

  let published = 0;
  for (const cluster of ranked.slice(0, WANT * 4)) {
    if (published >= WANT) break;
    log(`\n→ ${cluster.lead.title}  (${cluster.items.length} outlet${cluster.items.length > 1 ? 's' : ''})`);
    const sources = (await gatherSources(cluster)).filter((s) => s.text.length > 300);
    const totalChars = sources.reduce((n, s) => n + s.text.length, 0);
    if (totalChars < 1200) {
      log('  skipped: not enough source text to write from safely');
      remember(cluster.items);
      continue;
    }

    let result;
    try {
      result = await writeArticle(sources);
    } catch (e) {
      log(`  AI error: ${e.message.split('\n')[0]}`);
      break; // provider trouble: stop this run, try again next run
    }
    if (!result) {
      log('  skipped: drafts failed the quality checks');
      remember(cluster.items);
      continue;
    }

    const { data, body, model, wc } = result;
    const category = config.categories.find((c) => c.toLowerCase() === String(data.category).toLowerCase()) || config.categories[0];
    let slug = slugify(data.title);
    if (fs.existsSync(path.join(POSTS, `${slug}.json`))) slug += `-${Date.now().toString(36)}`;

    const post = {
      slug,
      title: String(data.title).trim(),
      description: String(data.description || '').trim(),
      category,
      tags: (Array.isArray(data.tags) ? data.tags : []).map((t) => String(t).toLowerCase().trim()).filter(Boolean).slice(0, 6),
      keyPoints: (Array.isArray(data.key_points) ? data.key_points : []).map(String).slice(0, 4),
      date: new Date().toISOString(),
      readingMinutes: Math.max(1, Math.round(wc / 230)),
      body,
      sources: sources.map(({ title, url, publisher }) => ({ title, url, publisher })),
      model,
      imageQuery: String(data.image_query || '').trim(),
    };
    const image = await photoFor(post, post.imageQuery);
    if (image) post.image = image;
    fs.writeFileSync(path.join(POSTS, `${slug}.json`), JSON.stringify(post, null, 2));
    remember(cluster.items);
    published++;
    log(`  ✓ saved content/posts/${slug}.json`);
  }

  log(`\nDone: ${published} new article${published === 1 ? '' : 's'}.`);
}

main().catch((e) => {
  console.error(`\nFAILED: ${e.message}`);
  process.exit(1);
});
