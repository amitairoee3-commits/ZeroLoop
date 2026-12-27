/**
 * ZeroLoop Live Plugin Connectors (Zero External Dependencies)
 *
 * Activates real external APIs the moment a PLUGIN_* secret is configured in GitHub Secrets:
 * - Gumroad / Store API (PLUGIN_STORE_API_KEY): pulls REAL settled sales & auto-verifies ledger revenue!
 * - Telegram Bot API (PLUGIN_TELEGRAM_BOT_TOKEN + PLUGIN_TELEGRAM_CHAT_ID): sends instant phone alerts
 * - Discord Webhook (PLUGIN_DISCORD_WEBHOOK): posts milestones, births/deaths, and plugin requests
 * - Notion API (PLUGIN_NOTION_API_KEY): searches workspace pages & creates real deliverable docs
 * - Resend / Email API (PLUGIN_EMAIL_KEY): executes ONLY human-approved email items
 * - YouTube Data API (PLUGIN_YOUTUBE_API_KEY): delegated through research.js
 *
 * All connectors fail gracefully, enforce timeouts, and never leak credentials.
 */

const UA = 'ZeroLoop-Connectors/3.0';

async function fetchJsonSafe(url, options = {}, timeoutMs = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      headers: { 'User-Agent': UA, ...(options.headers || {}) },
      signal: controller.signal,
    });
    const text = await res.text().catch(() => '');
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text.slice(0, 300) }; }
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    return { ok: false, status: 0, error: err.message };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Pull full non-secret live snapshot from Gumroad API (/v2/user, /v2/products, /v2/sales).
 * Never exposes or returns the access token.
 */
export async function fetchGumroadStoreSnapshot(env = process.env) {
  const token = String(
    env.PLUGIN_STORE_API_KEY || env.PLUGIN_GUMROAD_API_KEY || ''
  ).trim();
  if (!token) {
    return {
      connected: false,
      ok: false,
      provider: 'Gumroad',
      store_name: null,
      store_url: null,
      products: [],
      sales: [],
      checked_at: new Date().toISOString(),
    };
  }

  const q = encodeURIComponent(token);
  const [userRes, prodRes, salesRes] = await Promise.all([
    fetchJsonSafe(`https://api.gumroad.com/v2/user?access_token=${q}`),
    fetchJsonSafe(`https://api.gumroad.com/v2/products?access_token=${q}`),
    fetchJsonSafe(`https://api.gumroad.com/v2/sales?access_token=${q}`),
  ]);

  const user = userRes.ok && userRes.data?.user ? userRes.data.user : null;
  const rawProducts = prodRes.ok && Array.isArray(prodRes.data?.products) ? prodRes.data.products : [];
  const rawSales = salesRes.ok && Array.isArray(salesRes.data?.sales) ? salesRes.data.sales : [];

  const products = rawProducts.slice(0, 20).map((p) => ({
    id: String(p.id || ''),
    name: String(p.name || 'Untitled Product').slice(0, 120),
    price_usd: Math.round(Number(p.price || 0)) / 100,
    formatted_price: String(p.formatted_price || `$${(Number(p.price || 0) / 100).toFixed(2)}`),
    short_url: String(p.short_url || ''),
    published: Boolean(p.published),
    sales_count: Number(p.sales_count || 0),
    sales_usd_cents: Number(p.sales_usd_cents || 0),
    summary: String(p.custom_summary || p.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200),
  }));

  const sales = rawSales
    .filter((s) => !s.refunded && !s.disputed && Number(s.price) > 0)
    .map((s) => ({
      amountUsd: Math.round(Number(s.price)) / 100,
      source: 'Gumroad',
      referenceId: String(s.id || s.order_id),
      note: `Verified sale: ${String(s.product_name || 'Digital Product').slice(0, 80)}`,
      timestamp: s.created_at || new Date().toISOString(),
    }));

  return {
    connected: true,
    ok: Boolean(userRes.ok || prodRes.ok || salesRes.ok),
    provider: 'Gumroad',
    store_name: user?.name ? String(user.name).slice(0, 80) : null,
    store_url: user?.url ? String(user.url).slice(0, 160) : null,
    products,
    sales,
    total_products: products.length,
    total_sales_count: sales.length,
    checked_at: new Date().toISOString(),
  };
}

/**
 * Sync REAL settled sales from Gumroad API if PLUGIN_STORE_API_KEY or PLUGIN_GUMROAD_API_KEY is configured.
 * Returns array of { amountUsd, source, referenceId, note, timestamp } for ledger verification.
 */
export async function fetchVerifiedStoreSales(env = process.env) {
  const snap = await fetchGumroadStoreSnapshot(env);
  return {
    connected: snap.connected,
    ok: snap.ok,
    sales: snap.sales,
    snapshot: snap,
  };
}

/**
 * Send a live Telegram message to owner if PLUGIN_TELEGRAM_BOT_TOKEN & PLUGIN_TELEGRAM_CHAT_ID are set.
 */
export async function notifyTelegram(text, env = process.env) {
  const token = String(env.PLUGIN_TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = String(env.PLUGIN_TELEGRAM_CHAT_ID || '').trim();
  if (!token || !chatId) return { sent: false, reason: 'unconfigured' };

  const res = await fetchJsonSafe(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: String(text || '').slice(0, 3800),
      disable_web_page_preview: true,
    }),
  });
  return { sent: res.ok, status: res.status };
}

/**
 * Send a live Discord webhook update if PLUGIN_DISCORD_WEBHOOK is configured.
 */
export async function notifyDiscord(text, env = process.env) {
  const url = String(env.PLUGIN_DISCORD_WEBHOOK || '').trim();
  if (!url || !url.startsWith('https://discord.com/api/webhooks/')) {
    return { sent: false, reason: 'unconfigured' };
  }
  const res = await fetchJsonSafe(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: String(text || '').slice(0, 1900) }),
  });
  return { sent: res.ok, status: res.status };
}

/**
 * Broadcast an important event (vitality alert, rebirth, real sale, plugin request) to all connected alert plugins.
 */
export async function broadcastOwnerAlert(text, env = process.env) {
  const [tg, dc] = await Promise.all([
    notifyTelegram(text, env),
    notifyDiscord(text, env),
  ]);
  return { telegram: tg.sent, discord: dc.sent };
}

/**
 * Search Notion workspace when PLUGIN_NOTION_API_KEY is connected.
 */
export async function searchNotionPages(query, env = process.env) {
  const key = String(env.PLUGIN_NOTION_API_KEY || '').trim();
  if (!key) return { connected: false, results: [] };
  const res = await fetchJsonSafe('https://api.notion.com/v1/search', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Notion-Version': '2022-06-28',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query: String(query || '').slice(0, 100), page_size: 5 }),
  });
  const results = Array.isArray(res.data?.results)
    ? res.data.results.map((p) => ({
        id: p.id,
        url: p.url,
        object: p.object,
      }))
    : [];
  return { connected: true, ok: res.ok, results };
}

/**
 * Verify Canva Connect token health if PLUGIN_CANVA_API_KEY is set.
 */
export async function checkCanvaConnection(env = process.env) {
  const key = String(env.PLUGIN_CANVA_API_KEY || '').trim();
  if (!key) return { connected: false };
  const res = await fetchJsonSafe('https://api.canva.com/rest/v1/users/me', {
    headers: { Authorization: `Bearer ${key}` },
  });
  return { connected: true, ok: res.ok, status: res.status };
}
