/**
 * ZeroLoop Minimal 2-Mode Mobile Chat
 *
 * Mode 1: "ask"   — Read-only questions about what ZeroLoop is working on.
 * Mode 2: "order" — Give orders, drop ideas, and brainstorm together.
 *
 * Zero hardcoded secrets: if a fine-grained GitHub PAT (Contents: Read & write)
 * is saved in browser localStorage, messages commit directly to state/chat.jsonl,
 * wake ZeroLoop immediately via GitHub Actions, and poll for the reply in real time.
 */

const REPO = 'amitairoee3-commits/ZeroLoop';
const BRANCH = 'main';
const TOKEN_KEY = 'zeroloop_gh_token_v1';

const MODE_COPY = {
  ask: {
    hint: "Ask about what he's working on",
    placeholder: 'Ask what ZeroLoop is working on…',
  },
  order: {
    hint: 'Orders, ideas & brainstorming',
    placeholder: 'Give an order, share an idea, or brainstorm…',
  },
};

const state = {
  mode: 'ask',
  messages: [],
  config: { paused: false },
  activeTitle: 'RateCraft',
  unlockedUsd: 0,
  waitingForReplyId: null,
  pollTimer: null,
  basePrefix: '.',
};

const $ = (id) => document.getElementById(id);

function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { el.hidden = true; }, 2600);
}

function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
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
    } catch {
      // try fallback
    }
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

    if (token) {
      const [cFile, cfgFile, expFile, ledFile] = await Promise.all([
        ghGetFile('state/chat.jsonl').catch(() => ({ content: '' })),
        ghGetFile('state/config.json').catch(() => null),
        ghGetFile('state/experiments.json').catch(() => null),
        ghGetFile('state/ledger.json').catch(() => null),
      ]);
      chatRaw = cFile.content;
      config = cfgFile ? JSON.parse(cfgFile.content) : null;
      experiments = expFile ? JSON.parse(expFile.content) : null;
      ledger = ledFile ? JSON.parse(ledFile.content) : null;
    } else {
      const [cText, cfg, exp, led] = await Promise.all([
        fetchStatic('state/chat.jsonl', true),
        fetchStatic('state/config.json'),
        fetchStatic('state/experiments.json'),
        fetchStatic('state/ledger.json'),
      ]);
      chatRaw = cText;
      config = cfg;
      experiments = exp;
      ledger = led;
    }

    if (chatRaw) {
      state.messages = parseJsonl(chatRaw);
    }
    if (config) state.config = config;
    if (ledger) state.unlockedUsd = Number(ledger.unlocked_budget_usd ?? 0);

    if (experiments?.experiments?.length) {
      const active = experiments.experiments.find((e) => e.id === experiments.active_experiment_id);
      if (active) {
        state.activeTitle = (active.title || active.id).split('—')[0].trim();
        $('link-app').href = `${state.basePrefix}/${active.asset_path}index.html`;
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
  } catch (err) {
    console.warn('[chat] refresh warning:', err.message);
  }
}

function renderHeader() {
  const paused = state.config.paused === true;
  const dot = $('status-dot');
  const subtitle = $('status-subtitle');

  dot.classList.toggle('paused', paused);
  dot.classList.toggle('working', Boolean(state.waitingForReplyId));

  if (state.waitingForReplyId) {
    subtitle.textContent = 'Replying…';
  } else if (paused) {
    subtitle.textContent = 'Paused · tap settings to resume';
  } else {
    subtitle.textContent = `Alive · ${state.activeTitle} · $${state.unlockedUsd.toFixed(2)}`;
  }

  $('connect-dot').hidden = Boolean(getToken());
  $('pause-label').textContent = paused ? 'Engine Paused' : 'Engine Running';
  const pauseBtn = $('btn-toggle-pause');
  pauseBtn.textContent = paused ? 'Resume' : 'Pause';
  pauseBtn.classList.toggle('resume', paused);
}

function renderMessages() {
  const el = $('messages');
  const shouldStick = el.scrollHeight - el.scrollTop - el.clientHeight < 120 || el.children.length === 0;

  const html = state.messages
    .map((m) => {
      if (m.mode === 'status') {
        return `
          <div class="msg status">
            <div class="bubble">${escapeHtml(m.text)}</div>
          </div>`;
      }

      const isUser = m.role === 'user';
      const modeClass = m.mode === 'order' ? 'order' : 'ask';
      const label = m.mode === 'order' ? 'Order / Idea' : 'Ask';
      return `
        <div class="msg ${isUser ? 'user' : 'assistant'} ${modeClass}">
          <div class="bubble">${escapeHtml(m.text)}</div>
          <div class="meta">
            <span class="tag ${modeClass}">${label}</span>
            <span>${escapeHtml(formatTime(m.timestamp))}</span>
          </div>
        </div>`;
    })
    .join('');

  const waitingHtml = state.waitingForReplyId
    ? `
      <div class="msg assistant">
        <div class="bubble"><div class="typing" aria-label="ZeroLoop is replying"><span></span><span></span><span></span></div></div>
      </div>`
    : '';

  el.innerHTML = html + waitingHtml;
  if (shouldStick) {
    el.scrollTop = el.scrollHeight;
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

  // Optimistic render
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

function openSettings() {
  $('settings-modal').hidden = false;
}

function closeSettings() {
  $('settings-modal').hidden = true;
}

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

  // Gentle background refresh every 25s so new 15-min cycle updates appear automatically
  setInterval(() => {
    if (!document.hidden && !state.waitingForReplyId) {
      refreshState();
    }
  }, 25000);
}

bindEvents();
setMode('ask');
refreshState();
