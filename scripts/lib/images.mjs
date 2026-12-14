// Finds a free, properly licensed photo for each article on Pexels (free API key).
// We link to Pexels' own image servers (allowed by their API terms), so photos don't bloat
// the repository, and we always credit the photographer.

const API = process.env.PEXELS_API_URL || 'https://api.pexels.com/v1';

async function search(query, key) {
  const url = `${API}/search?${new URLSearchParams({ query, per_page: '15', orientation: 'landscape' })}`;
  const res = await fetch(url, { headers: { Authorization: key }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Pexels HTTP ${res.status}`);
  return (await res.json()).photos || [];
}

// Tries the AI's suggested search phrase, then broader fallbacks, and skips photos
// already used on the site so the front page doesn't repeat the same picture.
export async function findPhoto({ queries, usedIds = new Set(), log = console.log }) {
  const key = process.env.PEXELS_API_KEY;
  if (!key) return null;
  for (const q of queries.filter(Boolean)) {
    try {
      const photos = await search(q, key);
      const pick = photos.find((p) => !usedIds.has(String(p.id)) && p.width >= 1200);
      if (pick) {
        log(`  photo: "${q}" → ${pick.photographer} (Pexels #${pick.id})`);
        return {
          id: String(pick.id),
          src: pick.src.original.split('?')[0],
          alt: pick.alt || q,
          color: pick.avg_color || null,
          credit: pick.photographer,
          creditUrl: pick.photographer_url,
          pageUrl: pick.url,
          provider: 'Pexels',
        };
      }
    } catch (e) {
      log(`  ! photo search failed for "${q}": ${e.message}`);
      return null;
    }
  }
  log('  no suitable photo found');
  return null;
}

// Pexels serves resized, compressed copies through URL parameters.
export function sized(src, w, h) {
  return `${src}?auto=compress&cs=tinysrgb&fit=crop&w=${w}&h=${h}`;
}
