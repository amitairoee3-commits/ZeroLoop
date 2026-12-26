/**
 * ZeroLoop Minimal 2-Mode Multi-Bot Mobile Chat + Plugin Cards
 *
 * Mode 1: "ask"   — Read-only questions about what the team is learning & working on.
 * Mode 2: "order" — Orders, ideas, and brainstorming with ZeroLoop + Nova.
 *
 * Bots can request plugins (Canva, YouTube, Gmail, Reddit, Notion, Telegram, etc.)
 * as inline 1-tap cards right inside the chat. Secrets live strictly in GitHub
 * Actions Secrets — never in browser localStorage.
 */

const REPO = 'amitairoee3-commits/ZeroLoop';
const BRANCH = 'main';
const TOKEN_KEY = 'zeroloop_gh_token_v1';
const SECRETS_URL = `https://github.com/${REPO}/settings/secrets/actions/new`;
const BOT_COLORS = ['#63aee8', '#e8b04a', '#e07a9a', '#6cc8c0', '#b59ef0', '#2dd4a0'];

const MODE_COPY = {
  ask: {
    hint: "Ask about what they're working on",
    placeholder: 'Ask what the team is learning or building…',
  },
  order: {
    hint: 'Orders, ideas & team brainstorm',
    placeholder: 'Give an order, share an idea, or brainstorm…',
  },
};

const state = {
  mode: 'ask',
  messages: [],
  config: { paused: false },
  botsState: { schema_version: 1, team_huddle_turns: 3, bots: [] },
  pluginsState: { schema_version: 1, plugins: [] },
  activeTitle: 'Research',
  unlockedUsd: 0,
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
  showToast._t = setTimeout(() => { el.hidden = true; }, 3000);
}

function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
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
    let chatRaw = '';
    let config = null;
    let experiments = null;
    let ledger = null;
    let botsState = null;
    let pluginsState = null;

    if (token) {
      const [cFile, cfgFile, expFile, ledFile, botsFile, plugFile] = await Promise.all([
        ghGetFile('state/chat.jsonl').catch(() => ({ content: '' })),
        ghGetFile('state/config.json').catch(() => null),
        ghGetFile('state/experiments.json').catch(() => null),
        ghGetFile('state/ledger.json').catch(() => null),
        ghGetFile('state/bots.json').catch(() => null),
        ghGetFile('state/plugins.json').catch(() => null),
      ]);
      chatRaw = cFile.content;
      config = cfgFile ? JSON.parse(cfgFile.content) : null;
      experiments = expFile ? JSON.parse(expFile.content) : null;
      ledger = ledFile ? JSON.parse(ledFile.content) : null;
      botsState = botsFile ? JSON.parse(botsFile.content) : null;
      pluginsState = plugFile ? JSON.parse(plugFile.content) : null;
    } else {
      const [cText, cfg, exp, led, bots, plug] = await Promise.all([
        fetchStatic('state/chat.jsonl', true),
        fetchStatic('state/config.json'),
        fetchStatic('state/experiments.json'),
        fetchStatic('state/ledger.json'),
        fetchStatic('state/bots.json'),
        fetchStatic('state/plugins.json'),
      ]);
      chatRaw = cText;
      config = cfg;
      experiments = exp;
      ledger = led;
      botsState = bots;
      pluginsState = plug;
    }

    if (chatRaw) state.messages = parseJsonl(chatRaw);
    if (config) state.config = config;
    if (botsState) state.botsState = botsState;
    if (pluginsState) state.pluginsState = pluginsState;
    if (ledger) state.unlockedUsd = Number(ledger.unlocked_budget_usd ?? 0);

    if (experiments?.experiments?.length) {
      const active = experiments.experiments.find((e) => e.id === experiments.active_experiment_id);
      if (active) {
        state.activeTitle = (active.title || active.id).split('—')[0].trim();
        $('link-app').href = `${state.basePrefix}/${active.asset_path}index.html`;
      } else {
        state.activeTitle = 'Researching';
      }
    }

    if (state.waitingForReplyId) {
      const gotReply = state.messages.some(
        (m) => m.role === 'assistant' && m.in_reply_to === state.waitingForReplyId
      );
      if (gotReply) {
        state.waitingForReplyId = null;
        stopPolling();
      }
    }

    renderHeader();
    renderMessages();
    renderTeam();
    renderPlugins();
  } catch (err) {
    console.warn('[chat] refresh warning:', err.message);
  }
}

function renderHeader() {
  const paused = state.config.paused === true;
  const activeBots = (state.botsState?.bots || []).filter((b) => b.enabled !== false).length || 1;
  const requestedCount = (state.pluginsState?.plugins || []).filter((p) => p.status === 'requested').length;
  const dot = $('status-dot');
  const subtitle = $('status-subtitle');

  dot.classList.toggle('paused', paused);
  dot.classList.toggle('working', Boolean(state.waitingForReplyId));

  if (state.waitingForReplyId) {
    subtitle.textContent = 'Team thinking…';
  } else if (paused) {
    subtitle.textContent = 'Paused · tap settings to resume';
  } else {
    const botLabel = activeBots === 1 ? '1 bot' : `${activeBots} bots`;
    const reqTag = requestedCount ? ` · ${requestedCount} plugin req` : '';
    subtitle.textContent = `Alive · ${botLabel} · $${state.unlockedUsd.toFixed(2)}${reqTag}`;
  }

  $('connect-dot').hidden = Boolean(getToken()) && requestedCount === 0;
  $('pause-label').textContent = paused ? 'Engine Paused' : 'Engine Running';
  const pauseBtn = $('btn-toggle-pause');
  pauseBtn.textContent = paused ? 'Resume' : 'Pause';
  pauseBtn.classList.toggle('resume', paused);
}

function renderPluginCard(m) {
  const livePlugin = (state.pluginsState?.plugins || []).find((p) => p.id === m.plugin_id);
  const status = livePlugin?.status || 'requested';
  const badgeClass = status === 'connected' ? 'connected' : status === 'requested' ? 'requested' : '';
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
               <button type="button" class="mini-btn" data-copy-secret="${escapeHtml(secretEnv)}">Copy</button>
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
  const shouldStick = el.scrollHeight - el.scrollTop - el.clientHeight < 120 || el.children.length === 0;

  const html = state.messages
    .map((m) => {
      if (m.mode === 'plugin_request') {
        return renderPluginCard(m);
      }

      if (m.mode === 'status') {
        return `
          <div class="msg status">
            <div class="bubble" dir="auto">${escapeHtml(m.text)}</div>
          </div>`;
      }

      const isUser = m.role === 'user';
      const isTeam = m.mode === 'team';
      const modeClass = isTeam ? 'team' : m.mode === 'order' ? 'order' : 'ask';
      const label = isTeam ? 'Team' : m.mode === 'order' ? 'Order / Idea' : 'Ask';
      const senderColor = m.sender_color || (isTeam ? '#63aee8' : '#2dd4a0');
      const senderName = !isUser && m.sender_name ? m.sender_name : '';

      return `
        <div class="msg ${isUser ? 'user' : 'assistant'} ${modeClass}" style="--sender-color:${escapeHtml(senderColor)}">
          <div class="bubble" dir="auto">${escapeHtml(m.text)}</div>
          <div class="meta">
            ${senderName ? `<span class="sender-name">${escapeHtml(senderName)}</span>` : ''}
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

function renderPlugins() {
  const plugins = state.pluginsState?.plugins || [];
  const connected = plugins.filter((p) => p.status === 'connected').length;
  const requested = plugins.filter((p) => p.status === 'requested').length;
  $('plugins-count').textContent = requested ? `${connected} on · ${requested} req` : `${connected} connected`;

  const list = $('plugins-list');
  list.innerHTML = plugins
    .map((p) => {
      const badgeClass = p.status === 'connected' ? 'connected' : p.status === 'requested' ? 'requested' : '';
      return `
      <div class="bot-row">
        <div class="bot-info">
          <div class="bot-text">
            <strong>${escapeHtml(p.name)}</strong>
            <span>${escapeHtml(p.category)}${p.secret_env ? ` · ${escapeHtml(p.secret_env)}` : ''}</span>
          </div>
        </div>
        <div class="bot-actions">
          ${
            p.built_in
              ? `<span class="plugin-badge connected">Built-in</span>`
              : `<button type="button" class="mini-btn ${p.status === 'connected' ? '' : 'off'}" data-plug-toggle="${escapeHtml(p.id)}">${p.status === 'connected' ? 'On' : p.status === 'requested' ? 'Connect' : 'Enable'}</button>`
          }
          ${
            !p.built_in && p.secret_env && p.status !== 'connected'
              ? `<a class="mini-btn" style="text-decoration:none;" href="${escapeHtml(p.setup_url || SECRETS_URL)}" target="_blank" rel="noopener">Key</a>`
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
      const nextStatus = target.status === 'connected' ? 'available' : 'connected';
      updatePluginStatus(target.id, nextStatus);
    });
  });
}

async function updatePluginStatus(pluginId, status) {
  if (!getToken()) {
    openSettings();
    showToast('Save your GitHub token first to connect plugins.');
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
    renderHeader();
    renderMessages();
    renderPlugins();
    showToast(
      status === 'connected'
        ? `${target.name} marked connected! Make sure ${target.secret_env || 'its secret'} is added in GitHub Secrets.`
        : `${target.name} updated (${status}).`
    );
  } catch (err) {
    showToast(err.message);
  }
}

function renderTeam() {
  const bots = state.botsState?.bots || [];
  const activeCount = bots.filter((b) => b.enabled !== false).length;
  $('team-count').textContent = `${activeCount} active`;

  const list = $('team-list');
  list.innerHTML = bots
    .map(
      (b) => `
      <div class="bot-row">
        <div class="bot-info">
          <span class="bot-dot" style="background:${escapeHtml(b.color || '#2dd4a0')}"></span>
          <div class="bot-text">
            <strong>${escapeHtml(b.name)}${b.is_lead ? ' (lead)' : ''}</strong>
            <span>${escapeHtml(b.role)} · ${escapeHtml((b.api_key_env || 'LLM_API_KEY').replace('LLM_API_', ''))}</span>
          </div>
        </div>
        <div class="bot-actions">
          <button type="button" class="mini-btn ${b.enabled === false ? 'off' : ''}" data-toggle-bot="${escapeHtml(b.id)}">${b.enabled === false ? 'Off' : 'On'}</button>
          ${!b.is_lead ? `<button type="button" class="mini-btn danger" data-remove-bot="${escapeHtml(b.id)}">×</button>` : ''}
        </div>
      </div>`
    )
    .join('');

  list.querySelectorAll('[data-toggle-bot]').forEach((btn) => {
    btn.addEventListener('click', () => updateBotList((curr) => {
      const target = curr.bots.find((x) => x.id === btn.dataset.toggleBot);
      if (target) target.enabled = target.enabled === false;
      return curr;
    }, 'Toggled bot status.'));
  });

  list.querySelectorAll('[data-remove-bot]').forEach((btn) => {
    btn.addEventListener('click', () => updateBotList((curr) => {
      curr.bots = curr.bots.filter((x) => x.id !== btn.dataset.removeBot);
      return curr;
    }, 'Removed bot from team.'));
  });
}

async function updateBotList(mutator, toastOk) {
  if (!getToken()) {
    showToast('Save your GitHub token first to edit the team.');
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
      'chore(zeroloop): update bot team roster from phone'
    );
    state.botsState = updated;
    renderTeam();
    renderHeader();
    showToast(toastOk);
  } catch (err) {
    showToast(err.message);
  }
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
        renderHeader();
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
    openSettings();
    showToast('Paste your GitHub token once to chat live.');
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
  renderHeader();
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
    renderHeader();
    renderMessages();
    showToast(err.message);
  } finally {
    $('btn-send').disabled = false;
  }
}

async function handleTogglePause() {
  if (!getToken()) {
    showToast('Save your GitHub token first.');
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
    renderHeader();
    showToast(cfg.paused ? 'ZeroLoop paused.' : 'ZeroLoop resumed.');
  } catch (err) {
    showToast(err.message);
  }
}

function openSettings() { $('settings-modal').hidden = false; }
function closeSettings() { $('settings-modal').hidden = true; }

function bindEvents() {
  $('mode-ask').addEventListener('click', () => setMode('ask'));
  $('mode-order').addEventListener('click', () => setMode('order'));
  $('chat-form').addEventListener('submit', handleSend);

  const input = $('chat-input');
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      $('chat-form').requestSubmit();
    }
  });

  $('btn-settings').addEventListener('click', openSettings);
  $('btn-close-settings').addEventListener('click', closeSettings);
  $('sheet-close-bg').addEventListener('click', closeSettings);
  $('btn-toggle-pause').addEventListener('click', handleTogglePause);

  $('add-bot-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('bot-name').value.trim();
    const role = $('bot-role').value.trim();
    const apiKeyEnv = $('bot-key-slot').value;
    if (!name || !role) return;

    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `bot-${Date.now()}`;
    await updateBotList((curr) => {
      if (curr.bots.some((b) => b.id === id)) {
        throw new Error(`Bot "${name}" already exists.`);
      }
      const color = BOT_COLORS[curr.bots.length % BOT_COLORS.length];
      curr.bots.push({
        id,
        name,
        role,
        personality: `Sharp teammate specializing in ${role}. Researches deeply before building, challenges generic ideas, and focuses on real value at $0.`,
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
    closeSettings();
    renderHeader();
    refreshState();
    showToast('Connected! You can chat live now.');
  });

  $('btn-clear-token').addEventListener('click', () => {
    setToken('');
    $('gh-token').value = '';
    renderHeader();
    showToast('Token removed from this phone.');
  });

  setInterval(() => {
    if (!document.hidden && !state.waitingForReplyId) refreshState();
  }, 25000);
}

bindEvents();
setMode('ask');
refreshState();
