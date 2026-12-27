/**
 * ZeroLoop — Luxury Liquid-Glass Dynamic Island & 2-Mode Multi-Bot Chat
 *
 * - Floating Dynamic Island morphs open with spring physics into 4 clean panels:
 *   Pulse (Survival Vitality + Log Real Revenue + Pause), Team, Plugins, Vault.
 * - Main screen stays an ultra-clean 2-mode mobile chat ("Ask" / "Order · Idea").
 * - Zero hardcoded secrets: GitHub PAT is stored strictly on-device in localStorage.
 */

const REPO = 'amitairoee3-commits/ZeroLoop';
const BRANCH = 'main';
const TOKEN_KEY = 'zeroloop_gh_token_v1';
const SECRETS_URL = `https://github.com/${REPO}/settings/secrets/actions/new`;
const BOT_COLORS = ['#C8A04A', '#3B82B6', '#2A8C64', '#B5637A', '#7C6FB0', '#C47B17'];
const RING_CIRCUMFERENCE = 2 * Math.PI * 14.5; // ~91.1

const MODE_COPY = {
  ask: {
    hint: 'Ask what the team is learning or building',
    placeholder: 'Ask what the team is learning or building…',
  },
  order: {
    hint: 'Orders, ideas & team brainstorm',
    placeholder: 'Give an order, share an idea, or brainstorm…',
  },
};

const state = {
  mode: 'ask',
  islandExpanded: false,
  islandPanel: 'pulse',
  messages: [],
  config: { paused: false },
  ledger: { starting_capital_usd: 0, verified_revenue_usd: 0, spent_usd: 0, pending_spend_usd: 0, unlocked_budget_usd: 0, transactions: [] },
  metrics: { total_cycles: 0 },
  vitality: { generation: 1, vitality_hp: 84, tier: 'THRIVING', total_deaths: 0, cycles_without_revenue: 0 },
  playbooks: { brain_version: 1 },
  botsState: { schema_version: 1, team_huddle_turns: 3, bots: [] },
  pluginsState: { schema_version: 1, plugins: [] },
  artifactsIndex: { workspaces: [] },
  soulText: '',
  knowledgeText: '',
  waitingForReplyId: null,
  pollTimer: null,
  basePrefix: '.',
};

const $ = (id) => document.getElementById(id);

function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
}

function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* ignore */ }
}

function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { el.hidden = true; }, 3200);
}

function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function money(val) {
  const n = Number(val ?? 0);
  return '$' + (Number.isFinite(n) ? n : 0).toFixed(2);
}

function initials(name) {
  const clean = String(name || 'ZL').trim();
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

function formatTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function fromBase64Utf8(b64) {
  const bin = atob(b64.replace(/\s+/g, ''));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function toBase64Utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function parseJsonl(text) {
  return String(text || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function computeUnlocked(ledger) {
  const v = Math.round(Number(ledger?.verified_revenue_usd ?? 0) * 100);
  const s = Math.round(Number(ledger?.spent_usd ?? 0) * 100);
  const p = Math.round(Number(ledger?.pending_spend_usd ?? 0) * 100);
  return Math.max(0, v - s - p) / 100;
}

async function fetchStatic(relPath, asText = false) {
  const q = `?t=${Date.now()}`;
  const urls = [`./${relPath}${q}`, `../${relPath}${q}`];
  for (let i = 0; i < urls.length; i += 1) {
    try {
      const res = await fetch(urls[i], { cache: 'no-store' });
      if (res.ok) {
        if (i === 1) state.basePrefix = '..';
        return asText ? await res.text() : await res.json();
      }
    } catch { /* fallback */ }
  }
  return asText ? '' : null;
}

async function ghGetFile(filePath) {
  const token = getToken();
  const res = await fetch(
    `https://api.github.com/repos/${REPO}/contents/${filePath}?ref=${encodeURIComponent(BRANCH)}&t=${Date.now()}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
      },
      cache: 'no-store',
    }
  );
  if (!res.ok) throw new Error(`GitHub API HTTP ${res.status}`);
  const meta = await res.json();
  return { sha: meta.sha, content: fromBase64Utf8(meta.content || '') };
}

async function ghPutFile(filePath, content, sha, message) {
  const token = getToken();
  const res = await fetch(`https://api.github.com/repos/${REPO}/contents/${filePath}`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message,
      content: toBase64Utf8(content),
      branch: BRANCH,
      ...(sha ? { sha } : {}),
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Save failed (${res.status}): ${errText.slice(0, 120)}`);
  }
  return res.json();
}

async function refreshState() {
  const token = getToken();
  try {
    const loadJson = async (rel) => {
      if (token) {
        const f = await ghGetFile(rel).catch(() => null);
        return f ? JSON.parse(f.content) : null;
      }
      return fetchStatic(rel, false);
    };
    const loadText = async (rel) => {
      if (token) {
        const f = await ghGetFile(rel).catch(() => null);
        return f ? f.content : '';
      }
      return fetchStatic(rel, true);
    };

    const [
      chatRaw,
      config,
      ledger,
      metrics,
      vitality,
      playbooks,
      botsState,
      pluginsState,
      artifactsIndex,
      soulText,
      knowledgeText,
    ] = await Promise.all([
      loadText('state/chat.jsonl'),
      loadJson('state/config.json'),
      loadJson('state/ledger.json'),
      loadJson('state/metrics.json'),
      loadJson('state/vitality.json'),
      loadJson('state/playbooks.json'),
      loadJson('state/bots.json'),
      loadJson('state/plugins.json'),
      loadJson('state/artifacts_index.json'),
      loadText('state/SOUL.md'),
      loadText('state/knowledge.md'),
    ]);

    if (chatRaw) state.messages = parseJsonl(chatRaw);
    if (config) state.config = config;
    if (ledger) state.ledger = ledger;
    if (metrics) state.metrics = metrics;
    if (vitality) state.vitality = vitality;
    if (playbooks) state.playbooks = playbooks;
    if (botsState) state.botsState = botsState;
    if (pluginsState) state.pluginsState = pluginsState;
    if (artifactsIndex) state.artifactsIndex = artifactsIndex;
    if (soulText) state.soulText = soulText;
    if (knowledgeText) state.knowledgeText = knowledgeText;

    if (state.waitingForReplyId) {
      const gotReply = state.messages.some(
        (m) => m.role === 'assistant' && m.in_reply_to === state.waitingForReplyId
      );
      if (gotReply) {
        state.waitingForReplyId = null;
        stopPolling();
      }
    }

    renderAll();
  } catch (err) {
    console.warn('[zeroloop] refresh warning:', err.message);
  }
}

function tierToneClass(tier) {
  const t = String(tier || 'THRIVING').toUpperCase();
  if (t === 'CRITICAL' || t === 'FLATLINING' || t === 'DEAD') return 'critical';
  if (t === 'HUNGRY') return 'hungry';
  return 'thriving';
}

function renderIsland() {
  const paused = state.config?.paused === true;
  const hp = Math.max(0, Math.min(100, Math.round(Number(state.vitality?.vitality_hp ?? 84))));
  const tier = String(state.vitality?.tier || 'THRIVING').toUpperCase();
  const tone = tierToneClass(tier);
  const gen = Number(state.vitality?.generation ?? 1);
  const brainV = Number(state.playbooks?.brain_version ?? 1);
  const activeBots = (state.botsState?.bots || []).filter((b) => b.enabled !== false).length || 1;
  const requestedPlugins = (state.pluginsState?.plugins || []).filter((p) => p.status === 'requested').length;
  const unlocked = computeUnlocked(state.ledger);

  // Compact Pill Ring + Text
  const offset = RING_CIRCUMFERENCE * (1 - hp / 100);
  $('vital-arc').style.strokeDasharray = `${RING_CIRCUMFERENCE.toFixed(1)}`;
  $('vital-arc').style.strokeDashoffset = `${offset.toFixed(1)}`;
  $('vital-ring-wrap').className = `vital-ring-wrap ${tone}`;
  $('island-hp-num').textContent = String(hp);

  $('island-gen').textContent = `Gen ${gen}`;
  $('island-money').textContent = money(unlocked);

  const dot = $('island-tier-dot');
  dot.className = 'island-tier-dot';
  if (state.waitingForReplyId) dot.classList.add('working');
  else if (paused) dot.classList.add('paused');
  else if (tone !== 'thriving') dot.classList.add(tone);

  if (state.waitingForReplyId) {
    $('island-sub').textContent = 'Team thinking & researching…';
  } else if (paused) {
    $('island-sub').textContent = 'Paused · tap to resume';
  } else {
    $('island-sub').textContent = `${activeBots} bots · Brain v${brainV} · ${tier.toLowerCase()}`;
  }

  $('island-alert-jewel').hidden = Boolean(getToken()) && requestedPlugins === 0;
  $('plugins-tab-dot').hidden = requestedPlugins === 0;

  // Pulse Panel
  $('pulse-hp').textContent = `${hp}%`;
  $('pulse-tier').textContent = paused ? 'PAUSED' : tier;
  $('pulse-tier').className = `tier-pill ${tone}`;
  $('pulse-bar').style.width = `${hp}%`;
  $('pulse-bar').className = `survival-bar-fill ${tone}`;
  $('pulse-gen').textContent = `Gen ${gen}`;
  $('pulse-brain').textContent = `v${brainV}`;
  $('pulse-cycles').textContent = String(state.metrics?.total_cycles ?? 0);
  $('pulse-deaths').textContent = String(state.vitality?.total_deaths ?? 0);

  const pauseBtn = $('btn-toggle-pause');
  pauseBtn.textContent = paused ? 'Resume' : 'Pause';
  pauseBtn.classList.toggle('danger', !paused);

  const dryCycles = Number(state.vitality?.cycles_without_revenue ?? 0);
  $('pulse-note').textContent =
    dryCycles > 0
      ? `${dryCycles} consecutive cycle${dryCycles === 1 ? '' : 's'} at $0 revenue. Real sales restore HP & unlock budget — hitting 0% triggers extinction & Gen ${gen + 1} rebirth.`
      : 'Every cycle burns vitality. Real verified sales restore HP and unlock budget.';

  $('token-status').textContent = getToken() ? 'Connected on phone ✓' : 'Not connected';
}

function renderPluginCard(m) {
  const livePlugin = (state.pluginsState?.plugins || []).find((p) => p.id === m.plugin_id);
  const status = livePlugin?.status || 'requested';
  const badgeClass = status === 'connected' ? 'connected' : '';
  const statusLabel = status === 'connected' ? 'Connected' : status === 'dismissed' ? 'Skipped' : 'Requested';
  const secretEnv = livePlugin?.secret_env || m.secret_env || '';
  const setupUrl = livePlugin?.setup_url || m.setup_url || '';

  return `
    <div class="plugin-card" data-plugin-card="${escapeHtml(m.plugin_id)}">
      <div class="plugin-card-head">
        <div class="plugin-card-title">
          <span>🔌 ${escapeHtml(m.plugin_name || m.plugin_id)}</span>
          <span class="plugin-badge ${badgeClass}">${statusLabel}</span>
        </div>
        <span class="muted">${escapeHtml(m.sender_name || 'Team')}</span>
      </div>
      <p class="plugin-reason" dir="auto">${escapeHtml(m.text || '')}</p>
      ${
        secretEnv && status !== 'connected'
          ? `<div class="plugin-secret">
               <span>Secret: <strong>${escapeHtml(secretEnv)}</strong></span>
               <button type="button" class="mini-pill" data-copy-secret="${escapeHtml(secretEnv)}">Copy</button>
             </div>`
          : ''
      }
      <div class="plugin-actions">
        ${setupUrl && status !== 'connected' ? `<a class="plugin-btn" href="${escapeHtml(setupUrl)}" target="_blank" rel="noopener">Get Free Key</a>` : ''}
        ${secretEnv && status !== 'connected' ? `<a class="plugin-btn" href="${SECRETS_URL}" target="_blank" rel="noopener">Add Secret</a>` : ''}
        ${status === 'requested' ? `<button type="button" class="plugin-btn primary" data-plugin-status="connected" data-plugin-id="${escapeHtml(m.plugin_id)}">Mark Connected</button>` : ''}
        ${status === 'requested' ? `<button type="button" class="plugin-btn" data-plugin-status="dismissed" data-plugin-id="${escapeHtml(m.plugin_id)}">Skip</button>` : ''}
      </div>
    </div>`;
}

function renderMessages() {
  const el = $('messages');
  const shouldStick = el.scrollHeight - el.scrollTop - el.clientHeight < 140 || el.children.length === 0;

  const html = state.messages
    .map((m) => {
      if (m.mode === 'plugin_request') return renderPluginCard(m);

      if (m.mode === 'status') {
        return `
          <div class="msg status">
            <div class="bubble" dir="auto">${escapeHtml(m.text)}</div>
          </div>`;
      }

      const isUser = m.role === 'user';
      const isTeam = m.mode === 'team';
      const modeClass = isTeam ? 'team' : m.mode === 'order' ? 'order' : 'ask';
      const label = isTeam ? 'Team' : m.mode === 'order' ? 'Order · Idea' : 'Ask';
      const senderColor = m.sender_color || (isTeam ? '#3B82B6' : '#C8A04A');
      const senderName = !isUser ? m.sender_name || 'ZeroLoop' : '';

      return `
        <div class="msg ${isUser ? 'user' : 'assistant'} ${modeClass}" style="--sender-color:${escapeHtml(senderColor)}">
          <div class="bubble" dir="auto">${escapeHtml(m.text)}</div>
          <div class="meta">
            ${senderName ? `<span class="bot-avatar">${escapeHtml(initials(senderName))}</span><span class="sender-name">${escapeHtml(senderName)}</span>` : ''}
            <span class="tag ${modeClass}">${label}</span>
            <span>${escapeHtml(formatTime(m.timestamp))}</span>
          </div>
        </div>`;
    })
    .join('');

  const waitingHtml = state.waitingForReplyId
    ? `
      <div class="msg assistant">
        <div class="bubble"><div class="typing" aria-label="Team is replying"><span></span><span></span><span></span></div></div>
      </div>`
    : '';

  el.innerHTML = html + waitingHtml;

  el.querySelectorAll('[data-copy-secret]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.copySecret);
        showToast(`Copied ${btn.dataset.copySecret}`);
      } catch {
        showToast(btn.dataset.copySecret);
      }
    });
  });

  el.querySelectorAll('[data-plugin-status]').forEach((btn) => {
    btn.addEventListener('click', () => updatePluginStatus(btn.dataset.pluginId, btn.dataset.pluginStatus));
  });

  if (shouldStick) el.scrollTop = el.scrollHeight;
}

function renderTeam() {
  const bots = state.botsState?.bots || [];
  const activeCount = bots.filter((b) => b.enabled !== false).length;
  $('team-count').textContent = `${activeCount} active`;

  const list = $('team-list');
  list.innerHTML = bots
    .map(
      (b) => `
      <div class="item-row">
        <div class="item-left">
          <span class="bot-jewel" style="background:${escapeHtml(b.color || '#C8A04A')}"></span>
          <div class="item-text">
            <strong>${escapeHtml(b.name)}${b.is_lead ? ' · Lead' : ''}</strong>
            <span>${escapeHtml(b.role)} · ${escapeHtml((b.api_key_env || 'LLM_API_KEY').replace('LLM_API_', ''))}</span>
          </div>
        </div>
        <div class="item-actions">
          <button type="button" class="mini-pill ${b.enabled === false ? 'off' : 'on'}" data-toggle-bot="${escapeHtml(b.id)}">${b.enabled === false ? 'Off' : 'On'}</button>
          ${!b.is_lead ? `<button type="button" class="mini-pill danger" data-remove-bot="${escapeHtml(b.id)}">×</button>` : ''}
        </div>
      </div>`
    )
    .join('');

  list.querySelectorAll('[data-toggle-bot]').forEach((btn) => {
    btn.addEventListener('click', () =>
      updateBotList((curr) => {
        const target = curr.bots.find((x) => x.id === btn.dataset.toggleBot);
        if (target) target.enabled = target.enabled === false;
        return curr;
      }, 'Updated bot status.')
    );
  });

  list.querySelectorAll('[data-remove-bot]').forEach((btn) => {
    btn.addEventListener('click', () =>
      updateBotList((curr) => {
        curr.bots = curr.bots.filter((x) => x.id !== btn.dataset.removeBot);
        return curr;
      }, 'Removed bot from team.')
    );
  });
}

function renderPlugins() {
  const plugins = state.pluginsState?.plugins || [];
  const connected = plugins.filter((p) => p.status === 'connected').length;
  const requested = plugins.filter((p) => p.status === 'requested').length;
  $('plugins-count').textContent = requested ? `${connected} on · ${requested} req` : `${connected} connected`;

  const list = $('plugins-list');
  list.innerHTML = plugins
    .map((p) => {
      const cls = p.status === 'connected' ? 'on' : p.status === 'requested' ? 'req' : 'off';
      const label = p.status === 'connected' ? 'On' : p.status === 'requested' ? 'Connect' : 'Enable';
      return `
      <div class="item-row">
        <div class="item-left">
          <div class="item-text">
            <strong>${escapeHtml(p.name)}</strong>
            <span>${escapeHtml(p.category)}${p.secret_env ? ` · ${escapeHtml(p.secret_env)}` : ''}</span>
          </div>
        </div>
        <div class="item-actions">
          ${
            p.built_in
              ? `<span class="mini-pill on">Built-in</span>`
              : `<button type="button" class="mini-pill ${cls}" data-plug-toggle="${escapeHtml(p.id)}">${label}</button>`
          }
          ${
            !p.built_in && p.secret_env && p.status !== 'connected'
              ? `<a class="mini-pill" href="${escapeHtml(p.setup_url || SECRETS_URL)}" target="_blank" rel="noopener">Key</a>`
              : ''
          }
        </div>
      </div>`;
    })
    .join('');

  list.querySelectorAll('[data-plug-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = (state.pluginsState?.plugins || []).find((p) => p.id === btn.dataset.plugToggle);
      if (!target) return;
      updatePluginStatus(target.id, target.status === 'connected' ? 'available' : 'connected');
    });
  });
}

function renderVault() {
  const workspaces = state.artifactsIndex?.workspaces || [];
  $('vault-count').textContent = `${workspaces.length} project${workspaces.length === 1 ? '' : 's'}`;

  const list = $('vault-apps-list');
  if (!workspaces.length) {
    list.innerHTML = `<div class="muted" style="text-align:center;padding:12px;">No projects built yet.</div>`;
    return;
  }

  list.innerHTML = [...workspaces]
    .reverse()
    .map((w) => {
      const liveEntry = w.entry_url
        ? `${state.basePrefix}/${w.entry_url.replace(/^workspaces\//, 'apps/')}`
        : `https://github.com/${REPO}/tree/${BRANCH}/workspaces/${w.experiment_id}`;
      return `
      <div class="item-row">
        <div class="item-left">
          <div class="item-text">
            <strong>${escapeHtml(w.title || w.experiment_id)}</strong>
            <span>${escapeHtml(w.experiment_id)} · ${w.file_count} files</span>
          </div>
        </div>
        <div class="item-actions">
          <a class="mini-pill on" href="${escapeHtml(liveEntry)}" target="_blank" rel="noopener">Open</a>
        </div>
      </div>`;
    })
    .join('');
}

function renderAll() {
  renderIsland();
  renderMessages();
  renderTeam();
  renderPlugins();
  renderVault();
}

function setIslandExpanded(expanded) {
  state.islandExpanded = Boolean(expanded);
  const island = $('dynamic-island');
  island.dataset.expanded = String(state.islandExpanded);
  $('island-toggle').setAttribute('aria-expanded', String(state.islandExpanded));
  $('island-expanded').hidden = !state.islandExpanded;
  $('island-scrim').hidden = !state.islandExpanded;
}

function setIslandPanel(panelName) {
  state.islandPanel = panelName;
  document.querySelectorAll('.island-tab').forEach((btn) => {
    const active = btn.dataset.panel === panelName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.island-panel').forEach((sec) => {
    sec.classList.toggle('active', sec.id === `panel-${panelName}`);
  });
}

function setMode(mode) {
  state.mode = mode === 'order' ? 'order' : 'ask';
  const isOrder = state.mode === 'order';
  $('mode-ask').classList.toggle('active', !isOrder);
  $('mode-ask').setAttribute('aria-selected', String(!isOrder));
  $('mode-order').classList.toggle('active', isOrder);
  $('mode-order').setAttribute('aria-selected', String(isOrder));
  $('mode-hint').textContent = MODE_COPY[state.mode].hint;
  $('chat-input').placeholder = MODE_COPY[state.mode].placeholder;
  $('btn-send').classList.toggle('order-mode', isOrder);
}

function startPolling() {
  stopPolling();
  let ticks = 0;
  state.pollTimer = setInterval(async () => {
    ticks += 1;
    await refreshState();
    if (!state.waitingForReplyId || ticks >= 35) {
      if (ticks >= 35) {
        state.waitingForReplyId = null;
        renderIsland();
        renderMessages();
      }
      stopPolling();
    }
  }, 3000);
}

function stopPolling() {
  if (state.pollTimer) {
    clearInterval(state.pollTimer);
    state.pollTimer = null;
  }
}

async function handleSend(e) {
  e.preventDefault();
  const input = $('chat-input');
  const text = input.value.trim();
  if (!text) return;

  if (!getToken()) {
    setIslandExpanded(true);
    setIslandPanel('vault');
    showToast('Save your GitHub token once in Vault to chat live.');
    return;
  }

  const msg = {
    id: `msg-user-${Date.now()}`,
    timestamp: new Date().toISOString(),
    role: 'user',
    mode: state.mode,
    text,
  };

  input.value = '';
  input.style.height = 'auto';
  $('btn-send').disabled = true;

  state.messages.push(msg);
  state.waitingForReplyId = msg.id;
  renderIsland();
  renderMessages();

  try {
    const file = await ghGetFile('state/chat.jsonl');
    const updated = `${file.content.trimEnd()}${file.content.trim() ? '\n' : ''}${JSON.stringify(msg)}\n`;
    await ghPutFile('state/chat.jsonl', updated, file.sha, `chat(${msg.mode}): message from phone`);
    startPolling();
  } catch (err) {
    state.messages = state.messages.filter((m) => m.id !== msg.id);
    state.waitingForReplyId = null;
    input.value = text;
    renderIsland();
    renderMessages();
    showToast(err.message);
  } finally {
    $('btn-send').disabled = false;
  }
}

async function handleTogglePause() {
  if (!getToken()) {
    setIslandPanel('vault');
    showToast('Save your GitHub token first in Vault.');
    return;
  }
  try {
    const file = await ghGetFile('state/config.json');
    const cfg = JSON.parse(file.content);
    cfg.paused = !cfg.paused;
    cfg.updated_at = new Date().toISOString();
    await ghPutFile(
      'state/config.json',
      `${JSON.stringify(cfg, null, 2)}\n`,
      file.sha,
      `chore(zeroloop): ${cfg.paused ? 'pause' : 'resume'} from phone`
    );
    state.config = cfg;
    renderIsland();
    showToast(cfg.paused ? 'ZeroLoop paused.' : 'ZeroLoop back alive.');
  } catch (err) {
    showToast(err.message);
  }
}

async function handleRevenueSubmit(e) {
  e.preventDefault();
  if (!getToken()) {
    setIslandPanel('vault');
    showToast('Save your GitHub token first in Vault.');
    return;
  }
  const amount = Number($('rev-amount').value);
  const source = $('rev-source').value.trim();
  const ref = $('rev-ref').value.trim();
  if (!Number.isFinite(amount) || amount <= 0 || !source || !ref) return;

  try {
    const file = await ghGetFile('state/ledger.json');
    const ledger = JSON.parse(file.content);
    if (ledger.transactions.some((tx) => tx.type === 'verified_revenue' && tx.reference_id === ref)) {
      showToast('Duplicate receipt ID rejected.');
      return;
    }
    const now = new Date().toISOString();
    const rounded = Math.round(amount * 100) / 100;
    ledger.verified_revenue_usd = Math.round((Number(ledger.verified_revenue_usd || 0) + rounded) * 100) / 100;
    ledger.unlocked_budget_usd = computeUnlocked(ledger);
    ledger.updated_at = now;
    ledger.transactions.push({
      id: `tx-${ledger.transactions.length + 1}-${Date.now()}`,
      timestamp: now,
      type: 'verified_revenue',
      amount_usd: rounded,
      source,
      reference_id: ref,
      verification_type: 'user_dashboard',
      verified_by: 'human',
      note: 'Logged via Dynamic Island',
    });
    await ghPutFile(
      'state/ledger.json',
      `${JSON.stringify(ledger, null, 2)}\n`,
      file.sha,
      `revenue: verified +$${rounded.toFixed(2)} from ${source}`
    );
    state.ledger = ledger;
    e.target.reset();
    renderIsland();
    showToast(`Logged +${money(rounded)}! Team vitality will recharge on next wake.`);
  } catch (err) {
    showToast(err.message);
  }
}

async function updatePluginStatus(pluginId, status) {
  if (!getToken()) {
    setIslandExpanded(true);
    setIslandPanel('vault');
    showToast('Save your GitHub token first in Vault.');
    return;
  }
  try {
    const file = await ghGetFile('state/plugins.json');
    const curr = JSON.parse(file.content);
    const target = curr.plugins.find((p) => p.id === pluginId);
    if (!target) return;
    target.status = status;
    curr.updated_at = new Date().toISOString();
    await ghPutFile(
      'state/plugins.json',
      `${JSON.stringify(curr, null, 2)}\n`,
      file.sha,
      `chore(zeroloop): plugin ${pluginId} -> ${status}`
    );
    state.pluginsState = curr;
    renderAll();
    showToast(
      status === 'connected'
        ? `${target.name} connected! Ensure ${target.secret_env || 'its secret'} is in GitHub Secrets.`
        : `${target.name} updated.`
    );
  } catch (err) {
    showToast(err.message);
  }
}

async function updateBotList(mutator, toastOk) {
  if (!getToken()) {
    setIslandPanel('vault');
    showToast('Save your GitHub token first in Vault.');
    return;
  }
  try {
    const file = await ghGetFile('state/bots.json');
    const curr = JSON.parse(file.content);
    const updated = mutator(structuredClone(curr));
    updated.updated_at = new Date().toISOString();
    await ghPutFile(
      'state/bots.json',
      `${JSON.stringify(updated, null, 2)}\n`,
      file.sha,
      'chore(zeroloop): update bot team roster'
    );
    state.botsState = updated;
    renderTeam();
    renderIsland();
    showToast(toastOk);
  } catch (err) {
    showToast(err.message);
  }
}

function openDocModal(title, content) {
  $('doc-modal-title').textContent = title;
  $('doc-modal-body').textContent = content || 'No content yet.';
  $('doc-modal').hidden = false;
}

function closeDocModal() {
  $('doc-modal').hidden = true;
}

function bindEvents() {
  $('island-toggle').addEventListener('click', () => setIslandExpanded(!state.islandExpanded));
  $('island-collapse').addEventListener('click', () => setIslandExpanded(false));
  $('island-scrim').addEventListener('click', () => setIslandExpanded(false));

  document.querySelectorAll('.island-tab').forEach((btn) => {
    btn.addEventListener('click', () => setIslandPanel(btn.dataset.panel));
  });

  $('mode-ask').addEventListener('click', () => setMode('ask'));
  $('mode-order').addEventListener('click', () => setMode('order'));
  $('chat-form').addEventListener('submit', handleSend);

  const input = $('chat-input');
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 112)}px`;
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      $('chat-form').requestSubmit();
    }
  });

  $('btn-toggle-pause').addEventListener('click', handleTogglePause);
  $('revenue-form').addEventListener('submit', handleRevenueSubmit);

  $('add-bot-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('bot-name').value.trim();
    const role = $('bot-role').value.trim();
    const apiKeyEnv = $('bot-key-slot').value;
    if (!name || !role) return;

    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `bot-${Date.now()}`;
    await updateBotList((curr) => {
      if (curr.bots.some((b) => b.id === id)) throw new Error(`Bot "${name}" already exists.`);
      const color = BOT_COLORS[curr.bots.length % BOT_COLORS.length];
      curr.bots.push({
        id,
        name,
        role,
        personality: `Sharp survival-driven teammate specializing in ${role}. Researches deeply before building and refuses generic filler.`,
        color,
        api_key_env: apiKeyEnv,
        is_lead: false,
        enabled: true,
      });
      return curr;
    }, `${name} joined the team!`);
    e.target.reset();
  });

  $('token-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const val = $('gh-token').value.trim();
    if (!val) return;
    setToken(val);
    $('gh-token').value = '';
    setIslandExpanded(false);
    renderIsland();
    refreshState();
    showToast('Connected! You can chat live now.');
  });

  $('btn-clear-token').addEventListener('click', () => {
    setToken('');
    $('gh-token').value = '';
    renderIsland();
    showToast('Token removed from this phone.');
  });

  $('btn-read-soul').addEventListener('click', () => openDocModal('SOUL.md — Living Identity', state.soulText));
  $('btn-read-knowledge').addEventListener('click', () => openDocModal('Knowledge Base', state.knowledgeText));
  $('btn-close-doc').addEventListener('click', closeDocModal);
  $('doc-modal-bg').addEventListener('click', closeDocModal);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('doc-modal').hidden) closeDocModal();
      else if (state.islandExpanded) setIslandExpanded(false);
    }
  });

  setInterval(() => {
    if (!document.hidden && !state.waitingForReplyId) refreshState();
  }, 25000);
}

bindEvents();
setMode('ask');
refreshState();
