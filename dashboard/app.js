/**
 * ZeroLoop Mobile-First Static Control Dashboard
 *
 * Works cleanly with zero backend on GitHub Pages, Vercel, Cloudflare Pages,
 * or directly from local files. Supports two sync modes:
 *   1. Static Patch Mode (default, zero secrets): copy-ready CLI commands / JSON bundle.
 *   2. GitHub API Commit Mode (optional): fine-grained PAT stored ONLY in browser localStorage.
 */

const GH_STORAGE_KEY = 'zeroloop_github_sync_v1';

const TAB_META = {
  feed: {
    title: 'Self-Talk Feed',
    subtitle: 'Live Strategist → Builder → Critic dialogue',
  },
  wallet: {
    title: 'Wallet & Pivot Board',
    subtitle: 'Hard $0.00 ledger invariant & niche history',
  },
  artifacts: {
    title: 'Artifacts Browser',
    subtitle: 'Inspect and live-preview generated workspaces',
  },
  control: {
    title: 'Approvals & Kill Switch',
    subtitle: 'Human-in-the-loop safety gates & sync mode',
  },
};

const appState = {
  raw: {
    config: null,
    ledger: null,
    experiments: null,
    metrics: null,
    approvalQueue: null,
    nextInstruction: '',
    dialogue: [],
    artifactsIndex: null,
  },
  basePathPrefix: '.',
  pendingFiles: new Map(), // Map<'state/xxx.json', object>
  cliCommands: [],
  activeTab: 'feed',
};

const $ = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function money(val) {
  const num = Number(val ?? 0);
  return '$' + (Number.isFinite(num) ? num : 0).toFixed(2);
}

function shortDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { el.hidden = true; }, 2600);
}

function computeUnlocked(ledger) {
  const v = Math.round(Number(ledger.verified_revenue_usd ?? 0) * 100);
  const s = Math.round(Number(ledger.spent_usd ?? 0) * 100);
  const p = Math.round(Number(ledger.pending_spend_usd ?? 0) * 100);
  return Math.max(0, v - s - p) / 100;
}

async function fetchWithFallback(relPath, asText = false) {
  const cacheBust = `?t=${Date.now()}`;
  const candidates = [`./${relPath}${cacheBust}`, `../${relPath}${cacheBust}`];

  for (let i = 0; i < candidates.length; i += 1) {
    try {
      const res = await fetch(candidates[i], { cache: 'no-store' });
      if (res.ok) {
        if (i === 1) appState.basePathPrefix = '..';
        return asText ? await res.text() : await res.json();
      }
    } catch {
      // Try next candidate
    }
  }
  throw new Error(`Could not load ${relPath}`);
}

function resolveAssetUrl(relPath) {
  const clean = String(relPath || '').replace(/^\/+/, '');
  return `${appState.basePathPrefix}/${clean}`;
}

async function loadState() {
  $('error-banner').hidden = true;
  try {
    const [config, ledger, experiments, metrics, approvalQueue, nextInstruction, dialogueText, artifactsIndex] =
      await Promise.all([
        fetchWithFallback('state/config.json'),
        fetchWithFallback('state/ledger.json'),
        fetchWithFallback('state/experiments.json'),
        fetchWithFallback('state/metrics.json').catch(() => ({ total_cycles: 0, total_pivots: 0 })),
        fetchWithFallback('state/approval_queue.json'),
        fetchWithFallback('state/next_instruction.md', true).catch(() => ''),
        fetchWithFallback('state/self_dialogue.jsonl', true).catch(() => ''),
        fetchWithFallback('state/artifacts_index.json').catch(() => ({ workspaces: [], workspace_count: 0, total_files: 0 })),
      ]);

    const dialogue = dialogueText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => JSON.parse(l));

    appState.raw = {
      config,
      ledger,
      experiments,
      metrics,
      approvalQueue,
      nextInstruction,
      dialogue,
      artifactsIndex,
    };

    renderAll();
  } catch (err) {
    $('error-banner').hidden = false;
    $('error-banner').textContent = `State load error: ${err.message}. Serve dist/ or the repo root via HTTP (e.g. npx serve dist).`;
  }
}

function queueLocalChange(stateFilePath, newObject, cliCommand) {
  appState.pendingFiles.set(stateFilePath, structuredClone(newObject));
  if (cliCommand) appState.cliCommands.push(cliCommand);
  renderSyncUI();
  renderAll();
}

function discardLocalChanges() {
  appState.pendingFiles.clear();
  appState.cliCommands = [];
  loadState();
  showToast('Local unsynced edits discarded.');
}

function switchTab(tab) {
  appState.activeTab = tab;
  const meta = TAB_META[tab] || TAB_META.feed;
  $('page-title').textContent = meta.title;
  $('page-subtitle').textContent = meta.subtitle;

  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  const target = $(`view-${tab}`);
  if (target) target.classList.add('active');

  document.querySelectorAll('[data-tab]').forEach((btn) => {
    const active = btn.dataset.tab === tab;
    btn.classList.toggle('active', active);
    if (btn.getAttribute('role') === 'tab') {
      btn.setAttribute('aria-selected', String(active));
    }
  });
}

function verdictBadgeClass(verdict) {
  if (verdict === 'CONTINUE') return 'badge-emerald';
  if (verdict === 'OPTIMIZE') return 'badge-amber';
  if (verdict === 'KILL_AND_PIVOT') return 'badge-coral';
  return 'badge-slate';
}

function renderChrome() {
  const { config, ledger, metrics, approvalQueue } = appState.raw;
  if (!config || !ledger) return;

  const paused = config.paused === true;
  const pendingCount = (approvalQueue?.items || []).filter((i) => i.status === 'pending').length;
  const unlocked = computeUnlocked(ledger);

  $('sidebar-status-dot').classList.toggle('paused', paused);
  $('sidebar-status-label').textContent = paused ? 'Engine Paused' : 'Engine Active';
  $('sidebar-unlocked').textContent = money(unlocked);
  $('sidebar-cycles').textContent = String(metrics?.total_cycles ?? 0);

  $('header-kill-pill').classList.toggle('paused', paused);
  $('header-kill-text').textContent = paused ? 'PAUSED' : 'ACTIVE';

  const badge = $('pending-badge');
  badge.textContent = String(pendingCount);
  badge.hidden = pendingCount === 0;
}

function renderFeed() {
  const { nextInstruction, dialogue } = appState.raw;
  $('next-instruction-text').textContent = nextInstruction?.trim() || 'No handoff prompt yet.';
  $('dialogue-count-label').textContent = `${dialogue.length} cycle${dialogue.length === 1 ? '' : 's'} logged`;

  const container = $('dialogue-feed');
  if (!dialogue.length) {
    container.innerHTML = `<div class="empty-state">No cycles logged yet. Run <code>npm run dry-run</code> to execute Cycle #1.</div>`;
    return;
  }

  const ordered = [...dialogue].reverse();
  container.innerHTML = ordered
    .map((entry) => {
      const strat = entry.strategist || {};
      const bld = entry.builder || {};
      const crit = entry.critic || {};
      const files = Array.isArray(bld.files_written) ? bld.files_written : [];
      const guardEvents = Array.isArray(bld.spend_guard_events) ? bld.spend_guard_events : [];

      return `
        <article class="cycle-card">
          <div class="cycle-head">
            <div class="cycle-head-left">
              <span class="cycle-num">Cycle #${escapeHtml(entry.cycle)}</span>
              <span class="mono-tag">${escapeHtml(entry.experiment_id)}</span>
              <span class="badge-slate">${escapeHtml(entry.mode || 'DRY_RUN')}</span>
              <span class="${verdictBadgeClass(crit.verdict)}">${escapeHtml(crit.verdict || 'OPTIMIZE')} (${escapeHtml(crit.score ?? 0)}/100)</span>
            </div>
            <span class="muted-text">${escapeHtml(shortDate(entry.timestamp))}</span>
          </div>

          <div class="cycle-body">
            <div class="role-msg">
              <div class="role-meta">
                <span class="role-name role-strategist">Strategist</span>
                <span class="mono-tag">${escapeHtml(strat.action || 'PLAN')}</span>
              </div>
              <p><strong>${escapeHtml(strat.title || entry.experiment_id)}</strong> — ${escapeHtml(strat.niche || '')}</p>
              <p>${escapeHtml(strat.reasoning || strat.hypothesis || '')}</p>
            </div>

            <div class="role-msg">
              <div class="role-meta">
                <span class="role-name role-builder">Builder</span>
                <span class="badge-emerald">${files.length} file${files.length === 1 ? '' : 's'}</span>
              </div>
              <p>${escapeHtml(bld.summary || '')}</p>
              ${
                files.length
                  ? `<div class="chip-row">${files
                      .map(
                        (f) =>
                          `<button class="artifact-chip" data-open-path="${escapeHtml(f.path)}" data-open-preview="${f.path.endsWith('.html') ? '1' : '0'}">${escapeHtml(f.path.split('/').pop())}</button>`
                      )
                      .join('')}</div>`
                  : ''
              }
              ${guardEvents
                .map(
                  (ev) =>
                    `<div class="guard-notice">$0 Ledger Guard refused ${money(ev.amount_usd)} ("${escapeHtml(ev.description)}") — ${escapeHtml(ev.reason)}</div>`
                )
                .join('')}
            </div>

            <div class="role-msg">
              <div class="role-meta">
                <span class="role-name role-critic">Critic / Auditor</span>
                <span class="${verdictBadgeClass(crit.verdict)}">${escapeHtml(crit.verdict || '')}</span>
              </div>
              <p>${escapeHtml(crit.verdict_reason || '')}</p>
              ${
                (crit.critiques || []).length
                  ? `<ul class="role-list">${crit.critiques.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}</ul>`
                  : ''
              }
            </div>

            <div class="role-msg">
              <div class="role-meta">
                <span class="role-name role-next">Next Self-Prompt</span>
                <span class="mono-tag">written to next_instruction.md</span>
              </div>
              <pre class="handoff-pre">${escapeHtml(entry.next_self_prompt || '')}</pre>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  container.querySelectorAll('[data-open-path]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openArtifactModal(btn.dataset.openPath, btn.dataset.openPreview === '1');
    });
  });
}

function renderWallet() {
  const { ledger, experiments } = appState.raw;
  if (!ledger || !experiments) return;

  const expectedUnlocked = computeUnlocked(ledger);
  const invariantOk =
    ledger.starting_capital_usd === 0 &&
    Math.round(Number(ledger.unlocked_budget_usd) * 100) === Math.round(expectedUnlocked * 100);

  $('kpi-starting').textContent = money(ledger.starting_capital_usd);
  $('kpi-revenue').textContent = money(ledger.verified_revenue_usd);
  $('kpi-spent').textContent = money(ledger.spent_usd);
  $('kpi-pending-foot').textContent = `${money(ledger.pending_spend_usd)} reserved in queue`;
  $('kpi-unlocked').textContent = money(expectedUnlocked);
  $('kpi-invariant-status').textContent = invariantOk ? 'Invariant verified ✓' : 'Invariant mismatch!';

  const exps = experiments.experiments || [];
  const active = exps.find((e) => e.id === experiments.active_experiment_id);
  const activeCard = $('active-experiment-card');

  if (!active) {
    $('active-exp-status').textContent = 'Idle';
    $('active-exp-status').className = 'badge-slate';
    activeCard.innerHTML = `<div class="empty-state">No active experiment. Next heartbeat will select a new $0 niche.</div>`;
  } else {
    $('active-exp-status').textContent = 'Active';
    $('active-exp-status').className = 'badge-emerald';
    activeCard.innerHTML = `
      <h3 style="margin:0 0 4px;font-size:1.02rem;">${escapeHtml(active.title)}</h3>
      <div class="mono-tag" style="margin-bottom:8px;display:inline-block;">${escapeHtml(active.id)} &middot; ${escapeHtml(active.niche)}</div>
      <p class="panel-desc" style="margin-bottom:10px;">${escapeHtml(active.hypothesis)}</p>
      <div class="exp-meta-grid">
        <div class="exp-stat"><span>Cycles</span><strong>${escapeHtml(active.cycle_count)}</strong></div>
        <div class="exp-stat"><span>Clicks</span><strong>${escapeHtml(active.metrics?.clicks ?? 0)}</strong></div>
        <div class="exp-stat"><span>Revenue</span><strong>${money(active.metrics?.revenue_usd ?? 0)}</strong></div>
      </div>
      <div class="row-actions">
        <button class="btn-secondary btn-small" id="btn-preview-active">Live Preview Tool</button>
        <span class="muted-text">${escapeHtml(active.asset_path || '')}</span>
      </div>
    `;
    $('btn-preview-active')?.addEventListener('click', () => {
      openArtifactModal(`${active.asset_path}index.html`, true);
    });
  }

  $('exp-count-label').textContent = `${exps.length} total`;
  const expBody = $('experiments-tbody');
  if (!exps.length) {
    expBody.innerHTML = `<tr><td colspan="6" class="muted-text">No experiments yet.</td></tr>`;
  } else {
    expBody.innerHTML = [...exps]
      .reverse()
      .map(
        (e) => `
      <tr>
        <td><strong>${escapeHtml(e.title)}</strong><div class="mono-cell muted-text">${escapeHtml(e.id)}</div></td>
        <td>${escapeHtml(e.niche)}</td>
        <td class="mono-cell">${escapeHtml(e.cycle_count)}</td>
        <td class="mono-cell">${escapeHtml(e.metrics?.clicks ?? 0)} clicks &middot; ${money(e.metrics?.revenue_usd ?? 0)}</td>
        <td><span class="${e.status === 'active' ? 'badge-emerald' : 'badge-coral'}">${escapeHtml(e.status)}</span></td>
        <td>${escapeHtml(e.pivot_reason || '—')}</td>
      </tr>`
      )
      .join('');
  }

  const txs = ledger.transactions || [];
  const txBody = $('transactions-tbody');
  if (!txs.length) {
    txBody.innerHTML = `<tr><td colspan="5" class="muted-text">No financial transactions logged yet.</td></tr>`;
  } else {
    txBody.innerHTML = [...txs]
      .reverse()
      .map((tx) => {
        const badge =
          tx.type === 'verified_revenue'
            ? 'badge-emerald'
            : tx.type === 'spend_refused'
            ? 'badge-coral'
            : 'badge-amber';
        return `
        <tr>
          <td class="mono-cell">${escapeHtml(shortDate(tx.timestamp))}</td>
          <td><span class="${badge}">${escapeHtml(tx.type)}</span></td>
          <td class="mono-cell">${money(tx.amount_usd)}</td>
          <td>${escapeHtml(tx.source)}</td>
          <td>${escapeHtml(tx.note || '')}</td>
        </tr>`;
      })
      .join('');
  }
}

function renderArtifacts() {
  const index = appState.raw.artifactsIndex;
  const workspaces = index?.workspaces || [];
  $('artifacts-summary').textContent = `${workspaces.length} workspace${workspaces.length === 1 ? '' : 's'} · ${index?.total_files ?? 0} files`;

  const container = $('artifacts-list');
  if (!workspaces.length) {
    container.innerHTML = `<div class="empty-state">No workspace artifacts yet. Run a heartbeat cycle to build one.</div>`;
    return;
  }

  container.innerHTML = workspaces
    .map(
      (w) => `
    <article class="workspace-card">
      <div class="workspace-head">
        <div>
          <h3>${escapeHtml(w.title)}</h3>
          <div class="muted-text">${escapeHtml(w.niche)} &middot; <code>${escapeHtml(w.experiment_id)}</code> &middot; ${(w.total_bytes / 1024).toFixed(1)} KB</div>
        </div>
        <div class="row-actions">
          <span class="${w.status === 'active' ? 'badge-emerald' : 'badge-coral'}">${escapeHtml(w.status)}</span>
          ${
            w.entry_url
              ? `<button class="btn-primary btn-small" data-preview-url="${escapeHtml(w.entry_url)}">Open App Preview</button>`
              : ''
          }
        </div>
      </div>

      <div class="file-list">
        ${(w.files || [])
          .map(
            (f) => `
          <div class="file-row">
            <div class="file-info">
              <div class="file-name">${escapeHtml(f.name)} <span class="mono-tag">${escapeHtml(f.type)}</span></div>
              <div class="file-summary">${escapeHtml(f.summary)}</div>
            </div>
            <div class="row-actions">
              <span class="mono-cell muted-text">${(f.size_bytes / 1024).toFixed(1)} KB</span>
              <button class="btn-secondary btn-small" data-view-file="${escapeHtml(f.path)}" data-is-html="${f.previewable ? '1' : '0'}">${f.previewable ? 'Preview' : 'View'}</button>
            </div>
          </div>`
          )
          .join('')}
      </div>
    </article>`
    )
    .join('');

  container.querySelectorAll('[data-preview-url]').forEach((btn) => {
    btn.addEventListener('click', () => openArtifactModal(btn.dataset.previewUrl, true));
  });
  container.querySelectorAll('[data-view-file]').forEach((btn) => {
    btn.addEventListener('click', () => openArtifactModal(btn.dataset.viewFile, btn.dataset.isHtml === '1'));
  });
}

function renderControl() {
  const { config, ledger, approvalQueue } = appState.raw;
  if (!config || !approvalQueue || !ledger) return;

  const paused = config.paused === true;
  $('kill-state-heading').textContent = paused ? 'Engine Paused (Kill Switch ON)' : 'Engine Running';
  $('kill-state-sub').textContent = paused
    ? 'All scheduled and local heartbeats will exit cleanly without running.'
    : `Scheduled every ${config.cycle_interval_hours || 4} hours (max ${config.max_daily_cycles || 6} cycles/day).`;
  $('btn-toggle-kill').textContent = paused ? 'Resume Engine' : 'Pause Engine';
  $('btn-toggle-kill').className = paused ? 'btn-primary' : 'btn-danger-outline';

  $('directive-input').value = config.manual_directive || '';

  const items = approvalQueue.items || [];
  const pending = items.filter((i) => i.status === 'pending').length;
  const unlocked = computeUnlocked(ledger);
  $('approval-summary').textContent = `${pending} pending · ${items.length} total`;

  const list = $('approval-list');
  if (!items.length) {
    list.innerHTML = `<div class="empty-state">No approval items queued.</div>`;
    return;
  }

  list.innerHTML = [...items]
    .reverse()
    .map((item) => {
      const cost = Number(item.estimated_cost_usd || 0);
      const unaffordable = cost > 0 && cost > unlocked && item.status === 'pending';
      const statusBadge =
        item.status === 'approved'
          ? 'badge-emerald'
          : item.status === 'rejected'
          ? 'badge-coral'
          : 'badge-amber';

      return `
      <div class="approval-item">
        <div class="approval-top">
          <div>
            <div class="approval-title">${escapeHtml(item.title)}</div>
            <div class="muted-text">${escapeHtml(item.experiment_id)} &middot; ${escapeHtml(item.action_type)}</div>
          </div>
          <span class="${statusBadge}">${escapeHtml(item.status.toUpperCase())}</span>
        </div>
        <p class="approval-desc">${escapeHtml(item.description)}</p>
        <div class="approval-meta">
          <span>Cost: ${money(cost)}</span>
          <span>Risk: ${escapeHtml(item.risk_level || 'low')}</span>
          ${item.payload_summary ? `<span>${escapeHtml(item.payload_summary)}</span>` : ''}
        </div>
        ${
          item.status === 'pending'
            ? `<div class="row-actions">
                <button class="btn-primary btn-small" data-approve-id="${escapeHtml(item.id)}" ${unaffordable ? 'disabled title="Exceeds unlocked budget"' : ''}>${unaffordable ? 'Blocked ($0 Guard)' : 'Approve'}</button>
                <button class="btn-danger-outline btn-small" data-reject-id="${escapeHtml(item.id)}">Reject</button>
              </div>`
            : `<div class="muted-text">Decided by ${escapeHtml(item.approved_by || 'human')} on ${escapeHtml(shortDate(item.decided_at))}</div>`
        }
      </div>`;
    })
    .join('');

  list.querySelectorAll('[data-approve-id]').forEach((btn) => {
    btn.addEventListener('click', () => handleApprovalDecision(btn.dataset.approveId, 'approved'));
  });
  list.querySelectorAll('[data-reject-id]').forEach((btn) => {
    btn.addEventListener('click', () => handleApprovalDecision(btn.dataset.rejectId, 'rejected'));
  });
}

function getGhConfig() {
  try {
    return JSON.parse(localStorage.getItem(GH_STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
}

function renderSyncUI() {
  const count = appState.pendingFiles.size;
  $('sync-banner').hidden = count === 0;
  $('sync-banner-count').textContent = `${count} file patch${count === 1 ? '' : 'es'} queued.`;

  const gh = getGhConfig();
  $('sync-mode-badge').textContent = gh.token && gh.repo ? 'GitHub API Mode Ready' : 'Static Patch Mode';
  $('sync-mode-badge').className = gh.token && gh.repo ? 'badge-emerald' : 'badge-slate';

  if (count === 0) {
    $('patch-preview').textContent =
      'No pending edits yet. Toggle Pause, approve an item, set a directive, or log verified revenue to generate a patch.';
    return;
  }

  const lines = [];
  if (appState.cliCommands.length) {
    lines.push('# Copy-ready CLI commands (run inside repo root):');
    appState.cliCommands.forEach((cmd) => lines.push(cmd));
    lines.push('');
  }
  lines.push(`# Queued state file updates (${count}):`);
  for (const [file] of appState.pendingFiles.entries()) {
    lines.push(`- ${file}`);
  }
  $('patch-preview').textContent = lines.join('\n');
}

function renderAll() {
  renderChrome();
  renderFeed();
  renderWallet();
  renderArtifacts();
  renderControl();
  renderSyncUI();
}

function handleTogglePause() {
  if (!appState.raw.config) return;
  const next = structuredClone(appState.raw.config);
  next.paused = !next.paused;
  next.updated_at = new Date().toISOString();
  appState.raw.config = next;
  queueLocalChange(
    'state/config.json',
    next,
    `npm run ${next.paused ? 'pause' : 'resume'}`
  );
  showToast(next.paused ? 'Kill switch queued: PAUSED' : 'Kill switch queued: RESUMED');
}

function handleApprovalDecision(id, status) {
  const queue = structuredClone(appState.raw.approvalQueue);
  const item = queue.items.find((i) => i.id === id);
  if (!item || item.status !== 'pending') return;

  const now = new Date().toISOString();
  const cost = Number(item.estimated_cost_usd || 0);
  if (status === 'approved' && cost > computeUnlocked(appState.raw.ledger)) {
    showToast('Blocked by $0.00 ledger guard: insufficient unlocked budget.');
    return;
  }

  item.status = status;
  item.approved_by = 'human';
  item.decided_at = now;
  queue.updated_at = now;
  appState.raw.approvalQueue = queue;

  queueLocalChange(
    'state/approval_queue.json',
    queue,
    `npm run ${status === 'approved' ? 'approve' : 'reject'} -- ${id}`
  );
  showToast(`${id} marked ${status.toUpperCase()} (queued to sync).`);
}

function handleRevenueSubmit(e) {
  e.preventDefault();
  const amount = Number($('rev-amount').value);
  const source = $('rev-source').value.trim();
  const ref = $('rev-ref').value.trim();
  const note = $('rev-note').value.trim();

  if (!Number.isFinite(amount) || amount <= 0 || !source || !ref) {
    showToast('Enter a valid amount, source, and reference ID.');
    return;
  }

  const nextLedger = structuredClone(appState.raw.ledger);
  if (nextLedger.transactions.some((tx) => tx.type === 'verified_revenue' && tx.reference_id === ref)) {
    showToast('Duplicate reference ID rejected.');
    return;
  }

  const now = new Date().toISOString();
  const tx = {
    id: `tx-${nextLedger.transactions.length + 1}-${Date.now()}`,
    timestamp: now,
    type: 'verified_revenue',
    amount_usd: Math.round(amount * 100) / 100,
    source,
    reference_id: ref,
    verification_type: 'user_dashboard',
    verified_by: 'human',
    note,
  };

  nextLedger.verified_revenue_usd = Math.round((nextLedger.verified_revenue_usd + tx.amount_usd) * 100) / 100;
  nextLedger.unlocked_budget_usd = computeUnlocked(nextLedger);
  nextLedger.updated_at = now;
  nextLedger.transactions.push(tx);

  const nextMetrics = structuredClone(appState.raw.metrics);
  nextMetrics.verified_revenue_usd = nextLedger.verified_revenue_usd;
  nextMetrics.updated_at = now;

  appState.raw.ledger = nextLedger;
  appState.raw.metrics = nextMetrics;

  const safeArg = (s) => `"${String(s).replace(/"/g, '\\"')}"`;
  queueLocalChange(
    'state/ledger.json',
    nextLedger,
    `npm run log-revenue -- --amount=${tx.amount_usd.toFixed(2)} --source=${safeArg(source)} --ref=${safeArg(ref)}${note ? ` --note=${safeArg(note)}` : ''}`
  );
  appState.pendingFiles.set('state/metrics.json', nextMetrics);
  renderSyncUI();

  e.target.reset();
  showToast(`Logged ${money(tx.amount_usd)} verified revenue. Unlocked: ${money(nextLedger.unlocked_budget_usd)}`);
}

async function openArtifactModal(relPath, isHtml) {
  const modal = $('preview-modal');
  const iframe = $('modal-iframe');
  const code = $('modal-code');
  const fullUrl = resolveAssetUrl(relPath);

  $('modal-title').textContent = relPath.split('/').pop() || 'Preview';
  $('modal-path').textContent = relPath;
  $('modal-open-link').href = fullUrl;

  if (isHtml) {
    code.hidden = true;
    iframe.hidden = false;
    iframe.src = fullUrl;
  } else {
    iframe.hidden = true;
    iframe.src = 'about:blank';
    code.hidden = false;
    code.textContent = 'Loading file…';
    try {
      const res = await fetch(`${fullUrl}?t=${Date.now()}`, { cache: 'no-store' });
      code.textContent = res.ok ? await res.text() : `Failed to load ${relPath} (HTTP ${res.status})`;
    } catch (err) {
      code.textContent = `Error loading ${relPath}: ${err.message}`;
    }
  }

  modal.hidden = false;
}

function closeModal() {
  $('preview-modal').hidden = true;
  $('modal-iframe').src = 'about:blank';
}

function toBase64Utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

async function commitQueuedToGitHub() {
  const gh = getGhConfig();
  if (!gh.repo || !gh.token) {
    showToast('Enter repo (owner/repo) and fine-grained PAT first.');
    return;
  }
  if (appState.pendingFiles.size === 0) {
    showToast('No queued state changes to commit.');
    return;
  }

  const branch = gh.branch || 'main';
  const headers = {
    Authorization: `Bearer ${gh.token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
  };

  try {
    for (const [filePath, dataObj] of appState.pendingFiles.entries()) {
      const apiUrl = `https://api.github.com/repos/${gh.repo}/contents/${filePath}`;
      const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, { headers });
      let sha = undefined;
      if (getRes.ok) {
        const meta = await getRes.json();
        sha = meta.sha;
      }

      const content = toBase64Utf8(`${JSON.stringify(dataObj, null, 2)}\n`);
      const putRes = await fetch(apiUrl, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          message: `chore(zeroloop): dashboard update ${filePath}`,
          content,
          branch,
          ...(sha ? { sha } : {}),
        }),
      });
      if (!putRes.ok) {
        const errText = await putRes.text();
        throw new Error(`GitHub PUT ${filePath} failed (${putRes.status}): ${errText.slice(0, 140)}`);
      }
    }

    appState.pendingFiles.clear();
    appState.cliCommands = [];
    renderSyncUI();
    showToast('Committed state updates to GitHub!');
  } catch (err) {
    showToast(`Sync failed: ${err.message}`);
  }
}

function downloadPatchBundle() {
  if (appState.pendingFiles.size === 0) {
    showToast('Nothing queued to download.');
    return;
  }
  const bundle = Object.fromEntries(appState.pendingFiles.entries());
  const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `zeroloop-state-patch-${Date.now()}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Downloaded JSON state patch bundle.');
}

function bindEvents() {
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  $('btn-refresh').addEventListener('click', () => {
    loadState();
    showToast('State reloaded.');
  });
  $('header-kill-pill').addEventListener('click', handleTogglePause);
  $('btn-toggle-kill').addEventListener('click', handleTogglePause);
  $('revenue-form').addEventListener('submit', handleRevenueSubmit);

  $('directive-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('directive-input').value.trim();
    const next = structuredClone(appState.raw.config);
    next.manual_directive = text;
    next.updated_at = new Date().toISOString();
    appState.raw.config = next;
    queueLocalChange(
      'state/config.json',
      next,
      `node runner/cli.js directive "${text.replace(/"/g, '\\"')}"`
    );
    showToast('Manual directive queued for next cycle.');
  });

  $('btn-clear-directive').addEventListener('click', () => {
    $('directive-input').value = '';
    const next = structuredClone(appState.raw.config);
    next.manual_directive = '';
    next.updated_at = new Date().toISOString();
    appState.raw.config = next;
    queueLocalChange('state/config.json', next, `node runner/cli.js directive ""`);
    showToast('Manual directive cleared.');
  });

  $('btn-open-sync').addEventListener('click', () => {
    switchTab('control');
    $('sync-panel').scrollIntoView({ behavior: 'smooth' });
  });
  $('btn-discard-local').addEventListener('click', discardLocalChanges);

  const savedGh = getGhConfig();
  if (savedGh.repo) $('gh-repo').value = savedGh.repo;
  if (savedGh.branch) $('gh-branch').value = savedGh.branch;

  $('github-config-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const repo = $('gh-repo').value.trim();
    const branch = $('gh-branch').value.trim() || 'main';
    const tokenInput = $('gh-token').value.trim();
    const existing = getGhConfig();
    const token = tokenInput || existing.token || '';
    localStorage.setItem(GH_STORAGE_KEY, JSON.stringify({ repo, branch, token }));
    $('gh-token').value = '';
    renderSyncUI();
    showToast('GitHub sync config saved in localStorage.');
  });

  $('btn-forget-token').addEventListener('click', () => {
    localStorage.removeItem(GH_STORAGE_KEY);
    $('gh-repo').value = '';
    $('gh-token').value = '';
    renderSyncUI();
    showToast('GitHub token removed from browser.');
  });

  $('btn-commit-github').addEventListener('click', commitQueuedToGitHub);
  $('btn-copy-patch').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('patch-preview').textContent);
      showToast('Copied patch / CLI commands.');
    } catch {
      showToast('Clipboard blocked — copy manually from box.');
    }
  });
  $('btn-download-patch').addEventListener('click', downloadPatchBundle);

  $('modal-close').addEventListener('click', closeModal);
  $('modal-close-bg').addEventListener('click', closeModal);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('preview-modal').hidden) closeModal();
  });
}

bindEvents();
loadState();
