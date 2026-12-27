/**
 * ZeroLoop Live Global Trend Radar (100% Free, Zero Paid APIs)
 *
 * Scans real-time consumer, creator, YouTube, business, and tech trends across 5 live sources
 * so ZeroLoop stops building boring developer tools in an echo chamber and rides real waves:
 *   1. Google Trends Daily RSS (US) — real spiking mass-market searches right now
 *   2. Reddit Hot/Rising across creator & business niches (SideProject, Entrepreneur, YouTubeAutomation, AI_Agents, SaaS)
 *   3. Hacker News Frontpage & Show HN — active buyer & builder demand
 *   4. GitHub Fast-Rising AI/Automation Repos — hottest new viral tech waves
 *   5. YouTube Data API v3 (optional free key) — live trending videos & viral formats
 */

const UA = 'ZeroLoop-TrendRadar/4.0 (+https://github.com/amitairoee3-commits/ZeroLoop)';

async function fetchTextSafe(url, timeoutMs = 8000, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, ...headers },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJsonSafe(url, timeoutMs = 8000, headers = {}) {
  const txt = await fetchTextSafe(url, timeoutMs, headers);
  if (!txt) return null;
  try {
    return JSON.parse(txt);
  } catch {
    return null;
  }
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .trim();
}

/**
 * 1. Google Trends Daily Trending Searches RSS (free, no key)
 */
export async function fetchGoogleTrends(geo = 'US', limit = 8) {
  const xml = await fetchTextSafe(`https://trends.google.com/trending/rss?geo=${encodeURIComponent(geo)}`);
  if (!xml) return [];
  const items = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let match;
  while ((match = itemRegex.exec(xml)) !== null && items.length < limit) {
    const block = match[1];
    const title = decodeXmlEntities((block.match(/<title>([\s\S]*?)<\/title>/i) || [])[1]);
    const traffic = decodeXmlEntities((block.match(/<ht:approx_traffic>([\s\S]*?)<\/ht:approx_traffic>/i) || [])[1]);
    const newsTitle = decodeXmlEntities((block.match(/<ht:news_item_title>([\s\S]*?)<\/ht:news_item_title>/i) || [])[1]);
    if (title) {
      items.push({
        source: `Google Trends (${geo})`,
        topic: title.slice(0, 90),
        signal: traffic ? `${traffic} searches` : 'Spiking today',
        context: newsTitle ? newsTitle.slice(0, 140) : '',
        category: 'mass_trend',
      });
    }
  }
  return items;
}

/**
 * 2. Reddit Rising / Hot across Creator, YouTube, Business, AI & Side-Hustle niches
 */
export async function fetchRedditHotMulti(subreddits = ['SideProject', 'Entrepreneur', 'AI_Agents', 'smallbusiness', 'NewTubers'], perSub = 2) {
  const results = await Promise.all(
    subreddits.map(async (sub) => {
      const data = await fetchJsonSafe(
        `https://www.reddit.com/r/${encodeURIComponent(sub)}/hot.json?limit=${perSub + 3}`,
        7000,
        { Accept: 'application/json' }
      );
      const children = data?.data?.children || [];
      return children
        .map((c) => c.data)
        .filter((p) => p && !p.stickied && p.title)
        .slice(0, perSub)
        .map((p) => ({
          source: `r/${sub}`,
          topic: String(p.title).slice(0, 110),
          signal: `${p.score || 0} upvotes · ${p.num_comments || 0} comments`,
          context: String(p.selftext || '').replace(/\s+/g, ' ').trim().slice(0, 150),
          url: `https://www.reddit.com${p.permalink || ''}`,
          category: sub === 'NewTubers' ? 'youtube_creator' : sub === 'smallbusiness' || sub === 'Entrepreneur' ? 'b2b_business' : 'digital_product',
        }));
    })
  );
  return results.flat();
}

/**
 * 3. Hacker News Frontpage & Show HN (real builders & buyers)
 */
export async function fetchHNTrending(limit = 5) {
  const data = await fetchJsonSafe(
    `https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=${limit}`
  );
  if (!Array.isArray(data?.hits)) return [];
  return data.hits
    .filter((h) => h.title)
    .slice(0, limit)
    .map((h) => ({
      source: 'Hacker News',
      topic: String(h.title).slice(0, 110),
      signal: `${h.points || 0} pts · ${h.num_comments || 0} comments`,
      context: h.url || '',
      url: `https://news.ycombinator.com/item?id=${h.objectID}`,
      category: 'tech_wave',
    }));
}

/**
 * 4. GitHub Fast-Rising Repos created in last 14 days
 */
export async function fetchGitHubHotRepos(limit = 4) {
  const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const data = await fetchJsonSafe(
    `https://api.github.com/search/repositories?q=created:>${since}+stars:>40&sort=stars&order=desc&per_page=${limit}`,
    8000,
    { Accept: 'application/vnd.github+json' }
  );
  if (!Array.isArray(data?.items)) return [];
  return data.items.slice(0, limit).map((r) => ({
    source: 'GitHub Rising',
    topic: `${r.full_name}: ${String(r.description || '').slice(0, 90)}`,
    signal: `${r.stargazers_count || 0}★ in 14d`,
    context: (r.topics || []).slice(0, 5).join(', '),
    url: r.html_url,
    category: 'ai_tooling',
  }));
}

/**
 * 5. YouTube Most Popular Videos (if free PLUGIN_YOUTUBE_API_KEY is connected)
 */
export async function fetchYouTubeTrending(env = process.env, limit = 5) {
  const key = String(env.PLUGIN_YOUTUBE_API_KEY || '').trim();
  if (!key) return [];
  const data = await fetchJsonSafe(
    `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&chart=mostPopular&regionCode=US&maxResults=${limit}&key=${encodeURIComponent(key)}`
  );
  if (!Array.isArray(data?.items)) return [];
  return data.items.map((v) => ({
    source: 'YouTube Trending',
    topic: String(v.snippet?.title || '').slice(0, 110),
    signal: `${Number(v.statistics?.viewCount || 0).toLocaleString()} views`,
    context: String(v.snippet?.channelTitle || ''),
    url: `https://www.youtube.com/watch?v=${v.id}`,
    category: 'youtube_creator',
  }));
}

/**
 * Run a full Live Trend Radar sweep across all free channels.
 * Returns normalized snapshot persisted to state/trends.json.
 */
export async function runTrendRadar({ env = process.env, dryRun = false } = {}) {
  const now = new Date().toISOString();

  if (dryRun) {
    return {
      schema_version: 1,
      updated_at: now,
      sources_scanned: ['Google Trends (US)', 'r/Entrepreneur', 'r/NewTubers', 'Hacker News', 'GitHub Rising'],
      trends: [
        {
          source: 'Google Trends (US)',
          topic: 'AI Agents Automating Small Business Admin',
          signal: '50K+ searches',
          context: 'Small businesses searching for zero-code AI intake & email triage workflows.',
          category: 'mass_trend',
        },
        {
          source: 'r/NewTubers',
          topic: 'Faceless 60-Second AI Breakdown Shorts Getting 100K+ Views',
          signal: '420 upvotes · 96 comments',
          context: 'High-retention visual explainer Shorts about real AI tools & money mistakes are exploding.',
          category: 'youtube_creator',
        },
        {
          source: 'r/smallbusiness',
          topic: 'Local service businesses losing leads from slow email follow-ups',
          signal: '215 upvotes · 74 comments',
          context: 'Owners willing to pay $49-$199 for ready-to-use follow-up kits and audits.',
          category: 'b2b_business',
        },
      ],
    };
  }

  const [googleUs, redditHot, hnTop, ghRising, ytTrending] = await Promise.all([
    fetchGoogleTrends('US', 6),
    fetchRedditHotMulti(['SideProject', 'Entrepreneur', 'smallbusiness', 'NewTubers', 'AI_Agents'], 2),
    fetchHNTrending(4),
    fetchGitHubHotRepos(4),
    fetchYouTubeTrending(env, 4),
  ]);

  const trends = [...googleUs, ...ytTrending, ...redditHot, ...hnTop, ...ghRising].slice(0, 24);
  const sources = [...new Set(trends.map((t) => t.source))];

  return {
    schema_version: 1,
    updated_at: now,
    sources_scanned: sources,
    trends,
  };
}
