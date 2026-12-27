/**
 * ZeroLoop v3 — Optical Liquid Glass Dynamic Island & 2-Mode Autonomous Team Chat
 *
 * Features:
 * - Gyroscope-tilt & pointer-reactive specular light glint across glass surfaces
 * - 1-tap ⚡ Wake Team Now button (commits state/wake.json via existing Contents PAT)
 * - Live Golden Heartbeat EKG waveform reflecting real survival tier
 * - Individual bot survival HP bars & Darwinian mutation counters
 * - HypoEvolve competing idea arena + in-app sandboxed Live App Preview modal
 * - Zero hardcoded secrets: GitHub PAT stored strictly on-device in localStorage.
 */

const REPO = 'amitairoee3-commits/ZeroLoop';
const BRANCH = 'main';
const TOKEN_KEY = 'zeroloop_gh_token_v1';
const AUTO_LIVE_KEY = 'zeroloop_auto_live_v1';
const SECRETS_URL = `https://github.com/${REPO}/settings/secrets/actions/new`;
const BOT_COLORS = ['#C8A04A', '#3B82B6', '#2A8C64', '#B5637A', '#7C6FB0', '#C47B17'];
const RING_CIRCUMFERENCE = 2 * Math.PI * 14.5;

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
  vitality: { generation: 1, vitality_hp: 73, tier: 'THRIVING', total_deaths: 0, cycles_without_revenue: 0 },
  playbooks: { brain_version: 2 },
  botsState: { schema_version: 1, team_huddle_turns: 3, bots: [] },
  pluginsState: { schema_version: 1, plugins: [] },
  approvalQueue: { schema_version: 1, items: [] },
  trends: { sources_scanned: [], trends: [] },
  hypotheses: { population: [], culled: [] },
  artifactsIndex: { workspaces: [] },
  storeSnapshot: null,
  liveTrace: null,
  liveRun: null,
  autoLive: false,
  lastAutoWakeAt: 0,
  soulText: '',
  knowledgeText: '',
  waitingForReplyId: null,
  wakingUntilCycle: null,
  pollTimer: null,
  basePrefix: '.',
};

const $ = (id) => document.getElementById(id);

function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
}

function getAutoLive() {
  try { return localStorage.getItem(AUTO_LIVE_KEY) === 'true'; } catch { return false; }
}

function setAutoLive(val) {
  state.autoLive = Boolean(val);
  try { localStorage.setItem(AUTO_LIVE_KEY, state.autoLive ? 'true' : 'false'); } catch { /* ignore */ }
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

/**
 * Optical Light Physics: subtly glide specular gold sheen via mouse/pointer or mobile gyroscope tilt.
 */
function initOpticalLightPhysics() {
  const root = document.documentElement;
  const setLight = (xPct, yPct) => {
    root.style.setProperty('--light-x', `${Math.max(8, Math.min(92, xPct)).toFixed(1)}%`);
    root.style.setProperty('--light-y', `${Math.max(4, Math.min(80, yPct)).toFixed(1)}%`);
  };

  window.addEventListener(
    'pointermove',
    (e) => {
      if (window.innerWidth <= 0 || window.innerHeight <= 0) return;
      setLight((e.clientX / window.innerWidth) * 100, (e.clientY / window.innerHeight) * 55);
    },
    { passive: true }
  );

  if (typeof window.DeviceOrientationEvent !== 'undefined') {
    window.addEventListener(
      'deviceorientation',
      (ev) => {
        if (typeof ev.gamma !== 'number' || typeof ev.beta !== 'number') return;
        const x = 50 + Math.max(-35, Math.min(35, ev.gamma)) * 1.1;
        const y = 24 + Math.max(-25, Math.min(35, ev.beta - 40)) * 0.7;
        setLight(x, y);
      },
      { passive: true }
    );
  }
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
      hypotheses,
      artifactsIndex,
      storeSnapshot,
      liveTrace,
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
      loadJson('state/hypotheses.json'),
      loadJson('state/artifacts_index.json'),
      loadJson('state/store_snapshot.json'),
      loadJson('state/live_trace.json'),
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
    if (hypotheses) state.hypotheses = hypotheses;
    if (artifactsIndex) state.artifactsIndex = artifactsIndex;
    if (storeSnapshot) state.storeSnapshot = storeSnapshot;
    if (liveTrace) state.liveTrace = liveTrace;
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

    if (state.wakingUntilCycle !== null && Number(state.metrics?.total_cycles || 0) > state.wakingUntilCycle) {
      state.wakingUntilCycle = null;
      stopPolling();
      showToast(`Sprint Cycle #${state.metrics.total_cycles} finished!`);
    }

    renderAll();
  } catch (err) {
    console.warn('[zeroloop] refresh warning:', err.message);
  }
}

async function pollLiveRunStatus() {
  try {
    const token = getToken();
    const headers = { Accept: 'application/vnd.github+json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(
      `https://api.github.com/repos/${REPO}/actions/runs?per_page=1&t=${Date.now()}`,
      { headers, cache: 'no-store' }
    );
    if (!res.ok) return;
    const data = await res.json();
    const run = Array.isArray(data.workflow_runs) ? data.workflow_runs[0] : null;
    if (!run) return;
    const wasRunning = state.liveRun && (state.liveRun.status === 'in_progress' || state.liveRun.status === 'queued');
    state.liveRun = {
      id: run.id,
      status: run.status,
      conclusion: run.conclusion,
      html_url: run.html_url,
      created_at: run.created_at,
      run_started_at: run.run_started_at,
      event: run.event,
    };
    const isRunning = run.status === 'in_progress' || run.status === 'queued';
    renderLiveRibbon();
    if (wasRunning && !isRunning) {
      refreshState();
    }
  } catch {
    // Ignore offline / sandbox errors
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
  const hp = Math.max(0, Math.min(100, Math.round(Number(state.vitality?.vitality_hp ?? 73))));
  const tier = String(state.vitality?.tier || 'THRIVING').toUpperCase();
  const tone = tierToneClass(tier);
  const gen = Number(state.vitality?.generation ?? 1);
  const brainV = Number(state.playbooks?.brain_version ?? 2);
  const activeBots = (state.botsState?.bots || []).filter((b) => b.enabled !== false).length || 1;
  const requestedPlugins = (state.pluginsState?.plugins || []).filter((p) => p.status === 'requested').length;
  const unlocked = computeUnlocked(state.ledger);
  const busy = Boolean(state.waitingForReplyId) || state.wakingUntilCycle !== null;

  const offset = RING_CIRCUMFERENCE * (1 - hp / 100);
  $('vital-arc').style.strokeDasharray = `${RING_CIRCUMFERENCE.toFixed(1)}`;
  $('vital-arc').style.strokeDashoffset = `${offset.toFixed(1)}`;
  $('vital-ring-wrap').className = `vital-ring-wrap ${tone}`;
  $('island-hp-num').textContent = String(hp);

  $('island-gen').textContent = `Gen ${gen}`;
  $('island-money').textContent = money(unlocked);

  const dot = $('island-tier-dot');
  dot.className = 'island-tier-dot';
  if (busy) dot.classList.add('working');
  else if (paused) dot.classList.add('paused');
  else if (tone !== 'thriving') dot.classList.add(tone);

  if (state.wakingUntilCycle !== null) {
    $('island-sub').textContent = 'Running live sprint & evolution…';
  } else if (state.waitingForReplyId) {
    $('island-sub').textContent = 'Team thinking & researching…';
  } else if (paused) {
    $('island-sub').textContent = 'Paused · tap to resume';
  } else {
    $('island-sub').textContent = `${activeBots} bots · Brain v${brainV} · ${tier.toLowerCase()}`;
  }

  $('island-alert-jewel').hidden = Boolean(getToken()) && requestedPlugins === 0;
  $('plugins-tab-dot').hidden = requestedPlugins === 0;

  // Pulse Panel + Live EKG
  $('pulse-hp').textContent = `${hp}%`;
  $('pulse-tier').textContent = paused ? 'PAUSED' : tier;
  $('pulse-tier').className = `tier-pill ${tone}`;
  $('pulse-bar').style.width = `${hp}%`;
  $('pulse-bar').className = `survival-bar-fill ${tone}`;
  $('ekg-strip').className = `ekg-strip ${paused ? 'paused' : tone}`;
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
      ? `${dryCycles} consecutive cycle${dryCycles === 1 ? '' : 's'} at $0 revenue. Real sales restore HP & unlock budget — 0% triggers extinction & Gen ${gen + 1} rebirth.`
      : 'Every cycle burns vitality. Real verified sales restore HP and unlock budget.';

  $('token-status').textContent = getToken() ? 'Connected on phone ✓' : 'Not connected';
  renderStoreLiveCard();
  renderPendingActionsCard();
  renderLiveRibbon();
}

function trackBadgeLabel(track) {
  const map = {
    youtube_channel: '🎬 YouTube Channel',
    b2b_email_outreach: '✉️ B2B Email Outreach',
    gumroad_product: '🏪 Gumroad Product',
    viral_micro_tool: '⚡ Viral Micro-App',
    social_distribution: '📣 Growth Funnel',
  };
  return map[track] || '';
}

function renderPendingActionsCard() {
  const card = $('actions-live-card');
  const list = $('actions-live-list');
  if (!card || !list) return;
  const pending = (state.approvalQueue?.items || []).filter((i) => i.status === 'pending').slice(-4).reverse();
  card.hidden = pending.length === 0;
  if (!pending.length) return;
  $('actions-live-count').textContent = `${pending.length} pending`;
  list.innerHTML = pending
    .map(
      (item) => `
      <div class="item-row">
        <div class="item-left">
          <div class="item-text">
            <strong>${escapeHtml(item.title)}</strong>
            <span>${escapeHtml(item.action_type.replaceAll('_', ' '))} · $${Number(item.estimated_cost_usd || 0).toFixed(2)}</span>
          </div>
        </div>
        <div class="item-actions">
          <button type="button" class="mini-pill on" data-approve-action="${escapeHtml(item.id)}">Run</button>
          <button type="button" class="mini-pill danger" data-reject-action="${escapeHtml(item.id)}">×</button>
        </div>
      </div>`
    )
    .join('');

  list.querySelectorAll('[data-approve-action]').forEach((btn) => {
    btn.addEventListener('click', () => decideApproval(btn.dataset.approveAction, 'approved'));
  });
  list.querySelectorAll('[data-reject-action]').forEach((btn) => {
    btn.addEventListener('click', () => decideApproval(btn.dataset.rejectAction, 'rejected'));
  });
}

async function decideApproval(approvalId, decision) {
  if (!getToken()) {
    setIslandExpanded(true);
    setIslandPanel('vault');
    showToast('Save your GitHub token first in Vault to execute actions.');
    return;
  }
  try {
    const file = await ghGetFile('state/approval_queue.json');
    const q = JSON.parse(file.content);
    const target = (q.items || []).find((i) => i.id === approvalId);
    if (!target) {
      showToast('Action not found.');
      return;
    }
    target.status = decision;
    target.approved_by = 'owner_phone';
    target.decided_at = new Date().toISOString();
    q.updated_at = target.decided_at;

    await ghPutFile(
      'state/approval_queue.json',
      `${JSON.stringify(q, null, 2)}\n`,
      file.sha,
      `action(${decision}): ${target.title.slice(0, 60)}`
    );
    state.approvalQueue = q;
    renderAll();
    if (decision === 'approved') {
      showToast('⚡ Approved! Executing live right now (~25s)…');
      startPolling();
    } else {
      showToast('Action skipped.');
    }
  } catch (err) {
    showToast(err.message);
  }
}

function renderStoreLiveCard() {
  const card = $('store-live-card');
  if (!card) return;
  const snap = state.storeSnapshot;
  const storePlug = (state.pluginsState?.plugins || []).find((p) => p.id === 'store');
  const isConnected = Boolean(snap?.connected || storePlug?.status === 'connected');
  card.hidden = !isConnected;
  if (!isConnected) return;

  const url = snap?.store_url || 'https://app.gumroad.com/products';
  const products = Array.isArray(snap?.products) ? snap.products : [];
  $('store-live-title').textContent = `🏪 ${snap?.store_name ? `${snap.store_name} · Gumroad` : 'Gumroad Connected'}`;
  $('store-live-link').href = url;
  $('store-live-meta').textContent = snap?.checked_at
    ? `${products.length} product${products.length === 1 ? '' : 's'} · ${snap.total_sales_count || 0} verified sales · synced ${formatTime(snap.checked_at)}`
    : 'Connected via GitHub Secret · syncing next heartbeat';

  const list = $('store-live-products');
  if (!products.length) {
    list.innerHTML = '';
    return;
  }
  list.innerHTML = products
    .slice(0, 4)
    .map(
      (p) => `
      <a class="store-prod-row" href="${escapeHtml(p.short_url || url)}" target="_blank" rel="noopener">
        <strong>${escapeHtml(p.name)}</strong>
        <span class="mini-pill ${p.published ? 'on' : 'off'}">${escapeHtml(p.formatted_price || '$0')} · ${p.sales_count || 0} sold</span>
      </a>`
    )
    .join('');
}

function renderLiveRibbon() {
  const ribbon = $('live-ribbon');
  if (!ribbon) return;
  ribbon.hidden = state.islandExpanded;

  const autoBtn = $('btn-auto-live');
  if (autoBtn) {
    autoBtn.classList.toggle('on', state.autoLive);
    autoBtn.textContent = state.autoLive ? '∞ Live ON' : '∞ Auto';
  }

  const run = state.liveRun;
  const isActiveRun = Boolean(
    (run && (run.status === 'in_progress' || run.status === 'queued')) ||
    state.waitingForReplyId ||
    state.wakingUntilCycle !== null
  );
  ribbon.classList.toggle('running', isActiveRun);

  const textEl = $('live-ribbon-text');
  const watchLink = $('ribbon-watch-link');
  const storeChip = $('ribbon-store-chip');

  if (isActiveRun) {
    const startIso = run?.run_started_at || run?.created_at;
    const secs = startIso ? Math.max(1, Math.round((Date.now() - new Date(startIso).getTime()) / 1000)) : null;
    textEl.textContent = secs ? `⚡ Working live now (${secs}s)…` : '⚡ Team working live now…';
    if (run?.html_url) {
      watchLink.href = run.html_url;
      watchLink.hidden = false;
    } else {
      watchLink.hidden = true;
    }
  } else {
    watchLink.hidden = true;
    const trace = state.liveTrace;
    if (state.config?.paused) {
      textEl.textContent = 'Paused · tap ⚡ Run anytime';
    } else if (state.autoLive) {
      textEl.textContent = '∞ Continuous Live · auto-sprinting';
    } else if (trace?.detail) {
      textEl.textContent = trace.detail;
    } else {
      textEl.textContent = 'Alive · Trend Radar 24/7';
    }
  }

  const snap = state.storeSnapshot;
  const storePlug = (state.pluginsState?.plugins || []).find((p) => p.id === 'store');
  if (snap?.connected || storePlug?.status === 'connected') {
    storeChip.hidden = false;
    storeChip.href = snap?.store_url || 'https://app.gumroad.com/products';
    storeChip.textContent = snap?.connected
      ? `🏪 ${snap.total_products || 0}·${snap.total_sales_count || 0}$`
      : '🏪 Store';
  } else {
    storeChip.hidden = true;
  }
}

async function openRepoFileModal(repoPath, title) {
  openDocModal(title || repoPath, 'Loading file…');
  try {
    let content = '';
    if (getToken()) {
      const f = await ghGetFile(repoPath);
      content = f.content;
    } else {
      const res = await fetch(`https://raw.githubusercontent.com/${REPO}/${BRANCH}/${repoPath}`, { cache: 'no-store' });
      content = res.ok ? await res.text() : `Could not load ${repoPath} (${res.status})`;
    }
    $('doc-modal-body').textContent = content || '(empty file)';
    const ext = $('doc-open-ext');
    ext.href = `https://github.com/${REPO}/blob/${BRANCH}/${repoPath}`;
    ext.hidden = false;
  } catch (err) {
    $('doc-modal-body').textContent = `Could not load ${repoPath}: ${err.message}`;
  }
}

function renderWorkCard(m) {
  const wc = m.work_card;
  const scoreClass = Number(wc.score || 0) >= 80 ? 'good' : Number(wc.score || 0) < 70 ? 'warn' : '';
  const summaryText = String(m.text || '').includes(' — ')
    ? String(m.text).split(' — ').slice(1).join(' — ')
    : m.text;
  const trackTag = trackBadgeLabel(wc.track);

  const filesHtml = (wc.files || [])
    .map((f) => {
      const cleanRel = String(f.path || '').replace(/^workspaces\/[^/]+\//, '');
      const cleanRepo = `workspaces/${wc.experiment_id}/${cleanRel}`;
      const isHtml = /\.html?$/i.test(cleanRel);
      if (isHtml) {
        const previewHref = `${state.basePrefix}/apps/${wc.experiment_id}/${cleanRel}`;
        return `<button type="button" class="file-chip preview" data-preview-app="${escapeHtml(previewHref)}" data-preview-title="${escapeHtml(wc.title || cleanRel)}">▶ Preview ${escapeHtml(cleanRel)}</button>`;
      }
      return `<button type="button" class="file-chip" data-open-file="${escapeHtml(cleanRepo)}" data-open-title="${escapeHtml(cleanRel)}">📄 ${escapeHtml(cleanRel)}</button>`;
    })
    .join('');

  const toolsText = (wc.tools_used || []).length
    ? `🔍 Live tools: ${wc.tools_used.map((t) => `${t.tool}(${t.query})`).join(' · ')}`
    : '';

  const storeText = wc.store
    ? `🏪 Gumroad live: ${wc.store.total_products} product(s) · ${wc.store.total_sales_count} sales${wc.store.top_product ? ` (${wc.store.top_product})` : ''}`
    : '';

  return `
    <div class="work-card">
      <div class="work-card-head">
        <div class="work-card-title">⚡ Cycle #${escapeHtml(wc.cycle)} · ${escapeHtml(wc.title || wc.experiment_id)}</div>
        <div class="work-card-badges">
          ${trackTag ? `<span class="wc-badge">${escapeHtml(trackTag)}</span>` : ''}
          <span class="wc-badge ${scoreClass}">${escapeHtml(wc.score)}/100 · ${escapeHtml(wc.verdict)}</span>
          <span class="wc-badge">Brain v${escapeHtml(wc.brain_version)}</span>
          ${wc.self_heals > 0 ? `<span class="wc-badge good">Self-Healed ×${escapeHtml(wc.self_heals)}</span>` : ''}
          ${wc.archived_skill ? `<span class="wc-badge good">+Skill</span>` : ''}
        </div>
      </div>
      <p class="work-card-summary" dir="auto">${escapeHtml(summaryText)}</p>
      ${filesHtml ? `<div class="work-card-files">${filesHtml}</div>` : ''}
      <div class="work-card-foot">
        ${wc.trend_source ? `<div dir="auto">🔥 <strong>Trend:</strong> ${escapeHtml(wc.trend_source)}</div>` : ''}
        ${storeText ? `<div>${escapeHtml(storeText)}</div>` : ''}
        ${toolsText ? `<div>${escapeHtml(toolsText)}</div>` : ''}
        ${wc.next_move ? `<div dir="auto"><strong>Next:</strong> ${escapeHtml(wc.next_move)}</div>` : ''}
      </div>
    </div>`;
}

function renderActionApprovalCard(m) {
  const liveItem = (state.approvalQueue?.items || []).find((i) => i.id === m.approval_id);
  const status = liveItem?.status || 'pending';
  const execStatus = liveItem?.execution_status || '';
  const badgeText =
    execStatus === 'executed'
      ? 'Executed ✓'
      : status === 'approved'
        ? 'Executing…'
        : status === 'rejected'
          ? 'Skipped'
          : '1-Tap Action';
  const badgeClass = execStatus === 'executed' || status === 'approved' ? 'connected' : '';
  const payload = liveItem?.payload || m.payload;
  const payloadLines = [];
  if (payload?.to) payloadLines.push(`To: ${payload.to}`);
  if (payload?.subject) payloadLines.push(`Subject: ${payload.subject}`);
  if (payload?.video_title) payloadLines.push(`Video: ${payload.video_title}`);
  if (payload?.body) payloadLines.push(String(payload.body).slice(0, 220));

  return `
    <div class="action-card">
      <div class="plugin-card-head">
        <div class="plugin-card-title">
          <span>🚀 ${escapeHtml(m.title || liveItem?.title || 'Action Ready')}</span>
          <span class="plugin-badge ${badgeClass}">${escapeHtml(badgeText)}</span>
        </div>
        <span class="muted">${escapeHtml(String(m.action_type || '').replaceAll('_', ' '))}</span>
      </div>
      <p class="plugin-reason" dir="auto">${escapeHtml(m.text || liveItem?.description || '')}</p>
      ${payloadLines.length ? `<div class="action-payload-preview" dir="auto">${escapeHtml(payloadLines.join('\n'))}</div>` : ''}
      ${liveItem?.execution_note ? `<div class="muted" dir="auto">${escapeHtml(liveItem.execution_note)}</div>` : ''}
      ${
        status === 'pending'
          ? `<div class="plugin-actions">
               <button type="button" class="plugin-btn primary" data-approve-action="${escapeHtml(m.approval_id)}">✓ Approve &amp; Execute</button>
               <button type="button" class="plugin-btn" data-reject-action="${escapeHtml(m.approval_id)}">Skip</button>
             </div>`
          : ''
      }
    </div>`;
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
      if (m.mode === 'action_approval') return renderActionApprovalCard(m);
      if (m.mode === 'status') {
        if (m.work_card) return renderWorkCard(m);
        return `<div class="msg status"><div class="bubble" dir="auto">${escapeHtml(m.text)}</div></div>`;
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

  const waitingHtml =
    state.waitingForReplyId || state.wakingUntilCycle !== null
      ? `<div class="msg assistant"><div class="bubble"><div class="typing" aria-label="Team is working"><span></span><span></span><span></span></div></div></div>`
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

  el.querySelectorAll('[data-approve-action]').forEach((btn) => {
    btn.addEventListener('click', () => decideApproval(btn.dataset.approveAction, 'approved'));
  });

  el.querySelectorAll('[data-reject-action]').forEach((btn) => {
    btn.addEventListener('click', () => decideApproval(btn.dataset.rejectAction, 'rejected'));
  });

  el.querySelectorAll('[data-preview-app]').forEach((btn) => {
    btn.addEventListener('click', () => openAppPreviewModal(btn.dataset.previewTitle, btn.dataset.previewApp));
  });

  el.querySelectorAll('[data-open-file]').forEach((btn) => {
    btn.addEventListener('click', () => openRepoFileModal(btn.dataset.openFile, btn.dataset.openTitle));
  });

  if (shouldStick) el.scrollTop = el.scrollHeight;
}

function renderTeam() {
  const bots = state.botsState?.bots || [];
  const activeCount = bots.filter((b) => b.enabled !== false).length;
  $('team-count').textContent = `${activeCount} active`;

  const list = $('team-list');
  list.innerHTML = bots
    .map((b) => {
      const hp = typeof b.hp === 'number' ? b.hp : 100;
      const mutLabel = b.mutations > 0 ? ` · M${b.mutations}` : '';
      return `
      <div class="item-row">
        <div class="item-left">
          <span class="bot-jewel" style="background:${escapeHtml(b.color || '#C8A04A')}"></span>
          <div class="item-text">
            <strong>${escapeHtml(b.name)}${b.is_lead ? ' · Lead' : ''}${mutLabel}</strong>
            <span>${escapeHtml(b.role)} · ${hp} HP</span>
            <div class="bot-hp-bar"><div class="bot-hp-fill" style="width:${hp}%"></div></div>
          </div>
        </div>
        <div class="item-actions">
          <button type="button" class="mini-pill ${b.enabled === false ? 'off' : 'on'}" data-toggle-bot="${escapeHtml(b.id)}">${b.enabled === false ? 'Off' : 'On'}</button>
          ${!b.is_lead ? `<button type="button" class="mini-pill danger" data-remove-bot="${escapeHtml(b.id)}">×</button>` : ''}
        </div>
      </div>`;
    })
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
    list.innerHTML = `<div class="muted" style="text-align:center;padding:10px;">No projects built yet.</div>`;
  } else {
    list.innerHTML = [...workspaces]
      .reverse()
      .map((w) => {
        const htmlFile = w.entry_url || (w.files || []).find((f) => f.previewable)?.path || null;
        const liveUrl = htmlFile ? `${state.basePrefix}/${htmlFile.replace(/^workspaces\//, 'apps/')}` : null;
        const ghUrl = `https://github.com/${REPO}/tree/${BRANCH}/workspaces/${w.experiment_id}`;
        return `
        <div class="item-row">
          <div class="item-left">
            <div class="item-text">
              <strong>${escapeHtml(w.title || w.experiment_id)}</strong>
              <span>${escapeHtml(w.experiment_id)} · ${w.file_count} files</span>
            </div>
          </div>
          <div class="item-actions">
            ${liveUrl ? `<button type="button" class="mini-pill on" data-preview-app="${escapeHtml(liveUrl)}" data-preview-title="${escapeHtml(w.title || w.experiment_id)}">Preview</button>` : ''}
            <a class="mini-pill" href="${escapeHtml(ghUrl)}" target="_blank" rel="noopener">Code</a>
          </div>
        </div>`;
      })
      .join('');

    list.querySelectorAll('[data-preview-app]').forEach((btn) => {
      btn.addEventListener('click', () => openAppPreviewModal(btn.dataset.previewTitle, btn.dataset.previewApp));
    });
  }

  // HypoEvolve Competing Ideas
  const pop = state.hypotheses?.population || [];
  $('hypo-count').textContent = `${pop.length} competing`;
  const hypoList = $('hypo-list');
  if (!pop.length) {
    hypoList.innerHTML = `<div class="muted" style="text-align:center;padding:8px;">Arena populating next sprint…</div>`;
  } else {
    hypoList.innerHTML = pop
      .slice(0, 4)
      .map(
        (h) => `
      <div class="item-row">
        <div class="item-left">
          <div class="item-text">
            <strong>${escapeHtml(h.title)}</strong>
            <span>${escapeHtml(h.niche || '')} · ${escapeHtml(h.status)}</span>
          </div>
        </div>
        <div class="item-actions">
          <span class="mini-pill ${h.status === 'testing' ? 'on' : 'req'}">${escapeHtml(h.evidence_score ?? 70)}</span>
        </div>
      </div>`
      )
      .join('');
  }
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
    if ((!state.waitingForReplyId && state.wakingUntilCycle === null) || ticks >= 45) {
      if (ticks >= 45) {
        state.waitingForReplyId = null;
        state.wakingUntilCycle = null;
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

async function handleWakeNow() {
  if (!getToken()) {
    setIslandPanel('vault');
    showToast('Save your GitHub token first in Vault to wake the team.');
    return;
  }
  try {
    let sha;
    try {
      const existing = await ghGetFile('state/wake.json');
      sha = existing.sha;
    } catch {
      sha = undefined;
    }
    const payload = {
      requested_at: new Date().toISOString(),
      reason: 'Manual ⚡ Wake sprint triggered from Dynamic Island',
    };
    await ghPutFile(
      'state/wake.json',
      `${JSON.stringify(payload, null, 2)}\n`,
      sha,
      'chore(zeroloop): wake team sprint from phone'
    );
    state.wakingUntilCycle = Number(state.metrics?.total_cycles || 0);
    setIslandExpanded(false);
    renderIsland();
    renderMessages();
    startPolling();
    showToast('⚡ Waking team for a full live sprint (~45s)…');
  } catch (err) {
    showToast(err.message);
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
  $('doc-modal-iframe').hidden = true;
  $('doc-modal-iframe').src = 'about:blank';
  $('doc-open-ext').hidden = true;
  $('doc-modal-body').hidden = false;
  $('doc-modal-body').textContent = content || 'No content yet.';
  $('doc-modal').hidden = false;
}

function openAppPreviewModal(title, url) {
  $('doc-modal-title').textContent = title;
  $('doc-modal-body').hidden = true;
  $('doc-modal-iframe').hidden = false;
  $('doc-modal-iframe').src = url;
  $('doc-open-ext').href = url;
  $('doc-open-ext').hidden = false;
  $('doc-modal').hidden = false;
}

function closeDocModal() {
  $('doc-modal').hidden = true;
  $('doc-modal-iframe').src = 'about:blank';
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

  $('btn-wake-now').addEventListener('click', handleWakeNow);
  if ($('btn-ribbon-wake')) $('btn-ribbon-wake').addEventListener('click', handleWakeNow);
  if ($('btn-auto-live')) {
    $('btn-auto-live').addEventListener('click', () => {
      if (!getToken()) {
        setIslandExpanded(true);
        setIslandPanel('vault');
        showToast('Save your GitHub token first in Vault for ∞ Auto Live.');
        return;
      }
      setAutoLive(!state.autoLive);
      renderLiveRibbon();
      if (state.autoLive) {
        showToast('∞ Continuous Live ON — team will auto-sprint back-to-back while open!');
        state.lastAutoWakeAt = 0;
      } else {
        showToast('∞ Continuous Live paused.');
      }
    });
  }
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
        hp: 100,
        fitness: 78,
        mutations: 0,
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
    if (!document.hidden && !state.waitingForReplyId && state.wakingUntilCycle === null) {
      refreshState();
    }
  }, 15000);

  setInterval(() => {
    if (!document.hidden) pollLiveRunStatus();
  }, 8000);

  // Continuous ∞ Auto-Live heartbeat while app is open
  setInterval(() => {
    if (!state.autoLive || document.hidden || state.config?.paused || !getToken()) return;
    const busy = Boolean(
      state.waitingForReplyId ||
      state.wakingUntilCycle !== null ||
      (state.liveRun && (state.liveRun.status === 'in_progress' || state.liveRun.status === 'queued'))
    );
    if (busy) return;
    if (Date.now() - state.lastAutoWakeAt < 150000) return;
    state.lastAutoWakeAt = Date.now();
    handleWakeNow();
  }, 15000);
}

state.autoLive = getAutoLive();
initOpticalLightPhysics();
bindEvents();
setMode('ask');
refreshState();
pollLiveRunStatus();
