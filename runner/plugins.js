/**
 * ZeroLoop Extensible Plugin Registry & Request System
 *
 * Lets ZeroLoop & Nova explicitly request integrations from the owner
 * (just like Antigravity plugin cards inside chat):
 * - Web Research (built-in, free, active)
 * - GitHub (built-in, active via Actions)
 * - Canva, YouTube, Gmail, Reddit, Google Drive, Telegram, Notion, Discord, X, LemonSqueezy/Gumroad
 * - Or any custom plugin the bots invent a need for!
 *
 * Secrets stay strictly inside GitHub Actions Secrets — never stored in browser
 * localStorage or committed to git.
 */

import path from 'node:path';
import { broadcastOwnerAlert } from './connectors.js';
import { appendChatMessage, STATE_FILES, writeJsonAtomic } from './state.js';

export const DEFAULT_PLUGINS = Object.freeze([
  {
    id: 'web_research',
    name: 'Live Web Research',
    category: 'Learning',
    description: 'Read Hacker News, GitHub repos, Reddit discussions (read-only), and public web pages to learn before building.',
    secret_env: null,
    setup_url: '',
    status: 'connected',
    built_in: true,
    requested_by: null,
    request_reason: null,
  },
  {
    id: 'github',
    name: 'GitHub',
    category: 'Build & Deploy',
    description: 'Commit code, manage workspaces, run 24/7 Actions, and deploy live sites on GitHub Pages.',
    secret_env: null,
    setup_url: 'https://github.com/amitairoee3-commits/ZeroLoop',
    status: 'connected',
    built_in: true,
    requested_by: null,
    request_reason: null,
  },
  {
    id: 'youtube',
    name: 'YouTube Learning',
    category: 'Learning',
    description: 'Search real YouTube tutorials, automation workflows, and competitor breakdowns via free YouTube Data API.',
    secret_env: 'PLUGIN_YOUTUBE_API_KEY',
    setup_url: 'https://console.cloud.google.com/apis/library/youtube.googleapis.com',
    status: 'available',
    built_in: false,
    requested_by: null,
    request_reason: null,
  },
  {
    id: 'canva',
    name: 'Canva',
    category: 'Design & Campaigns',
    description: 'Create visual campaigns, carousels, social graphics, and PDF lead magnets via Canva Connect API.',
    secret_env: 'PLUGIN_CANVA_API_KEY',
    setup_url: 'https://www.canva.com/developers/',
    status: 'available',
    built_in: false,
    requested_by: null,
    request_reason: null,
  },
  {
    id: 'gmail',
    name: 'Email / Gmail',
    category: 'Outreach',
    description: 'Draft, send (with approval), and read replies for outreach or customer inquiries.',
    secret_env: 'PLUGIN_EMAIL_KEY',
    setup_url: 'https://resend.com/api-keys',
    status: 'available',
    built_in: false,
    requested_by: null,
    request_reason: null,
  },
  {
    id: 'reddit',
    name: 'Reddit API',
    category: 'Research & Community',
    description: 'Deeper subreddit research and approved value-first community posting.',
    secret_env: 'PLUGIN_REDDIT_TOKEN',
    setup_url: 'https://www.reddit.com/prefs/apps',
    status: 'available',
    built_in: false,
    requested_by: null,
    request_reason: null,
  },
  {
    id: 'notion',
    name: 'Notion',
    category: 'Products & Docs',
    description: 'Build real sellable Notion templates, SOP packs, and automation databases.',
    secret_env: 'PLUGIN_NOTION_API_KEY',
    setup_url: 'https://www.notion.so/profile/integrations',
    status: 'available',
    built_in: false,
    requested_by: null,
    request_reason: null,
  },
  {
    id: 'google_drive',
    name: 'Google Drive / Sheets',
    category: 'Workspace',
    description: 'Save research docs, lead trackers, spreadsheets, and sellable packs directly in Drive.',
    secret_env: 'PLUGIN_GOOGLE_DRIVE_KEY',
    setup_url: 'https://console.cloud.google.com/apis/library/drive.googleapis.com',
    status: 'available',
    built_in: false,
    requested_by: null,
    request_reason: null,
  },
  {
    id: 'telegram',
    name: 'Telegram Alerts',
    category: 'Notifications',
    description: 'Send instant phone updates when the team finishes learning, hits a milestone, or needs a plugin.',
    secret_env: 'PLUGIN_TELEGRAM_BOT_TOKEN',
    setup_url: 'https://t.me/BotFather',
    status: 'available',
    built_in: false,
    requested_by: null,
    request_reason: null,
  },
  {
    id: 'discord',
    name: 'Discord Webhook',
    category: 'Notifications',
    description: 'Post live team huddles, builds, and plugin requests into your private Discord channel.',
    secret_env: 'PLUGIN_DISCORD_WEBHOOK',
    setup_url: 'https://discord.com/developers/docs/resources/webhook',
    status: 'available',
    built_in: false,
    requested_by: null,
    request_reason: null,
  },
  {
    id: 'store',
    name: 'Gumroad / LemonSqueezy',
    category: 'Revenue',
    description: 'Publish real digital products and track verified sales (zero monthly fee).',
    secret_env: 'PLUGIN_STORE_API_KEY',
    setup_url: 'https://app.gumroad.com/settings/advanced',
    status: 'available',
    built_in: false,
    requested_by: null,
    request_reason: null,
  },
  {
    id: 'x_twitter',
    name: 'X / Twitter',
    category: 'Distribution',
    description: 'Track trends and post approved launch threads.',
    secret_env: 'PLUGIN_X_API_KEY',
    setup_url: 'https://developer.x.com/',
    status: 'available',
    built_in: false,
    requested_by: null,
    request_reason: null,
  },
]);

export function createDefaultPluginsState() {
  return {
    schema_version: 1,
    updated_at: new Date().toISOString(),
    plugins: structuredClone(DEFAULT_PLUGINS),
  };
}

function hasPluginSecret(plugin, env = process.env) {
  if (!plugin?.secret_env) return true;
  if (String(env[plugin.secret_env] || '').trim()) return true;
  if (plugin.id === 'store' || plugin.id === 'gumroad') {
    return Boolean(String(env.PLUGIN_STORE_API_KEY || env.PLUGIN_GUMROAD_API_KEY || '').trim());
  }
  return false;
}

/**
 * Return plugins that are genuinely usable right now (built-in OR env secret present).
 */
export function getActivePluginCapabilities(pluginsState, env = process.env) {
  const list = Array.isArray(pluginsState?.plugins) ? pluginsState.plugins : DEFAULT_PLUGINS;
  return list.map((p) => {
    const hasSecret = hasPluginSecret(p, env);
    const live = p.built_in || (hasSecret && (p.status === 'connected' || Boolean(p.secret_env && String(env[p.secret_env] || '').trim())));
    return {
      id: p.id,
      name: p.name,
      category: p.category,
      status: live ? 'connected' : p.status,
      has_secret: hasSecret,
      secret_env: p.secret_env,
      description: p.description,
    };
  });
}

/**
 * Automatically promote any plugin whose GitHub Secret is present in env to `status: "connected"`
 * and persist `state/plugins.json` so the dashboard shows the live green Connected badge.
 */
export async function syncPluginSecretsState(repoRoot, pluginsState, env = process.env) {
  const next = structuredClone(pluginsState || createDefaultPluginsState());
  if (!Array.isArray(next.plugins)) next.plugins = structuredClone(DEFAULT_PLUGINS);
  let changed = false;
  const now = new Date().toISOString();

  for (const p of next.plugins) {
    if (p.built_in) continue;
    if (hasPluginSecret(p, env) && p.status !== 'connected') {
      p.status = 'connected';
      p.connected_at = now;
      changed = true;
    }
  }

  if (changed) {
    next.updated_at = now;
    await writeJsonAtomic(path.join(repoRoot, 'state', STATE_FILES.plugins), next);
  }
  return { changed, pluginsState: next };
}

/**
 * Record a bot's request for a plugin (built-in catalog or custom) and post an inline plugin card to chat.
 */
export async function recordPluginRequest({
  repoRoot,
  pluginsState,
  pluginId,
  pluginName,
  reason,
  category = 'Integration',
  setupUrl = '',
  requestedBy = 'ZeroLoop',
  senderColor = '#2dd4a0',
}) {
  const next = structuredClone(pluginsState || createDefaultPluginsState());
  if (!Array.isArray(next.plugins)) next.plugins = structuredClone(DEFAULT_PLUGINS);

  const cleanId = String(pluginId || pluginName || '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);

  if (!cleanId || !reason) return { updated: false, pluginsState: next, message: null };

  let plugin = next.plugins.find((p) => p.id === cleanId);
  if (plugin) {
    if (plugin.status === 'connected' || plugin.status === 'requested' || plugin.status === 'dismissed') {
      return { updated: false, pluginsState: next, message: null };
    }
    plugin.status = 'requested';
    plugin.requested_by = requestedBy;
    plugin.request_reason = String(reason).trim().slice(0, 260);
    plugin.requested_at = new Date().toISOString();
  } else {
    const secretEnv = `PLUGIN_${cleanId.toUpperCase()}_API_KEY`;
    plugin = {
      id: cleanId,
      name: String(pluginName || cleanId).trim().slice(0, 40),
      category: String(category || 'Custom').trim().slice(0, 24),
      description: String(reason).trim().slice(0, 200),
      secret_env: secretEnv,
      setup_url: /^https?:\/\//.test(String(setupUrl || '')) ? String(setupUrl).trim() : '',
      status: 'requested',
      built_in: false,
      requested_by: requestedBy,
      request_reason: String(reason).trim().slice(0, 260),
      requested_at: new Date().toISOString(),
    };
    next.plugins.push(plugin);
  }

  next.updated_at = new Date().toISOString();
  await writeJsonAtomic(path.join(repoRoot, 'state', STATE_FILES.plugins), next);

  const cardMsg = {
    id: `msg-plugin-${Date.now()}-${cleanId}`,
    timestamp: next.updated_at,
    role: 'assistant',
    mode: 'plugin_request',
    sender_name: requestedBy,
    sender_color: senderColor,
    plugin_id: plugin.id,
    plugin_name: plugin.name,
    plugin_category: plugin.category,
    secret_env: plugin.secret_env,
    setup_url: plugin.setup_url || '',
    text: plugin.request_reason,
  };

  await appendChatMessage(repoRoot, cardMsg);

  // Optional live ping via Telegram & Discord if connected
  await broadcastOwnerAlert(
    `🔌 ${requestedBy} requested plugin ${plugin.name}: ${plugin.request_reason}`,
    process.env
  );

  return { updated: true, pluginsState: next, message: cardMsg };
}

export async function notifyDiscordIfConfigured(text, env = process.env) {
  const url = String(env.PLUGIN_DISCORD_WEBHOOK || '').trim();
  if (!url || !url.startsWith('https://discord.com/api/webhooks/')) return false;
  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: String(text || '').slice(0, 1900) }),
    });
    return true;
  } catch {
    return false;
  }
}
