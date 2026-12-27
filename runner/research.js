/**
 * ZeroLoop Deep Live Web Research & Intelligence Toolbelt ($0.00, No Keys Required)
 *
 * Gives the autonomous team real eyes on the world BEFORE writing code:
 * - Hacker News & Ask HN pain-point mining (Algolia API)
 * - GitHub Repos & GitHub Issues pain-point mining (GitHub Search API)
 * - npm Registry demand & package ecosystem search (registry.npmjs.org)
 * - Reddit read-only pain-point mining (no posting/spam)
 * - YouTube Data API search (when PLUGIN_YOUTUBE_API_KEY is connected)
 * - Safe Public Web Reader (SSRF-guarded)
 * - Live Deployment Health Probe (verifies own GitHub Pages apps return HTTP 200)
 *
 * Persists distilled findings with real URLs in state/learnings.json & state/knowledge.md.
 */

import path from 'node:path';
import { STATE_FILES, writeJsonAtomic, writeTextAtomic } from './state.js';

const USER_AGENT = 'ZeroLoop-Research/2.0 (read-only autonomous learning engine)';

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

export async function searchAskHNPainPoints(query, limit = 4) {
  const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&tags=ask_hn&hitsPerPage=${limit}`;
  const data = await fetchJsonTimeout(url);
  if (!Array.isArray(data?.hits)) return [];
  return data.hits
    .filter((h) => h.title)
    .map((h) => ({
      source: 'ask_hn',
      title: h.title,
      url: `https://news.ycombinator.com/item?id=${h.objectID}`,
      points: Number(h.points || 0),
      comments: Number(h.num_comments || 0),
    }));
}

export async function searchGitHubRepos(query, limit = 4) {
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=stars&order=desc&per_page=${limit}`;
  const data = await fetchJsonTimeout(url);
  if (!Array.isArray(data?.items)) return [];
  return data.items.map((r) => ({
    source: 'github_repo',
    title: `${r.full_name} (${r.stargazers_count}★)`,
    url: r.html_url,
    description: String(r.description || '').slice(0, 180),
  }));
}

export async function searchGitHubIssues(query, limit = 4) {
  const q = `${query} is:issue is:open`;
  const url = `https://api.github.com/search/issues?q=${encodeURIComponent(q)}&sort=comments&order=desc&per_page=${limit}`;
  const data = await fetchJsonTimeout(url);
  if (!Array.isArray(data?.items)) return [];
  return data.items.map((i) => ({
    source: 'github_issue',
    title: i.title,
    url: i.html_url,
    comments: Number(i.comments || 0),
    snippet: String(i.body || '').replace(/\s+/g, ' ').slice(0, 180),
  }));
}

export async function searchNpmDemand(query, limit = 4) {
  const url = `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(query)}&size=${limit}`;
  const data = await fetchJsonTimeout(url);
  if (!Array.isArray(data?.objects)) return [];
  return data.objects
    .map((o) => o?.package)
    .filter((p) => p?.name)
    .map((p) => ({
      source: 'npm_registry',
      title: `${p.name} (v${p.version || '?'})`,
      url: p.links?.npm || `https://www.npmjs.com/package/${p.name}`,
      description: String(p.description || '').slice(0, 160),
    }));
}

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
 * Probe a live public URL (e.g. own GitHub Pages deployed app) to verify HTTP 200.
 */
export async function checkLiveUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, status: 0 };
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || isBlockedHost(parsed.hostname)) {
    return { ok: false, status: 0 };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(parsed.toString(), { method: 'HEAD', signal: controller.signal });
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Run a live multi-source research pass across HN, Ask HN, GitHub Repos/Issues, npm, Reddit & YouTube.
 */
export async function conductResearch(query, { env = process.env, dryRun = false } = {}) {
  const cleanQuery = String(query || 'small business automation workflow pain points').trim().slice(0, 120);
  if (dryRun) {
    return {
      query: cleanQuery,
      timestamp: new Date().toISOString(),
      sources_checked: { hacker_news: 1, ask_hn: 1, github_repo: 1, github_issue: 1, npm_registry: 1, reddit_read: 0, youtube: 0 },
      findings: [
        {
          source: 'ask_hn',
          title: 'DRY_RUN research: teams pay for reliable workflow glue & importable B2B automation blueprints',
          url: 'https://news.ycombinator.com/',
          points: 0,
        },
      ],
    };
  }

  const [hn, askHn, ghRepos, ghIssues, npmPkgs, reddit, yt] = await Promise.all([
    searchHackerNews(cleanQuery, 4),
    searchAskHNPainPoints(cleanQuery, 3),
    searchGitHubRepos(cleanQuery, 3),
    searchGitHubIssues(cleanQuery, 3),
    searchNpmDemand(cleanQuery, 3),
    searchRedditPainPoints(cleanQuery, 3),
    searchYouTubeVideos(cleanQuery, env.PLUGIN_YOUTUBE_API_KEY, 4),
  ]);

  const findings = [...askHn, ...hn, ...ghIssues, ...ghRepos, ...npmPkgs, ...yt, ...reddit];
  return {
    query: cleanQuery,
    timestamp: new Date().toISOString(),
    sources_checked: {
      hacker_news: hn.length,
      ask_hn: askHn.length,
      github_repo: ghRepos.length,
      github_issue: ghIssues.length,
      npm_registry: npmPkgs.length,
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
    '> Real learnings gathered from live web research (Hacker News, Ask HN, GitHub Repos/Issues, npm, Reddit read-only, YouTube).',
    '> Read BEFORE every cycle so the team never repeats generic ideas.',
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
