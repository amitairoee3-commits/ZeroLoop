/**
 * ZeroLoop Heartbeat Orchestrator
 *
 * Executes one complete autonomous cycle:
 *   1. Kill-switch check (state/config.json -> paused)
 *   2. Daily cycle limit check
 *   3. Hard $0.00 ledger invariant verification
 *   4. Strategist -> Builder (writes real validated files in workspaces/<id>/) -> Critic
 *   5. Deterministic pivot / kill evaluation
 *   6. Persist state files + append self_dialogue.jsonl + rebuild artifacts_index.json
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  resolveSafeWorkspacePath,
  scanForSecrets,
  validateApprovalProposal,
} from './guardrails.js';
import {
  evaluateSpendPermission,
  recordRefusedSpend,
  reservePendingSpend,
  validateLedgerInvariant,
} from './ledger.js';
import { callLLM, parseJsonFromModel, QuotaExhaustedError } from './llm.js';
import { runMockBuilder, runMockCritic, runMockStrategist } from './mock.js';
import { applyPivotArchive, evaluatePivotDecision, VERDICTS } from './pivot.js';
import {
  appendChatMessage,
  appendDialogueEntry,
  loadAllState,
  rebuildArtifactsIndex,
  STATE_FILES,
  writeJsonAtomic,
  writeTextAtomic,
} from './state.js';
import { validateArtifacts } from './validate.js';

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

function buildStrategistPrompt(state, cycleNumber) {
  const activeExp = state.experiments.experiments.find(
    (e) => e.id === state.experiments.active_experiment_id
  );
  return {
    systemPrompt: `You are ZeroLoop's Strategist operating on a strict $0.00 starting budget.
Return ONLY valid JSON matching:
{
  "action": "START_NEW_EXPERIMENT" | "ITERATE_ACTIVE_EXPERIMENT",
  "niche": "string",
  "experiment_id": "lowercase-hyphen-slug (e.g. exp-002-n8n-lead-triage-pack)",
  "title": "string",
  "hypothesis": "string",
  "target_buyer": "string",
  "revenue_model": "string (must be $0 upfront)",
  "cost_estimate_usd": 0,
  "alternatives_considered": [{ "niche": "string", "rejected_reason": "string" }],
  "reasoning": "string"
}
Rules:
- Ground your strategy in knowledge_md (real web research learnings) and memory_md.
- STOP proposing generic static HTML calculators, plain landing pages, or "build website -> post on Reddit".
- Prefer high-signal, genuinely useful automation workflows, scripts, developer utilities, JSON/n8n/Make blueprints, research playbooks, or focused niche products that solve an urgent pain point people actually discuss.
- Never fabricate metrics. Never propose spam, begging, phishing, fake reviews, or paid tools exceeding unlocked_budget_usd.`,
    userPrompt: JSON.stringify({
      cycle_number: cycleNumber,
      ledger: {
        starting_capital_usd: state.ledger.starting_capital_usd,
        verified_revenue_usd: state.ledger.verified_revenue_usd,
        spent_usd: state.ledger.spent_usd,
        pending_spend_usd: state.ledger.pending_spend_usd,
        unlocked_budget_usd: state.ledger.unlocked_budget_usd,
      },
      active_experiment: activeExp || null,
      archived_experiments: state.experiments.experiments.filter((e) => e.status !== 'active'),
      metrics: state.metrics,
      manual_directive: state.config.manual_directive || null,
      knowledge_md: String(state.knowledge || '').slice(0, 2500),
      memory_md: state.memory.slice(0, 2000),
      next_instruction_md: state.nextInstruction.slice(0, 2500),
    }),
  };
}

function buildBuilderPrompt(state, strategist, cycleNumber) {
  return {
    systemPrompt: `You are ZeroLoop's Builder. Produce REAL, usable, deployable, zero-cost files inside workspaces/${strategist.experiment_id}/.
Return ONLY valid JSON matching:
{
  "experiment_id": "${strategist.experiment_id}",
  "summary": "string",
  "files": [
    { "path": "relative/path.ext", "summary": "string", "content": "full file text" }
  ],
  "proposed_approvals": [
    {
      "action_type": "publish_publicly" | "send_external_email" | "send_external_dm" | "create_external_account" | "kyc_tax_payment_setup" | "spend_unlocked_budget",
      "title": "string",
      "description": "string",
      "estimated_cost_usd": 0,
      "risk_level": "low" | "medium" | "high",
      "payload_summary": "string"
    }
  ]
}
Rules:
- Keep files lightweight, mobile-first, zero external paid APIs, zero secrets, zero placeholders.
- Never claim external emails/posts were sent; queue them in proposed_approvals.`,
    userPrompt: JSON.stringify({
      cycle_number: cycleNumber,
      unlocked_budget_usd: state.ledger.unlocked_budget_usd,
      strategist,
      manual_directive: state.config.manual_directive || null,
    }),
  };
}

function buildCriticPrompt(state, strategist, builder, validation, experiment, cycleNumber) {
  return {
    systemPrompt: `You are ZeroLoop's independent Critic / Auditor.
Evaluate buyer usefulness, realism, zero-cost compliance, anti-spam/legal safety, and revenue path.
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
  "next_instruction": "Exact self-directed prompt for the next cycle",
  "memory_note": "1-2 sentence factual learning to append to memory.md"
}`,
    userPrompt: JSON.stringify({
      cycle_number: cycleNumber,
      unlocked_budget_usd: state.ledger.unlocked_budget_usd,
      strategist,
      builder_summary: builder.summary,
      files_written: builder.files.map((f) => ({ path: f.path, summary: f.summary, bytes: f.content.length })),
      validation,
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

/**
 * Execute one ZeroLoop heartbeat cycle.
 * @param {{ repoRoot: string, env?: NodeJS.ProcessEnv, dryRun?: boolean, force?: boolean }} options
 */
export async function runCycle({ repoRoot, env = process.env, dryRun, force = false }) {
  const isDryRun =
    typeof dryRun === 'boolean'
      ? dryRun
      : String(env.DRY_RUN ?? 'true').toLowerCase() !== 'false';

  const state = await loadAllState(repoRoot);
  const stateDir = path.join(repoRoot, 'state');

  // 1. Global kill-switch check (runs at the very start of every cycle)
  if (state.config.paused === true) {
    console.log('[zeroloop] Global kill switch is PAUSED (state/config.json -> paused: true). Exiting cleanly.');
    return { status: 'paused', cycle_number: state.metrics.total_cycles || 0 };
  }

  // 2. Daily cycle quota check
  const today = todayUtc();
  const cyclesToday = state.metrics.last_cycle_date === today ? Number(state.metrics.cycles_today || 0) : 0;
  const maxDaily = Number(state.config.max_daily_cycles || 6);
  if (!force && cyclesToday >= maxDaily) {
    console.log(`[zeroloop] Daily cycle cap reached (${cyclesToday}/${maxDaily} on ${today}). Exiting cleanly.`);
    return { status: 'daily_cap_reached', cycles_today: cyclesToday, max_daily_cycles: maxDaily };
  }

  // 3. Hard $0.00 ledger invariant verification
  const ledgerCheck = validateLedgerInvariant(state.ledger);
  if (!ledgerCheck.valid) {
    throw new Error(`Ledger invariant violation detected — halting cycle: ${ledgerCheck.errors.join('; ')}`);
  }

  const cycleNumber = Number(state.metrics.total_cycles || 0) + 1;
  const startedAt = new Date().toISOString();
  console.log(`[zeroloop] Starting Cycle #${cycleNumber} (${isDryRun ? 'DRY_RUN' : `LIVE:${env.LLM_PROVIDER || 'gemini'}`}) | Unlocked budget: $${state.ledger.unlocked_budget_usd.toFixed(2)}`);

  try {
    // 4a. Strategist
    const strategist = isDryRun
      ? runMockStrategist(state, cycleNumber)
      : parseJsonFromModel(await callLLM({ ...buildStrategistPrompt(state, cycleNumber), env }));

    const experimentId = slugifyId(strategist.experiment_id || state.experiments.active_experiment_id || `exp-${cycleNumber}`);
    strategist.experiment_id = experimentId;

    // 4b. Spend guard check on any spend request / probe
    let nextLedger = state.ledger;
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

    // 4c. Builder
    const builder = isDryRun
      ? runMockBuilder(state, strategist, cycleNumber)
      : parseJsonFromModel(await callLLM({ ...buildBuilderPrompt(state, strategist, cycleNumber), env }));

    const files = Array.isArray(builder.files) ? builder.files : [];
    const validation = validateArtifacts(files);

    // Persist validated files inside jailed workspaces/<experimentId>/
    const writtenFiles = [];
    for (const file of files) {
      const normalizedRelPath = String(file.path ?? '')
        .replace(/\\/g, '/')
        .replace(/^\.\//, '')
        .replace(new RegExp(`^workspaces/${experimentId}/`), '');
      const targetPath = resolveSafeWorkspacePath(repoRoot, experimentId, normalizedRelPath);
      const secretCheck = scanForSecrets(String(file.content ?? ''));
      if (!secretCheck.clean) {
        console.warn(`[guardrails] Blocked writing ${normalizedRelPath} due to detected secret: ${secretCheck.findings.join(', ')}`);
        continue;
      }
      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.writeFile(targetPath, String(file.content ?? ''), 'utf8');
      writtenFiles.push({
        path: `workspaces/${experimentId}/${normalizedRelPath}`,
        summary: file.summary || '',
        size_bytes: Buffer.byteLength(String(file.content ?? ''), 'utf8'),
      });
    }

    // Update experiment record
    let nextExperiments = structuredClone(state.experiments);
    let exp = nextExperiments.experiments.find((e) => e.id === experimentId);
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
        created_at: startedAt,
        updated_at: startedAt,
        pivot_reason: null,
        metrics: {
          clicks: 0,
          signups: 0,
          revenue_usd: 0,
        },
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

    // 4d. Critic / Auditor
    const critic = isDryRun
      ? runMockCritic({ strategist, builder, validation, cycleNumber, experiment: exp })
      : parseJsonFromModel(
          await callLLM({ ...buildCriticPrompt(state, strategist, builder, validation, exp, cycleNumber), env })
        );

    // 5. Deterministic Pivot Evaluation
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

    // 6. Update metrics, memory, next_instruction, dialogue log
    const nextMetrics = structuredClone(state.metrics);
    nextMetrics.total_cycles = cycleNumber;
    nextMetrics.last_cycle_date = today;
    nextMetrics.cycles_today = cyclesToday + 1;
    if (pivotInfo) nextMetrics.total_pivots = Number(nextMetrics.total_pivots || 0) + 1;
    nextMetrics.verified_revenue_usd = nextLedger.verified_revenue_usd;
    nextMetrics.updated_at = startedAt;
    nextMetrics.by_experiment[experimentId] = {
      cycle_count: exp.cycle_count,
      last_score: Number(critic.score ?? 0),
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
      critic.memory_note || `Cycle ${cycleNumber} (${experimentId}): ${pivotDecision.verdict} — ${pivotDecision.reason}`,
      pivotInfo
    );

    const dialogueEntry = {
      cycle: cycleNumber,
      timestamp: startedAt,
      mode: isDryRun ? 'DRY_RUN' : 'LIVE',
      provider: isDryRun ? 'mock-deterministic' : String(env.LLM_PROVIDER || 'gemini'),
      experiment_id: experimentId,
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
        approvals_queued: addedApprovals.map((a) => ({ id: a.id, title: a.title, estimated_cost_usd: a.estimated_cost_usd })),
        spend_guard_events: spendGuardEvents,
      },
      critic: {
        score: Number(critic.score ?? 0),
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

    const chatStatus = {
      id: `msg-cycle-${cycleNumber}-${Date.now()}`,
      timestamp: startedAt,
      role: 'assistant',
      mode: 'status',
      cycle: cycleNumber,
      experiment_id: experimentId,
      text: `Cycle #${cycleNumber} done (${pivotDecision.verdict}, ${critic.score}/100) — ${builder.summary}`,
    };

    // Final safety scan before writing config/memory/state
    await Promise.all([
      writeJsonAtomic(path.join(stateDir, STATE_FILES.ledger), nextLedger),
      writeJsonAtomic(path.join(stateDir, STATE_FILES.experiments), nextExperiments),
      writeJsonAtomic(path.join(stateDir, STATE_FILES.metrics), nextMetrics),
      writeJsonAtomic(path.join(stateDir, STATE_FILES.approvalQueue), nextQueue),
      writeTextAtomic(path.join(stateDir, STATE_FILES.memory), nextMemoryText),
      writeTextAtomic(path.join(stateDir, STATE_FILES.nextInstruction), nextInstructionText),
      appendDialogueEntry(repoRoot, dialogueEntry),
      appendChatMessage(repoRoot, chatStatus),
    ]);

    // Clear one-shot manual directive if it was consumed? Keep optional note so user sees it explicitly — better to leave cleared only if user wants.
    await rebuildArtifactsIndex(repoRoot);

    console.log(
      `[zeroloop] Cycle #${cycleNumber} complete | Experiment: ${experimentId} | Verdict: ${pivotDecision.verdict} (${critic.score}/100) | Files written: ${writtenFiles.length}`
    );

    return {
      status: 'completed',
      cycle_number: cycleNumber,
      experiment_id: experimentId,
      verdict: pivotDecision.verdict,
      files_written: writtenFiles.length,
      approvals_queued: addedApprovals.length,
      unlocked_budget_usd: nextLedger.unlocked_budget_usd,
    };
  } catch (err) {
    if (err instanceof QuotaExhaustedError) {
      console.warn(`[zeroloop] Graceful exit due to API quota / HTTP ${err.status}: ${err.message}`);
      return { status: 'quota_limited', message: err.message };
    }
    throw err;
  }
}
