/**
 * ZeroLoop Autonomous Tool-Use Dispatcher
 *
 * Gives agents real, structured on-demand tool execution during planning & research:
 *   - search_ask_hn:       Mine real "is there a tool for X?" Ask HN threads
 *   - search_github_issues: Find open high-comment developer/ops pain points
 *   - search_npm:          Check npm ecosystem demand & competing libraries
 *   - search_reddit:       Read-only top pain points from Reddit
 *   - search_youtube:      Search tutorials when PLUGIN_YOUTUBE_API_KEY is active
 *   - read_webpage:        SSRF-guarded public page excerpt reader
 *   - check_live_app:      Verify own deployed GitHub Pages app returns HTTP 200
 *   - search_notion:       Query connected Notion workspace
 *
 * Never allows shell injection, private network SSRF, or unapproved external posting.
 */

import { searchNotionPages } from './connectors.js';
import {
  checkLiveUrl,
  fetchPageExcerpt,
  searchAskHNPainPoints,
  searchGitHubIssues,
  searchGitHubRepos,
  searchHackerNews,
  searchNpmDemand,
  searchRedditPainPoints,
  searchYouTubeVideos,
} from './research.js';

export const AVAILABLE_TOOLS = Object.freeze([
  'search_ask_hn',
  'search_hn',
  'search_github_repos',
  'search_github_issues',
  'search_npm',
  'search_reddit',
  'search_youtube',
  'read_webpage',
  'check_live_app',
  'search_notion',
]);

/**
 * Execute a single safe read-only tool request returned by an agent.
 * @param {{ tool: string, query?: string, url?: string }} call
 * @param {{ env?: NodeJS.ProcessEnv, dryRun?: boolean }} options
 */
export async function executeAgentTool(call, { env = process.env, dryRun = false } = {}) {
  const tool = String(call?.tool || '').trim();
  const query = String(call?.query || '').trim().slice(0, 120);
  const url = String(call?.url || '').trim();

  if (!AVAILABLE_TOOLS.includes(tool)) {
    return { tool, ok: false, error: `Unknown or disallowed tool "${tool}"` };
  }

  if (dryRun) {
    return {
      tool,
      ok: true,
      result: [{ title: `DRY_RUN ${tool} result for "${query || url}"`, url: url || 'https://example.com' }],
    };
  }

  switch (tool) {
    case 'search_ask_hn':
      return { tool, ok: true, result: await searchAskHNPainPoints(query, 4) };
    case 'search_hn':
      return { tool, ok: true, result: await searchHackerNews(query, 4) };
    case 'search_github_repos':
      return { tool, ok: true, result: await searchGitHubRepos(query, 4) };
    case 'search_github_issues':
      return { tool, ok: true, result: await searchGitHubIssues(query, 4) };
    case 'search_npm':
      return { tool, ok: true, result: await searchNpmDemand(query, 4) };
    case 'search_reddit':
      return { tool, ok: true, result: await searchRedditPainPoints(query, 4) };
    case 'search_youtube':
      return { tool, ok: true, result: await searchYouTubeVideos(query, env.PLUGIN_YOUTUBE_API_KEY, 4) };
    case 'read_webpage': {
      const excerpt = await fetchPageExcerpt(url, 1200);
      return { tool, ok: Boolean(excerpt), result: excerpt || 'Unreachable or blocked host.' };
    }
    case 'check_live_app': {
      const status = await checkLiveUrl(url);
      return { tool, ok: status.ok, result: status };
    }
    case 'search_notion': {
      const res = await searchNotionPages(query, env);
      return { tool, ok: Boolean(res.ok), result: res.results };
    }
    default:
      return { tool, ok: false, error: 'Unsupported tool' };
  }
}

/**
 * Run up to maxCalls requested tools in parallel and return bounded JSON observations.
 */
export async function executeToolBatch(calls = [], { env = process.env, dryRun = false, maxCalls = 3 } = {}) {
  const safeCalls = Array.isArray(calls) ? calls.slice(0, maxCalls) : [];
  if (safeCalls.length === 0) return [];
  return Promise.all(safeCalls.map((c) => executeAgentTool(c, { env, dryRun })));
}
