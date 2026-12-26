# ZeroLoop

A self-prompting, 24/7 autonomous venture engine and mobile-first control dashboard starting with a strict **$0.00** budget.

Zero external npm dependencies. Flat-file state under `state/`. Runs on GitHub Actions free tier and deploys its control dashboard free to GitHub Pages (or Vercel / Cloudflare Pages).

## Core Invariant

```text
unlocked_budget_usd = max(0, verified_revenue_usd - spent_usd - pending_spend_usd)
```

- `starting_capital_usd` is strictly `0`.
- Any spend `> unlocked_budget_usd` or without explicit human approval in `state/approval_queue.json` is refused in code (`runner/ledger.js`).
- Only human-verified dashboard entries (`Log Verified Revenue`) or verified payment webhooks count toward `verified_revenue_usd`.

## Architecture

```text
runner/
  cli.js          # run-once, loop, status, verify-ledger, log-revenue, pause/resume, approve/reject
  engine.js       # Heartbeat orchestrator (kill switch -> daily cap -> 3-role loop -> state persist)
  ledger.js       # Exact-cent $0.00 financial ledger invariant & audit trail
  guardrails.js   # Path jailing, secret leak scanner, forbidden action filter
  pivot.js        # Deterministic kill/pivot evaluator
  llm.js          # Pluggable LLM adapter (gemini, groq, openrouter, openai, anthropic, ollama) + 429 backoff
  mock.js         # Deterministic DRY_RUN=true mode (builds RateCraft micro-tool)
  state.js        # Flat-file state manager + artifacts_index.json generator
  validate.js     # HTML/JS/JSON artifact validator
state/            # Persistent flat files (no database)
workspaces/       # Tangible micro-tools, assets, docs & unsent drafts created by Builder
dashboard/        # Mobile-first dark-mode static control app
scripts/
  build-dashboard.mjs  # Validates state & bundles dashboard/ + state/ + workspaces/ -> dist/
.github/workflows/
  zeroloop.yml    # Cron heartbeat (every 4h) + workflow_dispatch + GitHub Pages deploy
```

## Quick Start (Local, $0.00, No Keys)

```bash
npm test            # Run ledger guard, pivot, guardrail & end-to-end DRY_RUN tests
npm run dry-run     # Execute one deterministic heartbeat cycle
npm run status      # Inspect current state, budget & pending approvals
npm run build       # Validate state JSON and build dist/
npx serve dist      # Preview the control dashboard locally
```

## 5-Step Activation Checklist (24/7 Free-Tier Cloud)

1. **Create a GitHub repository** (public for unlimited free Pages hosting) and push this repo to `main`.
2. **Add free LLM secrets/vars** under **Settings → Secrets and variables → Actions**:
   - Secret `LLM_API_KEY` — free key from Google AI Studio (Gemini), Groq, or OpenRouter.
   - Optional Variable `LLM_PROVIDER` — `gemini` (default), `groq`, `openrouter`, `openai`, or `anthropic`.
   - Optional Variable `LLM_MODEL` — defaults to a free/low-cost model per provider (see `.env.example`).
3. **Enable Actions & workflow write permissions** under **Settings → Actions → General → Workflow permissions → Read and write permissions**. The cron schedule (`.github/workflows/zeroloop.yml`) runs every 4 hours automatically; use **Actions → ZeroLoop Autonomous Heartbeat → Run workflow** to trigger on demand.
4. **Enable GitHub Pages** under **Settings → Pages → Source → GitHub Actions**. Your mobile-first dashboard goes live at `https://<your-username>.github.io/<repo-name>/`.
5. **Run your first live cycle** from the Actions tab (`dry_run: false`), review the generated cycle in **Self-Talk Feed**, and optionally add a fine-grained GitHub PAT (`Contents: Read & Write` only) in **Approvals & Kill → State Sync Mode** (stored strictly in your phone's `localStorage`) for one-tap remote approvals & pause control.

## Safety Boundaries

- **Autonomous:** market research, building static micro-tools/templates, running validations, updating `/state/`, pivoting weak niches, drafting unsent outreach/posts.
- **Queued for human approval (`state/approval_queue.json`):** external emails/DMs, account/KYC/tax/payment setups, public publishing under your identity, spending unlocked budget.
- **Strictly forbidden:** bulk spam, begging messages, phishing, fake reviews/metrics, CAPTCHA/auth/KYC bypass, committing secrets, or unauthorized financial liabilities.

## License

MIT
