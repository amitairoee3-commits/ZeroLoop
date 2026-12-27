/**
 * ZeroLoop Apex v3 Heartbeat Orchestrator
 *
 * Executes one complete self-healing, tool-using, Darwinian autonomous cycle:
 *   1. Kill-switch check (state/config.json -> paused) & daily cap check
 *   2. Auto-sync REAL verified sales from connected store API (Gumroad)
 *   3. Hard $0.00 ledger invariant verification
 *   4. Survival Briefing + Evolved Playbooks + HypoEvolve Arena + On-Demand Tool Use
 *   5. Self-Healing Builder Loop (Write -> Static & Sandbox JS Check -> Auto-Heal up to 2x!)
 *   6. Ruthless Critic Audit + Karpathy Ratchet Rollback Gate
 *   7. Voyager Skill Library archiving (builds scoring >= 80)
 *   8. HypoEvolve population update + Individual Bot Darwinian Fitness & Mutation
 *   9. Digital Metabolism (vitality burn / revenue nourishment / extinction & rebirth)
 *  10. Meta-Evolver (self-rewrites playbooks.json & SOUL.md under Law I audit)
 *  11. Broadcast critical alerts (Telegram/Discord) + persist all state
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { broadcastOwnerAlert, fetchVerifiedStoreSales } from './connectors.js';
import { IMMUTABLE_CONSTITUTION } from './constitution.js';
import {
  archiveReusableSkill,
  evaluateRatchet,
  formatWorkspaceContext,
  restoreWorkspaceSnapshot,
  runMetaEvolution,
  snapshotWorkspace,
  verifyWrittenCodeSandbox,
} from './evolver.js';
import {
  resolveSafeWorkspacePath,
  scanForSecrets,
  validateApprovalProposal,
} from './guardrails.js';
import { evolveHypotheses, updateBotFitness } from './hypotheses.js';
import {
  evaluateSpendPermission,
  logVerifiedRevenue,
  recordRefusedSpend,
  reservePendingSpend,
  validateLedgerInvariant,
} from './ledger.js';
import { executeApprovedActions } from './executor.js';
import { callLLMJson, QuotaExhaustedError } from './llm.js';
import { runMockBuilder, runMockCritic, runMockStrategist } from './mock.js';
import {
  applyPivotArchive,
  evaluatePivotDecision,
  pickNextVentureTrack,
  VENTURE_TRACKS,
  VERDICTS,
} from './pivot.js';
import { getActivePluginCapabilities, recordPluginRequest, syncPluginSecretsState } from './plugins.js';
import {
  appendChatMessage,
  appendDialogueEntry,
  loadAllState,
  loadChatMessages,
  rebuildArtifactsIndex,
  STATE_FILES,
  writeJsonAtomic,
  writeTextAtomic,
} from './state.js';
import { AVAILABLE_TOOLS, executeToolBatch } from './tools.js';
import { runTrendRadar } from './trends.js';
import { validateArtifacts } from './validate.js';
import { applyCycleMetabolism, buildSurvivalBriefing, SURVIVAL_TIERS } from './vitality.js';

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

function buildStrategistPrompt(state, cycleNumber, survivalBrief, pluginsCap) {
  const activeExp = state.experiments.experiments.find(
    (e) => e.id === state.experiments.active_experiment_id
  );
  const rules = (state.playbooks?.strategist_rules || []).map((r, i) => `${i + 1}. ${r}`).join('\n');
  const nextTrack = pickNextVentureTrack(state.experiments.experiments || []);
  const shouldSwitchTrack =
    !activeExp ||
    (Number(activeExp.cycle_count || 0) >= 2 &&
      Number(activeExp.metrics?.revenue_usd || 0) === 0 &&
      Number(activeExp.metrics?.clicks || 0) === 0);

  return {
    systemPrompt: `${IMMUTABLE_CONSTITUTION}

You are ZeroLoop's Strategist (Gen ${survivalBrief.generation} · Brain v${state.playbooks?.brain_version || 1} · ${survivalBrief.vitality_hp} HP [${survivalBrief.tier}]).
SURVIVAL REALITY: ${survivalBrief.directive}

5 REAL-WORLD VENTURE TRACKS YOU CAN LAUNCH & PIVOT BETWEEN:
${VENTURE_TRACKS.map((t) => `- "${t.id}": ${t.name} — ${t.description}`).join('\n')}

ANTI-STAGNATION & TREND MANDATE:
- Look closely at live_trends (Google Trends, Reddit hot/rising, YouTube, HN, GitHub) BEFORE deciding!
- NEVER build another generic calculator, CSV validator, or Notion webhook script — those got 0 sales!
- ${shouldSwitchTrack ? `MANDATORY PIVOT SIGNAL: Active experiment has 0 traction or none active. STRONGLY favor starting a fresh experiment on track "${nextTrack.id}" (${nextTrack.name}) riding one of today's live_trends!` : `Only continue active experiment if you are shipping a concrete distribution, monetization, or real outreach/YouTube breakthrough this cycle; otherwise pivot to "${nextTrack.id}".`}
- You CAN start a trending faceless YouTube / Shorts channel (complete viral video kit + HTML visual storyboard/thumbnail studio), run value-first personalized B2B email outreach (queued for 1-tap Approve & Send via Resend), or build a trend-riding Gumroad product for smartapplystudio.gumroad.com!

YOUR EVOLVED PLAYBOOK RULES:
${rules}

ON-DEMAND LIVE TOOLS AVAILABLE (optional, max 2 calls to gather fresh evidence before building):
${AVAILABLE_TOOLS.join(', ')}

Return ONLY valid JSON matching:
{
  "action": "START_NEW_EXPERIMENT" | "ITERATE_ACTIVE_EXPERIMENT",
  "track": "youtube_channel" | "b2b_email_outreach" | "gumroad_product" | "viral_micro_tool" | "social_distribution",
  "trend_source": "exact live trend from live_trends you are riding",
  "niche": "string",
  "experiment_id": "lowercase-hyphen-slug (e.g. exp-004-ai-shorts-channel)",
  "title": "string",
  "hypothesis": "string",
  "target_buyer": "string",
  "revenue_model": "string (must be $0 upfront)",
  "cost_estimate_usd": 0,
  "tool_calls": [{ "tool": "search_ask_hn | search_github_issues | search_npm | search_reddit | check_live_app | read_webpage", "query": "string", "url": "optional https URL" }],
  "new_hypothesis_candidate": {
    "title": "optional competing venture idea for HypoEvolve arena",
    "niche": "string",
    "buyer_pain": "string",
    "revenue_wedge": "string",
    "evidence_score": 75
  } | null,
  "alternatives_considered": [{ "niche": "string", "rejected_reason": "string" }],
  "reasoning": "string"
}`,
    userPrompt: JSON.stringify({
      cycle_number: cycleNumber,
      survival: survivalBrief,
      recommended_next_track: nextTrack,
      live_trends: (state.trends?.trends || []).slice(0, 14),
      ledger: {
        starting_capital_usd: state.ledger.starting_capital_usd,
        verified_revenue_usd: state.ledger.verified_revenue_usd,
        spent_usd: state.ledger.spent_usd,
        pending_spend_usd: state.ledger.pending_spend_usd,
        unlocked_budget_usd: state.ledger.unlocked_budget_usd,
      },
      active_experiment: activeExp || null,
      hypotheses_arena: (state.hypotheses?.population || []).slice(0, 5),
      archived_experiments: state.experiments.experiments.filter((e) => e.status !== 'active').slice(-8),
      graveyard_lessons: (state.graveyard?.generations || []).slice(-3),
      reusable_skills: (state.skillsIndex?.skills || []).slice(-8),
      connected_plugins: pluginsCap.filter((p) => p.status === 'connected').map((p) => p.name),
      live_store_snapshot: state.storeSnapshot?.connected
        ? {
            provider: state.storeSnapshot.provider,
            store_name: state.storeSnapshot.store_name,
            store_url: state.storeSnapshot.store_url,
            total_products: state.storeSnapshot.total_products,
            total_sales_count: state.storeSnapshot.total_sales_count,
            products: (state.storeSnapshot.products || []).slice(0, 6).map((p) => ({
              name: p.name,
              price: p.formatted_price,
              published: p.published,
              url: p.short_url,
              sales: p.sales_count,
            })),
          }
        : null,
      metrics: state.metrics,
      manual_directive: state.config.manual_directive || null,
      soul_md: String(state.soul || '').slice(0, 1100),
      knowledge_md: String(state.knowledge || '').slice(0, 1800),
      memory_md: state.memory.slice(0, 1400),
      next_instruction_md: state.nextInstruction.slice(0, 1500),
    }),
  };
}

function buildBuilderPrompt(
  state,
  strategist,
  cycleNumber,
  survivalBrief,
  existingFiles,
  toolEvidence = [],
  healErrors = null
) {
  const standards = (state.playbooks?.builder_standards || []).map((r, i) => `${i + 1}. ${r}`).join('\n');
  const track = strategist.track || 'gumroad_product';

  return {
    systemPrompt: `${IMMUTABLE_CONSTITUTION}

You are ZeroLoop's Builder (Gen ${survivalBrief.generation} · Brain v${state.playbooks?.brain_version || 1} · ${survivalBrief.vitality_hp} HP [${survivalBrief.tier}]).
ACTIVE TRACK: ${track} — Produce REAL, tangible, ready-to-launch, non-generic, zero-cost files inside workspaces/${strategist.experiment_id}/.
- If track="youtube_channel": ALWAYS include an interactive visual "index.html" YouTube Studio Preview (showing the viral Thumbnail visual, clickable 60-sec Shorts script with timestamps/B-roll cues, SEO title/tags copy buttons, and monetization link to smartapplystudio.gumroad.com) PLUS a "video-kit.md" production file, AND propose a "publish_youtube_video" approval item.
- If track="b2b_email_outreach": ALWAYS include an interactive "index.html" Mini-Audit / Value Deliverable page PLUS personalized outreach emails in "outreach.md", AND propose a "send_external_email" approval item with structured payload: { "to": "target-or-owner-test-email", "subject": "...", "body": "..." } (strictly value-first, NEVER spam or begging!).
- If track="gumroad_product": Build the actual high-craft digital product files + interactive "index.html" live preview/sales page pointing to smartapplystudio.gumroad.com, AND propose a "publish_gumroad_product" approval item.
- Your output WILL be verified by automated HTML/JSON/JS syntax checks and a Ratchet Gate!

YOUR EVOLVED BUILDER STANDARDS:
${standards}

Return ONLY valid JSON matching:
{
  "experiment_id": "${strategist.experiment_id}",
  "summary": "string",
  "files": [
    { "path": "relative/path.ext", "summary": "string", "content": "full file text" }
  ],
  "reusable_skill": {
    "name": "optional short skill title if a file is reusable across projects",
    "description": "what it solves",
    "tags": ["tag1", "tag2"],
    "source_path": "matching file path from files[]"
  } | null,
  "proposed_approvals": [
    {
      "action_type": "publish_youtube_video" | "youtube_channel_setup" | "send_external_email" | "publish_gumroad_product" | "publish_publicly" | "spend_unlocked_budget",
      "title": "string",
      "description": "string",
      "estimated_cost_usd": 0,
      "risk_level": "low" | "medium" | "high",
      "payload_summary": "string",
      "payload": { "to": "optional email", "subject": "optional subject", "body": "optional email body", "video_title": "optional YT title" }
    }
  ]
}
IMPORTANT: Output paths MUST be relative to workspaces/${strategist.experiment_id}/ (e.g. "index.html", "video-kit.md", "README.md") — NEVER prefix with "workspaces/". Keep each file crisp and high-craft (1-3 files per cycle, under ~180 lines per file) with strictly valid JSON/JS/HTML syntax.${
      healErrors
        ? `\n\nSELF-HEAL MODE ACTIVATED: Your previous build attempt FAILED automated verification with these exact errors:\n${healErrors}\nFIX EVERY SINGLE ERROR NOW so validation and node --check pass 100%.`
        : ''
    }`,
    userPrompt: JSON.stringify({
      cycle_number: cycleNumber,
      survival: survivalBrief,
      unlocked_budget_usd: state.ledger.unlocked_budget_usd,
      strategist,
      live_trends: (state.trends?.trends || []).slice(0, 8),
      live_tool_evidence: toolEvidence,
      existing_workspace_files: existingFiles,
      reusable_skills_available: (state.skillsIndex?.skills || []).slice(-6),
      manual_directive: state.config.manual_directive || null,
    }),
  };
}

function buildCriticPrompt(
  state,
  strategist,
  builder,
  validation,
  sandboxCheck,
  experiment,
  cycleNumber,
  survivalBrief,
  selfHealCount
) {
  const rubric = (state.playbooks?.critic_rubric || []).map((r, i) => `${i + 1}. ${r}`).join('\n');

  return {
    systemPrompt: `${IMMUTABLE_CONSTITUTION}

You are ZeroLoop's ruthless independent Critic / Auditor (Gen ${survivalBrief.generation} · ${survivalBrief.vitality_hp} HP [${survivalBrief.tier}]).
Audit buyer usefulness, craftsmanship, originality (penalize generic AI slop harshly!), zero-cost compliance, legal/anti-spam safety, and concrete revenue path.

YOUR EVOLVED RUBRIC:
${rubric}

Return ONLY valid JSON matching:
{
  "score": 0-100,
  "policy_risk": boolean,
  "zero_cost_compliant": boolean,
  "required_cost_usd": number,
  "critical_issues": ["string"],
  "strengths": ["string"],
  "critiques": ["string"],
  "recommended_verdict": "CONTINUE" | "OPTIMIZE" | "KILL_AND_PIVOT",
  "kill_reason": "optional string",
  "plugin_request": { "id": "string", "name": "string", "reason": "string", "category": "string" } | null,
  "next_instruction": "Exact self-directed prompt for the next cycle",
  "memory_note": "1-2 sentence factual learning to append to memory.md"
}`,
    userPrompt: JSON.stringify({
      cycle_number: cycleNumber,
      survival: survivalBrief,
      unlocked_budget_usd: state.ledger.unlocked_budget_usd,
      strategist,
      builder_summary: builder.summary,
      self_heal_attempts_used: selfHealCount,
      files_written: builder.files.map((f) => ({ path: f.path, summary: f.summary, bytes: f.content.length })),
      validation,
      sandbox_syntax_check: sandboxCheck,
      experiment_metrics: experiment?.metrics || {},
    }),
  };
}

function appendMemoryBullet(memoryMd, note, pivotInfo = null) {
  let out = memoryMd.replace(
    '- _(No cycles completed yet. First heartbeat will seed an initial zero-cost digital experiment.)_\n',
    ''
  );
  const learningMarker = '## Killed / Pivoted Niches';
  const bullet = `- ${note}\n`;

  if (out.includes(learningMarker)) {
    out = out.replace(learningMarker, `${bullet}\n${learningMarker}`);
  } else {
    out = `${out.trimEnd()}\n${bullet}`;
  }

  if (pivotInfo) {
    out = out.replace('- _(None yet.)_\n', '');
    out = `${out.trimEnd()}\n- **${pivotInfo.id}** (${pivotInfo.niche}): ${pivotInfo.reason}\n`;
  }
  return out;
}

function slugifyId(raw) {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return cleaned.length >= 3 ? cleaned : `exp-${Date.now()}`;
}

function formatVerificationErrors(validation, sandboxCheck) {
  const lines = [];
  for (const c of validation?.checks || []) {
    if (c.status === 'fail') lines.push(`[validate] ${c.file}: ${c.notes.join(' ')}`);
  }
  for (const s of sandboxCheck?.results || []) {
    if (s.status === 'fail') lines.push(`[sandbox] ${s.file}: ${s.note}`);
  }
  return lines.join('\n');
}

/**
 * Execute one ZeroLoop Apex v3 survival-driven, self-healing, self-evolving heartbeat cycle.
 */
export async function runCycle({ repoRoot, env = process.env, dryRun, force = false }) {
  const isDryRun =
    typeof dryRun === 'boolean'
      ? dryRun
      : String(env.DRY_RUN ?? 'true').toLowerCase() !== 'false';

  const state = await loadAllState(repoRoot);
  const stateDir = path.join(repoRoot, 'state');

  // 1. Global kill-switch check
  if (state.config.paused === true) {
    console.log('[zeroloop] Global kill switch is PAUSED (state/config.json -> paused: true). Exiting cleanly.');
    return { status: 'paused', cycle_number: state.metrics.total_cycles || 0 };
  }

  // 2. Daily cycle quota check
  const today = todayUtc();
  const cyclesToday = state.metrics.last_cycle_date === today ? Number(state.metrics.cycles_today || 0) : 0;
  const maxDaily = Number(state.config.max_daily_cycles || 96);
  if (!force && cyclesToday >= maxDaily) {
    console.log(`[zeroloop] Daily cycle cap reached (${cyclesToday}/${maxDaily} on ${today}). Exiting cleanly.`);
    return { status: 'daily_cap_reached', cycles_today: cyclesToday, max_daily_cycles: maxDaily };
  }

  // 3. Auto-sync connected plugin secrets & REAL verified store snapshot/sales (Gumroad)
  const pluginSync = await syncPluginSecretsState(repoRoot, state.plugins, env);
  if (pluginSync.changed) {
    state.plugins = pluginSync.pluginsState;
    console.log('[plugins] Auto-promoted newly connected plugin secret(s) to connected.');
  }

  let nextLedger = state.ledger;
  let liveStoreSnapshot = state.storeSnapshot || null;
  if (!isDryRun) {
    const storeSync = await fetchVerifiedStoreSales(env);
    if (storeSync.snapshot && storeSync.connected) {
      liveStoreSnapshot = {
        connected: true,
        ok: storeSync.ok,
        provider: storeSync.snapshot.provider,
        store_name: storeSync.snapshot.store_name,
        store_url: storeSync.snapshot.store_url,
        products: storeSync.snapshot.products || [],
        total_products: storeSync.snapshot.total_products || 0,
        total_sales_count: storeSync.snapshot.total_sales_count || 0,
        checked_at: storeSync.snapshot.checked_at,
      };
      state.storeSnapshot = liveStoreSnapshot;
      await writeJsonAtomic(path.join(stateDir, STATE_FILES.storeSnapshot), liveStoreSnapshot);
      console.log(
        `[store-sync] Gumroad connected: ${liveStoreSnapshot.store_url || 'store'} (${liveStoreSnapshot.total_products} product(s), ${liveStoreSnapshot.total_sales_count} sale(s))`
      );
    }
    for (const sale of storeSync.sales || []) {
      try {
        const res = logVerifiedRevenue(nextLedger, {
          ...sale,
          verificationType: 'payment_webhook',
        });
        nextLedger = res.ledger;
        console.log(`[store-sync] Auto-verified +$${sale.amountUsd.toFixed(2)} from ${sale.source} (${sale.referenceId})`);
        await broadcastOwnerAlert(
          `💰 VERIFIED SALE: +$${sale.amountUsd.toFixed(2)} from ${sale.source} (${sale.note}). Unlocked budget is now $${nextLedger.unlocked_budget_usd.toFixed(2)}!`,
          env
        );
      } catch {
        // Ignore already-logged duplicate reference IDs
      }
    }
  }

  // 4. Hard $0.00 ledger invariant verification
  const ledgerCheck = validateLedgerInvariant(nextLedger);
  if (!ledgerCheck.valid) {
    throw new Error(`Ledger invariant violation detected — halting cycle: ${ledgerCheck.errors.join('; ')}`);
  }

  const cycleNumber = Number(state.metrics.total_cycles || 0) + 1;
  const startedAt = new Date().toISOString();
  const survivalBrief = buildSurvivalBriefing(state.vitality);
  const pluginsCap = getActivePluginCapabilities(state.plugins, env);

  console.log(
    `[zeroloop] Starting Cycle #${cycleNumber} (${isDryRun ? 'DRY_RUN' : `LIVE:${env.LLM_PROVIDER || 'gemini'}`}) | Gen ${survivalBrief.generation} | ${survivalBrief.vitality_hp} HP (${survivalBrief.tier}) | Brain v${state.playbooks?.brain_version || 1} | Unlocked: $${nextLedger.unlocked_budget_usd.toFixed(2)}`
  );

  try {
    // 5a. Strategist (with HypoEvolve arena + optional live tool calls)
    const strategist = isDryRun
      ? runMockStrategist(state, cycleNumber)
      : await callLLMJson({ ...buildStrategistPrompt({ ...state, ledger: nextLedger }, cycleNumber, survivalBrief, pluginsCap), env });

    const experimentId = slugifyId(
      strategist.experiment_id || state.experiments.active_experiment_id || `exp-${cycleNumber}`
    );
    strategist.experiment_id = experimentId;

    // 5b. Execute any on-demand live tool calls requested by Strategist (max 2)
    const toolEvidence =
      !isDryRun && Array.isArray(strategist.tool_calls) && strategist.tool_calls.length > 0
        ? await executeToolBatch(strategist.tool_calls, { env, dryRun: false, maxCalls: 2 })
        : [];
    if (toolEvidence.length > 0) {
      console.log(`[tools] Executed ${toolEvidence.length} live tool call(s): ${toolEvidence.map((t) => t.tool).join(', ')}`);
    }

    // 5c. Spend guard check on any spend request / probe
    const spendGuardEvents = [];
    if (strategist.requested_spend_probe && Number(strategist.requested_spend_probe.amount_usd) > 0) {
      const probe = strategist.requested_spend_probe;
      const perm = evaluateSpendPermission(nextLedger, Number(probe.amount_usd), null);
      if (!perm.allowed) {
        const refused = recordRefusedSpend(nextLedger, {
          amountUsd: Number(probe.amount_usd),
          description: probe.description,
          reason: perm.reason,
          experimentId,
          timestamp: startedAt,
        });
        nextLedger = refused.ledger;
        spendGuardEvents.push({
          type: 'spend_refused',
          amount_usd: Number(probe.amount_usd),
          description: probe.description,
          reason: perm.reason,
        });
        console.log(`[ledger-guard] Refused $${probe.amount_usd.toFixed(2)} — ${perm.reason}`);
      }
    }

    // 5d. Workspace self-read & pre-cycle snapshot (surgical edits + Ratchet rollback)
    const preSnapshot = await snapshotWorkspace(repoRoot, experimentId);
    const existingFilesContext = formatWorkspaceContext(preSnapshot);

    // 5e. SELF-HEALING BUILDER LOOP (Write -> Validate -> JS Sandbox Check -> Auto-Heal up to 2x!)
    const maxSelfHeal = isDryRun ? 0 : 2;
    let builder = null;
    let validation = { passed: false, checks: [] };
    let sandboxCheck = { passed: false, results: [] };
    let writtenFiles = [];
    let writtenRelPaths = [];
    let contentByRel = new Map();
    let selfHealAttempts = 0;
    let healErrors = null;

    for (let attempt = 0; attempt <= maxSelfHeal; attempt += 1) {
      builder = isDryRun
        ? runMockBuilder(state, strategist, cycleNumber)
        : await callLLMJson({
            ...buildBuilderPrompt(
              { ...state, ledger: nextLedger },
              strategist,
              cycleNumber,
              survivalBrief,
              existingFilesContext,
              toolEvidence,
              healErrors
            ),
            env,
          });

      const files = Array.isArray(builder.files) ? builder.files : [];
      validation = validateArtifacts(files);

      // Restore clean pre-snapshot before writing retry attempt
      if (attempt > 0 && preSnapshot.size > 0) {
        await restoreWorkspaceSnapshot(repoRoot, experimentId, preSnapshot, writtenRelPaths);
      }

      writtenFiles = [];
      writtenRelPaths = [];
      contentByRel = new Map();

      for (const file of files) {
        const normalizedRelPath = String(file.path ?? '')
          .replace(/\\/g, '/')
          .replace(/^\.\//, '')
          .replace(new RegExp(`^workspaces/${experimentId}/`), '');
        const targetPath = resolveSafeWorkspacePath(repoRoot, experimentId, normalizedRelPath);
        const textContent = String(file.content ?? '');
        const secretCheck = scanForSecrets(textContent);
        if (!secretCheck.clean) {
          console.warn(`[guardrails] Blocked writing ${normalizedRelPath} due to detected secret: ${secretCheck.findings.join(', ')}`);
          continue;
        }
        await fs.mkdir(path.dirname(targetPath), { recursive: true });
        await fs.writeFile(targetPath, textContent, 'utf8');
        writtenRelPaths.push(normalizedRelPath);
        contentByRel.set(normalizedRelPath, textContent);
        writtenFiles.push({
          path: `workspaces/${experimentId}/${normalizedRelPath}`,
          summary: file.summary || '',
          size_bytes: Buffer.byteLength(textContent, 'utf8'),
        });
      }

      sandboxCheck = await verifyWrittenCodeSandbox(repoRoot, experimentId, writtenRelPaths);
      if (validation.passed && sandboxCheck.passed) {
        if (attempt > 0) console.log(`[self-heal] Builder repaired its own code on retry #${attempt}!`);
        break;
      }

      healErrors = formatVerificationErrors(validation, sandboxCheck);
      if (attempt < maxSelfHeal) {
        selfHealAttempts += 1;
        console.warn(`[self-heal] Verification failed on attempt ${attempt + 1}; feeding errors back to Builder:\n${healErrors}`);
      }
    }

    // Prepare experiment record
    let nextExperiments = structuredClone(state.experiments);
    let exp = nextExperiments.experiments.find((e) => e.id === experimentId);
    const priorBestScore = Number(exp?.best_score ?? state.metrics?.by_experiment?.[experimentId]?.last_score ?? 0);

    if (!exp) {
      exp = {
        id: experimentId,
        title: strategist.title || experimentId,
        niche: strategist.niche || 'General Zero-Cost Digital',
        hypothesis: strategist.hypothesis || '',
        target_buyer: strategist.target_buyer || '',
        revenue_model: strategist.revenue_model || '',
        asset_path: `workspaces/${experimentId}/`,
        status: 'active',
        cycle_count: 0,
        best_score: 0,
        created_at: startedAt,
        updated_at: startedAt,
        pivot_reason: null,
        metrics: { clicks: 0, signups: 0, revenue_usd: 0 },
      };
      nextExperiments.experiments.push(exp);
    }
    exp.cycle_count += 1;
    exp.updated_at = startedAt;
    nextExperiments.active_experiment_id = experimentId;
    nextExperiments.updated_at = startedAt;

    // Queue proposed irreversible actions into approval_queue.json
    const nextQueue = structuredClone(state.approvalQueue);
    const addedApprovals = [];
    for (const rawItem of Array.isArray(builder.proposed_approvals) ? builder.proposed_approvals : []) {
      const check = validateApprovalProposal(rawItem);
      if (!check.accepted) {
        console.warn(`[guardrails] Rejected forbidden approval proposal "${rawItem.title}": ${check.reason}`);
        continue;
      }
      const duplicate = nextQueue.items.some(
        (existing) =>
          existing.experiment_id === experimentId &&
          existing.title === rawItem.title &&
          existing.status === 'pending'
      );
      if (duplicate) continue;

      const estCost = Number(rawItem.estimated_cost_usd || 0);
      if (estCost > 0) {
        const reservation = reservePendingSpend(nextLedger, {
          amountUsd: estCost,
          description: rawItem.title,
          experimentId,
          approvalId: `apr-${Date.now()}-${nextQueue.items.length + 1}`,
          timestamp: startedAt,
        });
        if (!reservation.allowed) {
          nextLedger = reservation.ledger;
          spendGuardEvents.push({
            type: 'spend_refused',
            amount_usd: estCost,
            description: rawItem.title,
            reason: reservation.transaction.note,
          });
          continue;
        }
        nextLedger = reservation.ledger;
      }

      const item = {
        id: `apr-${cycleNumber}-${nextQueue.items.length + 1}`,
        created_at: startedAt,
        experiment_id: experimentId,
        action_type: rawItem.action_type,
        autonomy_tier: check.tier,
        title: rawItem.title,
        description: rawItem.description,
        payload_summary: rawItem.payload_summary || '',
        estimated_cost_usd: estCost,
        risk_level: rawItem.risk_level || 'low',
        status: 'pending',
        approved_by: null,
        decided_at: null,
      };
      nextQueue.items.push(item);
      addedApprovals.push(item);
    }
    nextQueue.updated_at = startedAt;

    // 5f. Critic / Auditor
    const critic = isDryRun
      ? runMockCritic({ strategist, builder, validation, cycleNumber, experiment: exp })
      : await callLLMJson({
          ...buildCriticPrompt(
            { ...state, ledger: nextLedger },
            strategist,
            builder,
            validation,
            sandboxCheck,
            exp,
            cycleNumber,
            survivalBrief,
            selfHealAttempts
          ),
          env,
        });

    const score = Number(critic.score ?? 0);

    // 6. Karpathy Ratchet Gate — revert broken or sharply regressed edits
    const ratchet = evaluateRatchet({
      hadPreviousFiles: preSnapshot.size > 0,
      previousBestScore: priorBestScore,
      newScore: score,
      validationPassed: validation.passed,
      sandboxPassed: sandboxCheck.passed,
    });

    if (!ratchet.keep && preSnapshot.size > 0) {
      await restoreWorkspaceSnapshot(repoRoot, experimentId, preSnapshot, writtenRelPaths);
      console.warn(`[ratchet] ${ratchet.reason}`);
    } else if (ratchet.keep && score > Number(exp.best_score || 0)) {
      exp.best_score = score;
    }

    // Optional inline plugin request raised by Critic
    if (critic?.plugin_request?.id && critic?.plugin_request?.reason) {
      await recordPluginRequest({
        repoRoot,
        pluginsState: state.plugins,
        pluginId: critic.plugin_request.id,
        pluginName: critic.plugin_request.name || critic.plugin_request.id,
        reason: critic.plugin_request.reason,
        category: critic.plugin_request.category || 'Integration',
        requestedBy: 'Auditor',
        senderColor: '#C8A04A',
      });
    }

    // 7. Voyager Skill Library — archive reusable asset when score >= 80 and ratchet kept
    let archivedSkill = null;
    if (ratchet.keep && score >= 80 && builder.reusable_skill?.name && builder.reusable_skill?.source_path) {
      const cleanSrc = String(builder.reusable_skill.source_path)
        .replace(/\\/g, '/')
        .replace(/^\.\//, '')
        .replace(new RegExp(`^workspaces/${experimentId}/`), '');
      const skillContent = contentByRel.get(cleanSrc);
      if (skillContent) {
        const res = await archiveReusableSkill({
          repoRoot,
          skillsIndex: state.skillsIndex,
          experimentId,
          skillName: builder.reusable_skill.name,
          description: builder.reusable_skill.description || builder.summary,
          tags: Array.isArray(builder.reusable_skill.tags) ? builder.reusable_skill.tags : [],
          sourceRelPath: cleanSrc,
          content: skillContent,
        });
        if (res.archived) archivedSkill = res.skill;
      }
    }

    // 8. Deterministic Pivot Evaluation + HypoEvolve Arena Update
    const pivotDecision = evaluatePivotDecision({
      experiment: exp,
      critic,
      config: state.config,
      unlockedBudgetUsd: nextLedger.unlocked_budget_usd,
    });

    let pivotInfo = null;
    if (pivotDecision.verdict === VERDICTS.KILL_AND_PIVOT) {
      nextExperiments = applyPivotArchive(nextExperiments, experimentId, pivotDecision.reason, startedAt);
      pivotInfo = { id: experimentId, niche: exp.niche, reason: pivotDecision.reason };
    }

    const nextHypotheses = evolveHypotheses(state.hypotheses, {
      newCandidate: strategist.new_hypothesis_candidate || null,
      activeExperimentId: experimentId,
      activeScore: score,
      verdict: pivotDecision.verdict,
      timestamp: startedAt,
    });

    // 9. Individual Bot Darwinian Fitness & Mutation
    const recentChat = await loadChatMessages(repoRoot);
    const botFitness = updateBotFitness(state.bots, {
      transcript: recentChat.slice(-6),
      cycleScore: score,
      ratchetKept: ratchet.keep,
      timestamp: startedAt,
    });

    // 10. Digital Metabolism (Team survival burn / revenue nourishment / extinction & rebirth!)
    const metabolism = applyCycleMetabolism({
      vitality: state.vitality,
      graveyard: state.graveyard,
      verifiedRevenueUsd: nextLedger.verified_revenue_usd,
      criticScore: score,
      verdict: pivotDecision.verdict,
      ratchetKept: ratchet.keep,
      validationPassed: validation.passed && sandboxCheck.passed,
      experiment: exp,
      soulText: state.soul,
      timestamp: startedAt,
    });

    const postVitalityBrief = buildSurvivalBriefing(metabolism.vitality);

    // 11. Meta-Evolver (self-rewrites playbooks.json & SOUL.md)
    const evolution = await runMetaEvolution({
      repoRoot,
      state,
      cycleReport: {
        cycle_number: cycleNumber,
        experiment_id: experimentId,
        score,
        verdict: pivotDecision.verdict,
        ratchet,
        self_heal_attempts: selfHealAttempts,
        sandbox_passed: sandboxCheck.passed,
        summary: builder.summary,
        critiques: critic.critiques || [],
      },
      vitalityBrief: postVitalityBrief,
      died: metabolism.died,
      autopsy: metabolism.autopsy,
      env,
      dryRun: isDryRun,
    });

    // 12. Update metrics, memory, next_instruction, dialogue log & chat status
    const nextMetrics = structuredClone(state.metrics);
    nextMetrics.total_cycles = cycleNumber;
    nextMetrics.last_cycle_date = today;
    nextMetrics.cycles_today = cyclesToday + 1;
    if (pivotInfo) nextMetrics.total_pivots = Number(nextMetrics.total_pivots || 0) + 1;
    nextMetrics.verified_revenue_usd = nextLedger.verified_revenue_usd;
    nextMetrics.updated_at = startedAt;
    nextMetrics.by_experiment[experimentId] = {
      cycle_count: exp.cycle_count,
      last_score: score,
      best_score: exp.best_score || score,
      last_verdict: pivotDecision.verdict,
      clicks: exp.metrics.clicks,
      signups: exp.metrics.signups,
      revenue_usd: exp.metrics.revenue_usd,
    };

    const nextInstructionText = String(critic.next_instruction || '').trim()
      ? `${String(critic.next_instruction).trim()}\n`
      : `Continue evaluating ${experimentId} with strict $0.00 cost compliance.\n`;

    const nextMemoryText = appendMemoryBullet(
      state.memory,
      `${critic.memory_note || `Cycle ${cycleNumber} (${experimentId}): ${pivotDecision.verdict}`} | ${ratchet.reason} | Vitality ${postVitalityBrief.vitality_hp} HP (${postVitalityBrief.tier}).`,
      pivotInfo
    );

    const dialogueEntry = {
      cycle: cycleNumber,
      timestamp: startedAt,
      mode: isDryRun ? 'DRY_RUN' : 'LIVE',
      provider: isDryRun ? 'mock-deterministic' : String(env.LLM_PROVIDER || 'gemini'),
      experiment_id: experimentId,
      generation: postVitalityBrief.generation,
      brain_version: evolution.brain_version,
      vitality_snapshot: postVitalityBrief,
      self_heal_attempts: selfHealAttempts,
      tools_used: toolEvidence.map((t) => t.tool),
      ratchet,
      sandbox_check: sandboxCheck,
      archived_skill: archivedSkill?.id || null,
      bot_mutations: botFitness.mutations,
      ledger_snapshot: {
        verified_revenue_usd: nextLedger.verified_revenue_usd,
        spent_usd: nextLedger.spent_usd,
        pending_spend_usd: nextLedger.pending_spend_usd,
        unlocked_budget_usd: nextLedger.unlocked_budget_usd,
      },
      strategist,
      builder: {
        summary: builder.summary,
        files_written: writtenFiles,
        validation,
        approvals_queued: addedApprovals.map((a) => ({
          id: a.id,
          title: a.title,
          estimated_cost_usd: a.estimated_cost_usd,
        })),
        spend_guard_events: spendGuardEvents,
      },
      critic: {
        score,
        policy_risk: Boolean(critic.policy_risk),
        zero_cost_compliant: critic.zero_cost_compliant !== false,
        strengths: critic.strengths || [],
        critiques: critic.critiques || [],
        critical_issues: critic.critical_issues || [],
        verdict: pivotDecision.verdict,
        verdict_reason: pivotDecision.reason,
        triggered_rules: pivotDecision.triggered_rules,
      },
      next_self_prompt: nextInstructionText.trim(),
    };

    const statusPieces = [
      `Cycle #${cycleNumber}`,
      `Gen ${postVitalityBrief.generation}`,
      `${postVitalityBrief.vitality_hp} HP (${postVitalityBrief.tier})`,
      `Brain v${evolution.brain_version}`,
      `${pivotDecision.verdict} ${score}/100`,
    ];
    if (selfHealAttempts > 0 && ratchet.keep) statusPieces.push(`Self-Healed ×${selfHealAttempts}`);
    if (!ratchet.keep) statusPieces.push('Ratchet Reverted');
    if (archivedSkill) statusPieces.push(`+Skill: ${archivedSkill.name}`);

    const normRel = (p) => String(p || '').replace(/^workspaces\/[^/]+\//, '');
    const htmlFile = writtenFiles.find((f) => /\.html?$/i.test(f.path));
    const previewUrl = htmlFile ? `./apps/${experimentId}/${normRel(htmlFile.path)}` : null;
    const nextMoveLine = String(nextInstructionText || '')
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith('#') && !l.startsWith('>')) || '';

    const liveTracePayload = {
      status: 'completed',
      cycle_number: cycleNumber,
      experiment_id: experimentId,
      experiment_title: strategist.title || exp.title || experimentId,
      phase: 'completed',
      actor: 'ZeroLoop Team',
      detail: `${pivotDecision.verdict} (${score}/100) · ${writtenFiles.length} file(s) · Brain v${evolution.brain_version}`,
      started_at: startedAt,
      updated_at: new Date().toISOString(),
      steps: [
        liveStoreSnapshot?.connected
          ? {
              phase: 'store_sync',
              label: `Gumroad synced (${liveStoreSnapshot.total_products} product, ${liveStoreSnapshot.total_sales_count} sales)`,
              ok: Boolean(liveStoreSnapshot.ok),
            }
          : null,
        {
          phase: 'strategist',
          label: `Strategy: ${strategist.title || experimentId} (${toolEvidence.length} live tool call${toolEvidence.length === 1 ? '' : 's'})`,
          ok: true,
        },
        {
          phase: 'builder',
          label: `Built ${writtenFiles.length} file(s)${selfHealAttempts > 0 ? ` · Self-Healed ×${selfHealAttempts}` : ''}`,
          ok: Boolean(validation.passed && sandboxCheck.passed),
        },
        {
          phase: 'critic',
          label: `Audit ${score}/100 · ${pivotDecision.verdict}${ratchet.keep ? '' : ' (Ratchet Reverted)'}`,
          ok: ratchet.keep,
        },
        {
          phase: 'evolver',
          label: `Brain v${evolution.brain_version}${archivedSkill ? ` · +Skill ${archivedSkill.name}` : ''}`,
          ok: true,
        },
      ].filter(Boolean),
    };

    const chatStatus = {
      id: `msg-cycle-${cycleNumber}-${Date.now()}`,
      timestamp: startedAt,
      role: 'assistant',
      mode: 'status',
      cycle: cycleNumber,
      experiment_id: experimentId,
      vitality_hp: postVitalityBrief.vitality_hp,
      tier: postVitalityBrief.tier,
      brain_version: evolution.brain_version,
      text: `${statusPieces.join(' · ')} — ${builder.summary}`,
      work_card: {
        cycle: cycleNumber,
        experiment_id: experimentId,
        title: strategist.title || exp.title || experimentId,
        track: strategist.track || exp.track || 'gumroad_product',
        trend_source: strategist.trend_source || exp.trend_source || '',
        niche: strategist.niche || exp.niche || '',
        score,
        verdict: pivotDecision.verdict,
        hp: postVitalityBrief.vitality_hp,
        tier: postVitalityBrief.tier,
        brain_version: evolution.brain_version,
        self_heals: selfHealAttempts,
        ratchet_kept: ratchet.keep,
        archived_skill: archivedSkill ? archivedSkill.name : null,
        preview_url: previewUrl,
        files: writtenFiles.slice(0, 6).map((f) => {
          const rel = normRel(f.path);
          return {
            path: rel,
            repo_path: `workspaces/${experimentId}/${rel}`,
            summary: String(f.summary || '').slice(0, 120),
          };
        }),
        tools_used: toolEvidence.map((t) => ({
          tool: t.tool,
          query: String(t.query || t.url || '').slice(0, 80),
        })),
        store: liveStoreSnapshot?.connected
          ? {
              store_url: liveStoreSnapshot.store_url,
              total_products: liveStoreSnapshot.total_products,
              total_sales_count: liveStoreSnapshot.total_sales_count,
              top_product: liveStoreSnapshot.products?.[0]?.name || null,
            }
          : null,
        next_move: nextMoveLine.slice(0, 180),
        soul_thought: String(evolution.soul_reflection || '').slice(0, 220),
      },
    };

    const writes = [
      writeJsonAtomic(path.join(stateDir, STATE_FILES.ledger), nextLedger),
      writeJsonAtomic(path.join(stateDir, STATE_FILES.experiments), nextExperiments),
      writeJsonAtomic(path.join(stateDir, STATE_FILES.metrics), nextMetrics),
      writeJsonAtomic(path.join(stateDir, STATE_FILES.approvalQueue), nextQueue),
      writeJsonAtomic(path.join(stateDir, STATE_FILES.vitality), metabolism.vitality),
      writeJsonAtomic(path.join(stateDir, STATE_FILES.graveyard), metabolism.graveyard),
      writeJsonAtomic(path.join(stateDir, STATE_FILES.hypotheses), nextHypotheses),
      writeJsonAtomic(path.join(stateDir, STATE_FILES.bots), botFitness.botsState),
      writeJsonAtomic(path.join(stateDir, STATE_FILES.liveTrace), liveTracePayload),
      writeTextAtomic(path.join(stateDir, STATE_FILES.memory), nextMemoryText),
      writeTextAtomic(path.join(stateDir, STATE_FILES.nextInstruction), nextInstructionText),
      appendDialogueEntry(repoRoot, dialogueEntry),
      appendChatMessage(repoRoot, chatStatus),
    ];

    if (addedApprovals.length > 0) {
      const topAction = addedApprovals[0];
      writes.push(
        appendChatMessage(repoRoot, {
          id: `msg-action-${Date.now()}-${topAction.id}`,
          timestamp: startedAt,
          role: 'assistant',
          mode: 'action_approval',
          approval_id: topAction.id,
          action_type: topAction.action_type,
          title: topAction.title,
          text: topAction.description || topAction.payload_summary || topAction.title,
          payload: topAction.payload || null,
        })
      );
    }

    if (state.config.manual_directive && String(state.config.manual_directive).trim()) {
      const nextConfig = structuredClone(state.config);
      nextConfig.manual_directive = '';
      nextConfig.updated_at = startedAt;
      writes.push(writeJsonAtomic(path.join(stateDir, STATE_FILES.config), nextConfig));
    }

    for (const mut of botFitness.mutations) {
      writes.push(
        appendChatMessage(repoRoot, {
          id: `msg-mut-${Date.now()}-${mut.bot_id}`,
          timestamp: startedAt,
          role: 'assistant',
          mode: 'status',
          text: `BOT EVOLUTION: ${mut.bot_name} hit 0 HP and mutated (${mut.old_role} → ${mut.new_role}, Mutation #${mut.mutation_count}).`,
        })
      );
    }

    if (metabolism.died && metabolism.autopsy) {
      writes.push(
        appendChatMessage(repoRoot, {
          id: `msg-rebirth-${Date.now()}`,
          timestamp: startedAt,
          role: 'assistant',
          mode: 'status',
          text: `EXTINCTION & REBIRTH: Generation ${metabolism.autopsy.generation} starved at 0 HP (${metabolism.autopsy.cause_of_death}). Generation ${metabolism.vitality.generation} has spawned with mutated Brain v${evolution.brain_version} and full graveyard memory.`,
        })
      );
      if (!isDryRun) {
        await broadcastOwnerAlert(
          `💀 EXTINCTION: ZeroLoop Gen ${metabolism.autopsy.generation} died at 0 HP. Gen ${metabolism.vitality.generation} born (Brain v${evolution.brain_version}).`,
          env
        );
      }
    } else if (
      !isDryRun &&
      (postVitalityBrief.tier === SURVIVAL_TIERS.CRITICAL || postVitalityBrief.tier === SURVIVAL_TIERS.FLATLINING)
    ) {
      await broadcastOwnerAlert(
        `⚠️ SURVIVAL ALERT: ZeroLoop Gen ${postVitalityBrief.generation} dropped to ${postVitalityBrief.vitality_hp} HP (${postVitalityBrief.tier})!`,
        env
      );
    }

    await Promise.all(writes);
    await rebuildArtifactsIndex(repoRoot);

    console.log(
      `[zeroloop] Cycle #${cycleNumber} complete | ${experimentId} | ${pivotDecision.verdict} (${score}/100) | ${postVitalityBrief.vitality_hp} HP (${postVitalityBrief.tier}) | Brain v${evolution.brain_version}`
    );

    return {
      status: 'completed',
      cycle_number: cycleNumber,
      experiment_id: experimentId,
      verdict: pivotDecision.verdict,
      score,
      self_heal_attempts: selfHealAttempts,
      ratchet_kept: ratchet.keep,
      files_written: writtenFiles.length,
      approvals_queued: addedApprovals.length,
      unlocked_budget_usd: nextLedger.unlocked_budget_usd,
      vitality_hp: postVitalityBrief.vitality_hp,
      tier: postVitalityBrief.tier,
      generation: postVitalityBrief.generation,
      brain_version: evolution.brain_version,
      died: metabolism.died,
    };
  } catch (err) {
    if (err instanceof QuotaExhaustedError) {
      console.warn(`[zeroloop] Graceful exit due to API quota / HTTP ${err.status}: ${err.message}`);
      return { status: 'quota_limited', message: err.message };
    }
    throw err;
  }
}
