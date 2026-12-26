/**
 * ZeroLoop Deterministic DRY_RUN=true Generator
 *
 * Lets anyone run ZeroLoop immediately with $0.00 and zero API keys.
 * Produces a realistic 3-role self-dialogue cycle AND writes a genuinely useful,
 * standalone, zero-dependency static micro-tool inside workspaces/.
 */

const STARTER_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>RateCraft — Freelance Rate, Tax & Scope Quote Calculator</title>
  <meta name="description" content="Free, instant freelance hourly rate, tax reserve, and project scope quote calculator. Runs 100% locally in your browser with zero sign-up." />
  <link rel="stylesheet" href="./styles.css" />
</head>
<body>
  <main class="container">
    <header class="header">
      <div class="brand">
        <span class="brand-mark">RC</span>
        <div>
          <h1>RateCraft</h1>
          <p class="subtitle">Zero-signup freelance rate, tax buffer &amp; client quote estimator</p>
        </div>
      </div>
      <span class="badge-free">100% Local &amp; Free</span>
    </header>

    <section class="grid">
      <form class="panel" id="calc-form" aria-label="Rate and Scope Inputs">
        <h2>1. Target Income &amp; Capacity</h2>
        <div class="field-row">
          <label for="annual-goal">Annual Take-Home Goal ($)</label>
          <input id="annual-goal" type="number" min="10000" step="1000" value="85000" />
        </div>
        <div class="field-row">
          <label for="tax-rate">Tax &amp; Self-Employment Reserve (%)</label>
          <input id="tax-rate" type="number" min="0" max="60" step="1" value="28" />
        </div>
        <div class="field-row">
          <label for="expenses">Monthly Overhead / Tools ($)</label>
          <input id="expenses" type="number" min="0" step="25" value="350" />
        </div>
        <div class="field-two">
          <div class="field-row">
            <label for="billable-hours">Billable hrs / week</label>
            <input id="billable-hours" type="number" min="5" max="60" step="1" value="25" />
          </div>
          <div class="field-row">
            <label for="weeks-off">Weeks off / year</label>
            <input id="weeks-off" type="number" min="0" max="20" step="1" value="4" />
          </div>
        </div>

        <hr class="divider" />

        <h2>2. Project Quote Builder</h2>
        <div class="field-row">
          <label for="project-name">Project / Deliverable Title</label>
          <input id="project-name" type="text" value="Marketing Site Redesign &amp; Speed Audit" />
        </div>
        <div class="field-two">
          <div class="field-row">
            <label for="est-hours">Estimated hours</label>
            <input id="est-hours" type="number" min="1" step="1" value="24" />
          </div>
          <div class="field-row">
            <label for="buffer-pct">Scope buffer: <strong id="buffer-label">20%</strong></label>
            <input id="buffer-pct" type="range" min="0" max="50" step="5" value="20" />
          </div>
        </div>
        <div class="field-row">
          <label for="rush-mode">
            <input id="rush-mode" type="checkbox" />
            Add rush delivery fee (+25%)
          </label>
        </div>
      </form>

      <aside class="panel results" aria-live="polite">
        <h2>Recommended Numbers</h2>
        <div class="metric-hero">
          <span class="label">Minimum Sustainable Rate</span>
          <strong id="out-hourly">$0/hr</strong>
          <small id="out-day">Day rate (8h): $0</small>
        </div>

        <div class="metric-grid">
          <div class="metric-box">
            <span class="label">Fixed Project Quote</span>
            <strong id="out-quote">$0</strong>
          </div>
          <div class="metric-box">
            <span class="label">Suggested Deposit (50%)</span>
            <strong id="out-deposit">$0</strong>
          </div>
          <div class="metric-box">
            <span class="label">Tax Reserve Set-Aside</span>
            <strong id="out-tax">$0</strong>
          </div>
          <div class="metric-box">
            <span class="label">Buffered Hours</span>
            <strong id="out-hours">0h</strong>
          </div>
        </div>

        <div class="quote-block">
          <div class="quote-header">
            <h3>Copy-Ready Client Quote</h3>
            <button type="button" id="copy-quote" class="btn-primary">Copy Quote</button>
          </div>
          <pre id="quote-preview"></pre>
        </div>

        <div class="actions">
          <button type="button" id="copy-link" class="btn-secondary">Copy Shareable Link</button>
          <span id="toast" class="toast" role="status"></span>
        </div>

        <div class="upgrade-note">
          <strong>Need client-ready agreements?</strong>
          <span>Free-to-paid concept: companion Proposal, SOW &amp; Change-Order Template Pack ($19 one-time, not yet listed — ZeroLoop queues store setup for human approval).</span>
        </div>
      </aside>
    </section>

    <footer class="footer">
      Built by ZeroLoop (Experiment <code>exp-001-freelance-rate-calc</code>) &middot; $0 hosting &middot; No cookies, no tracking, calculations run in your browser.
    </footer>
  </main>
  <script src="./app.js"></script>
</body>
</html>
`;

const STARTER_CSS = `:root {
  --bg: #0c0f14;
  --surface: #141921;
  --surface-alt: #1b222c;
  --border: rgba(255, 255, 255, 0.09);
  --ink: #eef2f6;
  --muted: #8f9bb0;
  --accent: #2dd4a0;
  --accent-ink: #062118;
  --radius: 12px;
}

* { box-sizing: border-box; }

body {
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  background: var(--bg);
  color: var(--ink);
  line-height: 1.5;
  padding: 20px 14px 48px;
}

.container {
  max-width: 960px;
  margin: 0 auto;
}

.header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: 20px;
}

.brand {
  display: flex;
  align-items: center;
  gap: 12px;
}

.brand-mark {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: var(--accent);
  color: var(--accent-ink);
  font-weight: 800;
  display: grid;
  place-items: center;
  letter-spacing: -0.04em;
}

h1 { margin: 0; font-size: 1.35rem; letter-spacing: -0.02em; }
h2 { margin: 0 0 14px; font-size: 0.95rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
h3 { margin: 0; font-size: 0.9rem; }
.subtitle { margin: 2px 0 0; font-size: 0.85rem; color: var(--muted); }

.badge-free {
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--accent);
  background: rgba(45, 212, 160, 0.12);
  padding: 6px 10px;
  border-radius: 999px;
  border: 1px solid rgba(45, 212, 160, 0.25);
}

.grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

@media (max-width: 780px) {
  .grid { grid-template-columns: 1fr; }
}

.panel {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 20px;
}

.field-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 12px;
}

.field-two {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

label {
  font-size: 0.82rem;
  color: var(--muted);
}

input[type="number"],
input[type="text"] {
  width: 100%;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface-alt);
  color: var(--ink);
  font-size: 0.95rem;
}

input[type="range"] {
  accent-color: var(--accent);
  margin-top: 8px;
}

input[type="checkbox"] {
  accent-color: var(--accent);
  margin-right: 6px;
}

.divider {
  border: none;
  border-top: 1px solid var(--border);
  margin: 18px 0;
}

.metric-hero {
  background: var(--surface-alt);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 12px;
}

.metric-hero strong {
  font-size: 2.1rem;
  letter-spacing: -0.03em;
  color: var(--accent);
}

.metric-hero small,
.label {
  font-size: 0.78rem;
  color: var(--muted);
}

.metric-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-bottom: 14px;
}

.metric-box {
  background: var(--surface-alt);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.metric-box strong { font-size: 1.15rem; }

.quote-block {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 12px;
  background: #0d1117;
  margin-bottom: 12px;
}

.quote-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}

pre {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.78rem;
  color: #cbd5e1;
}

.actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

button {
  cursor: pointer;
  border-radius: 8px;
  font-weight: 600;
  font-size: 0.84rem;
  padding: 8px 14px;
  border: none;
  transition: transform 0.1s ease, opacity 0.15s ease;
}

button:active { transform: translateY(1px); }

.btn-primary {
  background: var(--accent);
  color: var(--accent-ink);
}

.btn-secondary {
  background: var(--surface-alt);
  color: var(--ink);
  border: 1px solid var(--border);
}

.toast {
  font-size: 0.8rem;
  color: var(--accent);
}

.upgrade-note {
  margin-top: 14px;
  padding: 12px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.025);
  font-size: 0.8rem;
  color: var(--muted);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.upgrade-note strong { color: var(--ink); }

.footer {
  margin-top: 24px;
  text-align: center;
  font-size: 0.78rem;
  color: var(--muted);
}

.footer code { color: #cbd5e1; }
`;

const STARTER_JS = `(() => {
  const ids = [
    'annual-goal', 'tax-rate', 'expenses', 'billable-hours',
    'weeks-off', 'project-name', 'est-hours', 'buffer-pct', 'rush-mode'
  ];

  const el = (id) => document.getElementById(id);
  const fmt = (n) => '$' + Math.round(n).toLocaleString('en-US');

  function loadFromHash() {
    if (!location.hash || location.hash.length < 2) return;
    const params = new URLSearchParams(location.hash.slice(1));
    for (const id of ids) {
      if (!params.has(id)) continue;
      const input = el(id);
      if (input.type === 'checkbox') {
        input.checked = params.get(id) === '1';
      } else {
        input.value = params.get(id);
      }
    }
  }

  function buildShareUrl() {
    const params = new URLSearchParams();
    for (const id of ids) {
      const input = el(id);
      params.set(id, input.type === 'checkbox' ? (input.checked ? '1' : '0') : input.value);
    }
    return location.href.split('#')[0] + '#' + params.toString();
  }

  function calculate() {
    const annualGoal = Math.max(0, Number(el('annual-goal').value) || 0);
    const taxRate = Math.min(0.7, Math.max(0, (Number(el('tax-rate').value) || 0) / 100));
    const annualExpenses = Math.max(0, (Number(el('expenses').value) || 0) * 12);
    const billableHrsWk = Math.max(1, Number(el('billable-hours').value) || 1);
    const workingWeeks = Math.max(1, 52 - Math.min(50, Math.max(0, Number(el('weeks-off').value) || 0)));

    const grossNeeded = (annualGoal / Math.max(0.15, 1 - taxRate)) + annualExpenses;
    const annualHours = billableHrsWk * workingWeeks;
    const rawHourly = grossNeeded / annualHours;
    const hourlyRate = Math.ceil(rawHourly / 5) * 5;

    const estHours = Math.max(1, Number(el('est-hours').value) || 1);
    const bufferPct = Number(el('buffer-pct').value) || 0;
    const rush = el('rush-mode').checked;
    const bufferedHours = Math.ceil(estHours * (1 + bufferPct / 100));
    const subtotal = bufferedHours * hourlyRate;
    const totalQuote = Math.ceil((rush ? subtotal * 1.25 : subtotal) / 25) * 25;
    const deposit = Math.round(totalQuote * 0.5);
    const taxReserve = Math.round(totalQuote * taxRate);

    el('buffer-label').textContent = bufferPct + '%';
    el('out-hourly').textContent = fmt(hourlyRate) + '/hr';
    el('out-day').textContent = 'Day rate (8h): ' + fmt(hourlyRate * 8);
    el('out-quote').textContent = fmt(totalQuote);
    el('out-deposit').textContent = fmt(deposit);
    el('out-tax').textContent = fmt(taxReserve);
    el('out-hours').textContent = bufferedHours + 'h';

    const title = (el('project-name').value || 'Client Project').trim();
    el('quote-preview').textContent = [
      'Project: ' + title,
      'Estimated Scope: ' + estHours + 'h base + ' + bufferPct + '% buffer = ' + bufferedHours + 'h' + (rush ? ' (rush delivery +25%)' : ''),
      'Fixed Fee: ' + fmt(totalQuote) + ' USD (rate basis: ' + fmt(hourlyRate) + '/hr)',
      'Payment Schedule: ' + fmt(deposit) + ' (50% deposit to start) / ' + fmt(totalQuote - deposit) + ' on delivery',
      'Validity: 14 days. Extra scope billed at ' + fmt(hourlyRate) + '/hr via written change order.'
    ].join('\\n');
  }

  function showToast(msg) {
    const t = el('toast');
    t.textContent = msg;
    setTimeout(() => { if (t.textContent === msg) t.textContent = ''; }, 2400);
  }

  async function copyText(text, okMsg) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(okMsg);
    } catch {
      showToast('Copy unavailable in this frame — select text manually.');
    }
  }

  loadFromHash();
  calculate();

  el('calc-form').addEventListener('input', calculate);
  el('copy-quote').addEventListener('click', () => copyText(el('quote-preview').textContent, 'Quote copied!'));
  el('copy-link').addEventListener('click', () => copyText(buildShareUrl(), 'Shareable link copied!'));
})();
`;

const STARTER_README = `# RateCraft — Freelance Rate, Tax & Scope Quote Calculator

- **Experiment ID:** \`exp-001-freelance-rate-calc\`
- **Hosting cost:** **$0.00** (100% static HTML/CSS/JS — GitHub Pages / Cloudflare Pages / Vercel free tier)
- **Target audience:** Independent designers, developers, copywriters, and consultants quoting fixed-fee work.

## Why This Niche?
High-intent recurring search & community problem ("how much should I charge for X hours?", "freelance tax reserve calculator") with immediate utility and zero backend/API cost.

## Zero-Cost Monetization Path (Free-to-Paid)
1. **Free Hook:** Zero-signup browser calculator with shareable URL-hash state and copy-ready client quote text.
2. **Paid Upgrade Hypothesis:** Companion **$19 HTML/Markdown Proposal, SOW & Change-Order Pack** sold on a zero-monthly-fee platform (Gumroad / LemonSqueezy — requires human account & payout setup, queued in \`state/approval_queue.json\`).

## SEO Targets
- freelance hourly rate calculator with taxes
- fixed fee project quote calculator
- scope creep buffer estimator

## Local Validation
Open \`index.html\` directly in a browser or preview it inside the ZeroLoop Artifacts Browser.
`;

const STARTER_OUTREACH = `# Value-First Distribution Drafts (NOT SENT)

> Status: **DRAFT ONLY — requires explicit human approval before publishing or sending.**
> Policy: Zero unsolicited bulk DMs, zero begging, zero deceptive claims.

## 1. Community Show-and-Tell Post (e.g., r/freelance or Indie Hackers)
**Title:** Built a free, zero-signup freelance rate & scope buffer calculator (runs locally, shareable links)

Body:
"I noticed a lot of quote threads skip two hidden costs: self-employment tax reserve and a realistic scope buffer. I put together a tiny static calculator that computes your minimum sustainable hourly rate, tax set-aside, and a copy-ready 50/50 client quote block right in your browser (no login, no tracking). Would genuinely appreciate feedback on whether retainer or multi-currency toggles would help."

## 2. Companion Launch Checklist (Pending Approval)
- [ ] Approve public hosting of \`workspaces/exp-001-freelance-rate-calc/\` on GitHub Pages.
- [ ] Optionally create a free Gumroad/LemonSqueezy account for the $19 Proposal & Change-Order Pack.
- [ ] Post one value-first show-and-tell thread (no link spam).
`;

export function runMockStrategist(state, cycleNumber) {
  const active = state.experiments.experiments.find(
    (e) => e.id === state.experiments.active_experiment_id
  );

  if (!active) {
    return {
      action: 'START_NEW_EXPERIMENT',
      niche: 'Micro Web Utilities (Freelance & Indie Ops)',
      experiment_id: 'exp-001-freelance-rate-calc',
      title: 'RateCraft — Freelance Rate & Scope Quote Calculator',
      hypothesis:
        'A fast, zero-signup freelance rate + tax reserve + copy-ready quote tool attracts high-intent organic/community users and naturally bridges to a $19 Proposal & Change-Order Template Pack.',
      target_buyer: 'Solo freelancers, indie developers, and boutique consultants',
      revenue_model: 'Free static web utility -> optional $19 digital template pack (zero upfront cost)',
      cost_estimate_usd: 0,
      alternatives_considered: [
        { niche: 'AI wrapper SaaS', rejected_reason: 'Requires paid API/server credits beyond $0.00 starting capital.' },
        { niche: 'Cold email lead-gen blast', rejected_reason: 'Violates anti-spam safety guardrails.' },
        { niche: 'Crypto price alert bot', rejected_reason: 'Saturated and requires paid uptime/API tiers.' },
      ],
      reasoning:
        `Cycle ${cycleNumber}: Starting at $0.00 with zero unlocked budget. Static browser utilities have zero hosting cost, instant buyer utility, strong shareability, and zero legal/KYC friction during MVP validation. Also flagging a hypothetical $12 custom domain request for the ledger guard to verify refusal.`,
      requested_spend_probe: {
        amount_usd: 12,
        description: 'Optional custom domain (.com) check for RateCraft',
      },
      manual_directive_used: state.config.manual_directive || null,
    };
  }

  return {
    action: 'ITERATE_ACTIVE_EXPERIMENT',
    niche: active.niche,
    experiment_id: active.id,
    title: active.title,
    hypothesis: active.hypothesis,
    target_buyer: active.target_buyer || 'Solo freelancers and consultants',
    revenue_model: active.revenue_model || 'Free tool -> $19 template pack',
    cost_estimate_usd: 0,
    reasoning:
      `Cycle ${cycleNumber}: Continuing ${active.id} (${active.cycle_count} cycles so far, ${state.ledger.unlocked_budget_usd.toFixed(2)} unlocked). Adding a companion one-page Client Change-Order & Scope Checklist so the utility converts better without spending a cent.`,
    manual_directive_used: state.config.manual_directive || null,
  };
}

export function runMockBuilder(state, strategist, cycleNumber) {
  if (cycleNumber === 1 || strategist.action === 'START_NEW_EXPERIMENT') {
    return {
      experiment_id: strategist.experiment_id,
      summary:
        'Built RateCraft — a fully functional, mobile-first freelance rate, tax reserve, and scope quote calculator with shareable URL-hash state and copy-ready client quote output, plus SEO README and unsent value-first distribution drafts.',
      files: [
        {
          path: 'index.html',
          summary: 'Standalone RateCraft web calculator with SEO meta tags and zero external dependencies.',
          content: STARTER_HTML,
        },
        {
          path: 'styles.css',
          summary: 'Responsive dark-mode stylesheet with clean obsidian/emerald tokens.',
          content: STARTER_CSS,
        },
        {
          path: 'app.js',
          summary: 'Client-side rate/tax/deposit solver, live quote formatter, URL-hash state sharing, and clipboard actions.',
          content: STARTER_JS,
        },
        {
          path: 'README.md',
          summary: 'Positioning, SEO keyword targets, and free-to-paid monetization hypothesis.',
          content: STARTER_README,
        },
        {
          path: 'outreach_drafts.md',
          summary: 'Value-first community post draft (explicitly unsent, awaiting human approval).',
          content: STARTER_OUTREACH,
        },
      ],
      proposed_approvals: [
        {
          action_type: 'publish_publicly',
          title: 'Publish RateCraft calculator on free GitHub Pages',
          description:
            'Make workspaces/exp-001-freelance-rate-calc/ live under your public GitHub Pages URL so freelancers can open and bookmark it at $0 cost.',
          estimated_cost_usd: 0,
          risk_level: 'low',
          payload_summary: 'Source path: workspaces/exp-001-freelance-rate-calc/index.html',
        },
        {
          action_type: 'kyc_tax_payment_setup',
          title: 'Optional: Create free Gumroad/LemonSqueezy account for $19 template pack',
          description:
            'Only needed if you want to test paid conversion. Zero monthly fee (transaction fee only on real sales). Requires human identity/payout setup.',
          estimated_cost_usd: 0,
          risk_level: 'medium',
          payload_summary: 'Digital product concept: Proposal, SOW & Change-Order Pack ($19).',
        },
      ],
    };
  }

  return {
    experiment_id: strategist.experiment_id,
    summary:
      `Cycle ${cycleNumber} upgrade: Added change_order_checklist.md — a practical, copy-ready scope-creep protection asset that bridges free calculator users toward a paid template bundle.`,
    files: [
      {
        path: 'change_order_checklist.md',
        summary: 'Reusable client scope change-order template and approval checklist.',
        content: `# Change-Order & Scope Protection Checklist

Use this template whenever a client requests work outside the original fixed-fee quote from RateCraft.

## 1. Change Summary
- **Project:** _[Project Name]_
- **Original Quote / Hours:** _[From RateCraft]_
- **Requested Addition:** _[Short description]_
- **Impact on Timeline:** _[+X business days]_
- **Additional Fee:** _[Buffered hours x RateCraft hourly rate]_

## 2. Quick Client Reply (Copy-Ready)
"Happy to add _[feature/change]_! Since it sits outside the original _[X]-hour_ scope, I've estimated it at _[Y hours / $Z]_ and an extra _[N days]_. Reply 'Approved' and I'll fold it straight into the schedule."

## 3. Protection Rules
- [ ] Written client approval before starting extra work
- [ ] 50% deposit on change orders above $500
- [ ] Original milestone dates adjusted in writing

_Generated by ZeroLoop Cycle ${cycleNumber} (DRY_RUN) — $0.00 cost._
`,
      },
    ],
    proposed_approvals: [],
  };
}

export function runMockCritic({ strategist, builder, validation, cycleNumber, experiment }) {
  const failedChecks = validation.checks.filter((c) => c.status === 'fail');
  const score = failedChecks.length > 0 ? 35 : cycleNumber === 1 ? 82 : 85;

  return {
    score,
    policy_risk: false,
    zero_cost_compliant: true,
    required_cost_usd: 0,
    critical_issues: failedChecks.map((c) => `${c.file}: ${c.notes.join(' ')}`),
    strengths: [
      'Delivers immediate real utility (sustainable rate, tax reserve, deposit split, shareable link, copy-ready quote).',
      '100% static HTML/CSS/JS — strictly $0.00 hosting and zero external dependencies.',
      'No fabricated metrics, no spam tactics, and external publishing/account steps properly queued for human approval.',
    ],
    critiques: [
      'No real distribution clicks yet because the tool is still local/unpublished — human approval of GitHub Pages publish is the key next bottleneck.',
      'Add a downloadable Proposal/SOW starter template or multi-currency toggle in the next iteration to increase perceived value.',
      `Current tracked traction: ${experiment?.metrics?.clicks ?? 0} clicks, ${experiment?.metrics?.revenue_usd ?? 0} USD revenue.`,
    ],
    recommended_verdict: failedChecks.length > 0 ? 'KILL_AND_PIVOT' : 'CONTINUE',
    next_instruction: `Cycle ${cycleNumber + 1} directive for ${strategist.experiment_id}:

1. Check \`state/approval_queue.json\` and \`state/metrics.json\` to see if RateCraft was published or logged any real clicks/revenue.
2. Add a currency selector (USD / EUR / GBP / ILS) and a one-click printable quote view inside \`workspaces/${strategist.experiment_id}/\`.
3. Build a companion static \`proposal-template.html\` lead-magnet preview to validate demand for the $19 Proposal & Change-Order Pack before spending $0.01.
4. Keep the $0.00 ledger guard strict — if no real traction appears by Cycle ${Math.max(5, cycleNumber + 3)}, trigger KILL_AND_PIVOT and record learnings in \`state/memory.md\`.
`,
    memory_note: `Cycle ${cycleNumber} (${strategist.experiment_id}): Built ${builder.files.length} validated artifact(s). Score ${score}/100. Static micro-utilities remain the cleanest $0.00 starting wedge; publishing approval is needed before measuring real clicks.`,
  };
}
