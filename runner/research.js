/**
 * ZeroLoop Live Web Research & Learning Engine ($0.00, No Keys Required)
 *
 * Lets ZeroLoop & Nova actually learn from the live web before building:
 * - Hacker News (Algolia API) — real founder/dev discussions & pain points
 * - GitHub Search API — real trending automation tools & open-source gaps
 * - Reddit read-only search — real user frustrations (no posting/spam)
 * - Public web page reader — fetches short clean text excerpts with SSRF guards
 *
 * Stores verified findings with real URLs in state/learnings.json & state/knowledge.md.
 */

import path from 'node:path';
import { STATE_FILES, writeJsonAtomic, writeTextAtomic } from './state.js';

const USER_AGENT = 'ZeroLoop-Research/1.0 (read-only learning bot)';

function isBlockedHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return (
    !h ||
    h === 'localhost' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    /^127\./.test(h) ||
    /^10\./.test(h) ||
    /^192\.168\./.test(h) ||
    /^169\.254\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
    h === '::1'
  );
}

async function fetchJsonTimeout(url, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Search Hacker News stories via public Algolia API.
 */
export async function searchHackerNews(query, limit = 5) {
  const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&tags=story&hitsPerPage=${limit}`;
  const data = await fetchJsonTimeout(url);
  if (!Array.isArray(data?.hits)) return [];
  return data.hits
    .filter((h) => h.title)
    .map((h) => ({
      source: 'hacker_news',
      title: h.title,
      url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
      points: Number(h.points || 0),
      comments: Number(h.num_comments || 0),
    }));
}

/**
 * Search GitHub repositories for trending tools, automations, and templates.
 */
export async function searchGitHubRepos(query, limit = 4) {
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=stars&order=desc&per_page=${limit}`;
  const data = await fetchJsonTimeout(url);
  if (!Array.isArray(data?.items)) return [];
  return data.items.map((r) => ({
    source: 'github',
    title: `${r.full_name} (${r.stargazers_count}★)`,
    url: r.html_url,
    description: String(r.description || '').slice(0, 180),
  }));
}

/**
 * Read-only Reddit search for real user pain points. Never posts or votes.
 */
export async function searchRedditPainPoints(query, limit = 4) {
  const url = `https://www.reddit.com/search.json?q=${encodeURIComponent(query)}&sort=top&t=month&limit=${limit}`;
  const data = await fetchJsonTimeout(url);
  const children = data?.data?.children;
  if (!Array.isArray(children)) return [];
  return children
    .map((c) => c?.data)
    .filter((p) => p?.title)
    .map((p) => ({
      source: 'reddit_read',
      title: `[r/${p.subreddit}] ${p.title}`,
      url: `https://www.reddit.com${p.permalink}`,
      snippet: String(p.selftext || '').slice(0, 200),
      score: Number(p.score || 0),
    }));
}

/**
 * Optionally search YouTube via YouTube Data API when PLUGIN_YOUTUBE_API_KEY is connected.
 */
export async function searchYouTubeVideos(query, apiKey, limit = 4) {
  if (!apiKey) return [];
  const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=${limit}&q=${encodeURIComponent(query)}&key=${encodeURIComponent(apiKey)}`;
  const data = await fetchJsonTimeout(url);
  if (!Array.isArray(data?.items)) return [];
  return data.items
    .filter((i) => i?.id?.videoId && i?.snippet?.title)
    .map((i) => ({
      source: 'youtube',
      title: i.snippet.title,
      url: `https://www.youtube.com/watch?v=${i.id.videoId}`,
      channel: i.snippet.channelTitle || '',
      snippet: String(i.snippet.description || '').slice(0, 180),
    }));
}

/**
 * Safely read a short clean text excerpt from a public web page (SSRF-guarded).
 */
export async function fetchPageExcerpt(rawUrl, maxChars = 1200) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || isBlockedHost(parsed.hostname)) {
    return null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(parsed.toString(), {
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,text/plain' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const html = await res.text();
    const cleaned = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return cleaned.slice(0, maxChars);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Run a live multi-source research pass for a topic.
 * Falls back cleanly to empty arrays if offline/rate-limited.
 */
export async function conductResearch(query, { env = process.env, dryRun = false } = {}) {
  const cleanQuery = String(query || 'small business automation workflow pain points').trim().slice(0, 120);
  if (dryRun) {
    return {
      query: cleanQuery,
      timestamp: new Date().toISOString(),
      findings: [
        {
          source: 'hacker_news',
          title: 'DRY_RUN sample research: teams pay for reliable workflow glue & boring B2B automation packs',
          url: 'https://news.ycombinator.com/',
          points: 0,
        },
      ],
    };
  }

  const [hn, gh, reddit, yt] = await Promise.all([
    searchHackerNews(cleanQuery, 5),
    searchGitHubRepos(cleanQuery, 4),
    searchRedditPainPoints(cleanQuery, 4),
    searchYouTubeVideos(cleanQuery, env.PLUGIN_YOUTUBE_API_KEY, 4),
  ]);

  const findings = [...hn, ...gh, ...yt, ...reddit];
  return {
    query: cleanQuery,
    timestamp: new Date().toISOString(),
    sources_checked: {
      hacker_news: hn.length,
      github: gh.length,
      reddit_read: reddit.length,
      youtube: yt.length,
    },
    findings,
  };
}

/**
 * Persist a distilled learning entry into state/learnings.json and state/knowledge.md.
 */
export async function saveLearning(repoRoot, learningsState, entry) {
  const next = structuredClone(learningsState || { schema_version: 1, entries: [] });
  if (!Array.isArray(next.entries)) next.entries = [];

  const cleanEntry = {
    id: `learn-${Date.now()}-${next.entries.length + 1}`,
    timestamp: new Date().toISOString(),
    topic: String(entry.topic || 'General research').trim(),
    takeaway: String(entry.takeaway || '').trim(),
    how_it_helps: String(entry.how_it_helps || '').trim(),
    sources: Array.isArray(entry.sources) ? entry.sources.slice(0, 6) : [],
  };

  if (!cleanEntry.takeaway) return next;
  next.entries.push(cleanEntry);
  if (next.entries.length > 60) {
    next.entries = next.entries.slice(-60);
  }
  next.updated_at = cleanEntry.timestamp;

  const mdLines = [
    '# ZeroLoop Team Knowledge Base',
    '',
    '> Real learnings gathered from live web research, Hacker News, GitHub, Reddit (read-only), and YouTube (when connected).',
    '> The team reads this BEFORE designing anything so it stops repeating generic ideas.',
    '',
    ...next.entries
      .slice()
      .reverse()
      .slice(0, 25)
      .map((e) => {
        const srcText = e.sources.length
          ? `\n  Sources: ${e.sources.map((s) => (typeof s === 'string' ? s : s.url || s.title)).filter(Boolean).join(' · ')}`
          : '';
        return `### ${e.topic}\n- **Learned:** ${e.takeaway}${e.how_it_helps ? `\n- **Apply by:** ${e.how_it_helps}` : ''}${srcText}\n`;
      }),
  ];

  const stateDir = path.join(repoRoot, 'state');
  await Promise.all([
    writeJsonAtomic(path.join(stateDir, STATE_FILES.learnings), next),
    writeTextAtomic(path.join(stateDir, STATE_FILES.knowledge), `${mdLines.join('\n')}\n`),
  ]);
  return next;
}
