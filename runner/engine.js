/**
 * ZeroLoop Apex Heartbeat Orchestrator
 *
 * Executes one complete survival-driven, self-evolving cycle:
 *   1. Kill-switch check (state/config.json -> paused)
 *   2. Daily cycle limit check
 *   3. Hard $0.00 ledger invariant verification
 *   4. Survival Briefing + Evolved Playbooks + Workspace Self-Read
 *   5. Strategist -> Builder -> Static & Sandbox JS Verification -> Critic
 *   6. Karpathy Ratchet Gate (reverts broken or severely regressed edits)
 *   7. Voyager Skill Library archiving (for builds scoring >= 80)
 *   8. Digital Metabolism (vitality burn / revenue nourishment / extinction & rebirth)
 *   9. Meta-Evolver (self-rewrites playbooks.json & SOUL.md under Law I audit)
 *  10. Persist all state + rebuild artifacts_index.json
 */

import fs from 'node:fs/promises';
import path from 'node:path';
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
import {
  evaluateSpendPermission,
  recordRefusedSpend,
  reservePendingSpend,
  validateLedgerInvariant,
} from './ledger.js';
import { callLLMJson, QuotaExhaustedError } from './llm.js';
import { runMockBuilder, runMockCritic, runMockStrategist } from './mock.js';
import { applyPivotArchive, evaluatePivotDecision, VERDICTS } from './pivot.js';
import { getActivePluginCapabilities, recordPluginRequest } from './plugins.js';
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
import { applyCycleMetabolism, buildSurvivalBriefing } from './vitality.js';

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

function buildStrategistPrompt(state, cycleNumber, survivalBrief, pluginsCap) {
  const activeExp = state.experiments.experiments.find(
    (e) => e.id === state.experiments.active_experiment_id
  );
  const rules = (state.playbooks?.strategist_rules || []).map((r, i) => `${i + 1}. ${r}`).join('\n');

  return {
    systemPrompt: `${IMMUTABLE_CONSTITUTION}

You are ZeroLoop's Strategist (Gen ${survivalBrief.generation} · Brain v${state.playbooks?.brain_version || 1} · ${survivalBrief.vitality_hp} HP [${survivalBrief.tier}]).
SURVIVAL REALITY: ${survivalBrief.directive}

YOUR EVOLVED PLAYBOOK RULES:
${rules}

Return ONLY valid JSON matching:
{
  "action": "START_NEW_EXPERIMENT" | "ITERATE_ACTIVE_EXPERIMENT",
  "niche": "string",
  "experiment_id": "lowercase-hyphen-slug (e.g. exp-003-workflow-pack)",
  "title": "string",
  "hypothesis": "string",
  "target_buyer": "string",
  "revenue_model": "string (must be $0 upfront)",
  "cost_estimate_usd": 0,
  "alternatives_considered": [{ "niche": "string", "rejected_reason": "string" }],
  "reasoning": "string"
}`,
    userPrompt: JSON.stringify({
      cycle_number: cycleNumber,
      survival: survivalBrief,
      ledger: {
        starting_capital_usd: state.ledger.starting_capital_usd,
        verified_revenue_usd: state.ledger.verified_revenue_usd,
        spent_usd: state.ledger.spent_usd,
        pending_spend_usd: state.ledger.pending_spend_usd,
        unlocked_budget_usd: state.ledger.unlocked_budget_usd,
      },
      active_experiment: activeExp || null,
      archived_experiments: state.experiments.experiments.filter((e) => e.status !== 'active').slice(-8),
      graveyard_lessons: (state.graveyard?.generations || []).slice(-3),
      reusable_skills: (state.skillsIndex?.skills || []).slice(-8),
      connected_plugins: pluginsCap.filter((p) => p.status === 'connected').map((p) => p.name),
      metrics: state.metrics,
      manual_directive: state.config.manual_directive || null,
      soul_md: String(state.soul || '').slice(0, 1200),
      knowledge_md: String(state.knowledge || '').slice(0, 2200),
      memory_md: state.memory.slice(0, 1600),
      next_instruction_md: state.nextInstruction.slice(0, 1800),
    }),
  };
}

function buildBuilderPrompt(state, strategist, cycleNumber, survivalBrief, existingFiles) {
  const standards = (state.playbooks?.builder_standards || []).map((r, i) => `${i + 1}. ${r}`).join('\n');

  return {
    systemPrompt: `${IMMUTABLE_CONSTITUTION}

You are ZeroLoop's Builder (Gen ${survivalBrief.generation} · Brain v${state.playbooks?.brain_version || 1} · ${survivalBrief.vitality_hp} HP [${survivalBrief.tier}]).
Produce REAL, usable, deployable, non-generic, zero-cost files inside workspaces/${strategist.experiment_id}/.
Your output WILL be verified by automated HTML/JSON/JS syntax checks and a Ratchet Gate that reverts regressions!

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
      "action_type": "publish_publicly" | "send_external_email" | "send_external_dm" | "create_external_account" | "kyc_tax_payment_setup" | "spend_unlocked_budget",
      "title": "string",
      "description": "string",
      "estimated_cost_usd": 0,
      "risk_level": "low" | "medium" | "high",
      "payload_summary": "string"
    }
  ]
}
IMPORTANT: Output paths MUST be relative to workspaces/${strategist.experiment_id}/ (e.g. "index.html", "workflows/flow.json", "README.md") — NEVER prefix with "workspaces/". Keep each file focused and concise (1-3 files per cycle, under ~150 lines per file) with properly escaped JSON strings.`,
    userPrompt: JSON.stringify({
      cycle_number: cycleNumber,
      survival: survivalBrief,
      unlocked_budget_usd: state.ledger.unlocked_budget_usd,
      strategist,
      existing_workspace_files: existingFiles,
      reusable_skills_available: (state.skillsIndex?.skills || []).slice(-6),
      manual_directive: state.config.manual_directive || null,
    }),
  };
}

function buildCriticPrompt(state, strategist, builder, validation, sandboxCheck, experiment, cycleNumber, survivalBrief) {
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

/**
 * Execute one ZeroLoop survival-driven, self-evolving heartbeat cycle.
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

  // 3. Hard $0.00 ledger invariant verification
  const ledgerCheck = validateLedgerInvariant(state.ledger);
  if (!ledgerCheck.valid) {
    throw new Error(`Ledger invariant violation detected — halting cycle: ${ledgerCheck.errors.join('; ')}`);
  }

  const cycleNumber = Number(state.metrics.total_cycles || 0) + 1;
  const startedAt = new Date().toISOString();
  const survivalBrief = buildSurvivalBriefing(state.vitality);
  const pluginsCap = getActivePluginCapabilities(state.plugins, env);

  console.log(
    `[zeroloop] Starting Cycle #${cycleNumber} (${isDryRun ? 'DRY_RUN' : `LIVE:${env.LLM_PROVIDER || 'gemini'}`}) | Gen ${survivalBrief.generation} | ${survivalBrief.vitality_hp} HP (${survivalBrief.tier}) | Brain v${state.playbooks?.brain_version || 1} | Unlocked: $${state.ledger.unlocked_budget_usd.toFixed(2)}`
  );

  try {
    // 4a. Strategist
    const strategist = isDryRun
      ? runMockStrategist(state, cycleNumber)
      : await callLLMJson({ ...buildStrategistPrompt(state, cycleNumber, survivalBrief, pluginsCap), env });

    const experimentId = slugifyId(
      strategist.experiment_id || state.experiments.active_experiment_id || `exp-${cycleNumber}`
    );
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

    // 4c. Workspace self-read & pre-cycle snapshot (for surgical edits + Karpathy Ratchet rollback)
    const preSnapshot = await snapshotWorkspace(repoRoot, experimentId);
    const existingFilesContext = formatWorkspaceContext(preSnapshot);

    // 4d. Builder
    const builder = isDryRun
      ? runMockBuilder(state, strategist, cycleNumber)
      : await callLLMJson({
          ...buildBuilderPrompt(state, strategist, cycleNumber, survivalBrief, existingFilesContext),
          env,
        });

    const files = Array.isArray(builder.files) ? builder.files : [];
    const validation = validateArtifacts(files);

    // Persist validated files inside jailed workspaces/<experimentId>/
    const writtenFiles = [];
    const writtenRelPaths = [];
    const contentByRel = new Map();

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

    // 4e. Real sandbox JS syntax verification
    const sandboxCheck = await verifyWrittenCodeSandbox(repoRoot, experimentId, writtenRelPaths);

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

    // 4f. Critic / Auditor
    const critic = isDryRun
      ? runMockCritic({ strategist, builder, validation, cycleNumber, experiment: exp })
      : await callLLMJson({
          ...buildCriticPrompt(
            state,
            strategist,
            builder,
            validation,
            sandboxCheck,
            exp,
            cycleNumber,
            survivalBrief
          ),
          env,
        });

    const score = Number(critic.score ?? 0);

    // 5. Karpathy Ratchet Gate — revert broken or sharply regressed edits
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
        senderColor: '#C8A24A',
      });
    }

    // 6. Voyager Skill Library — archive reusable asset when score >= 80 and ratchet kept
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

    // 7. Deterministic Pivot Evaluation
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

    // 8. Digital Metabolism (Survival burn / revenue nourishment / extinction & rebirth!)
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

    // 9. Meta-Evolver (self-rewrites playbooks.json & SOUL.md)
    const evolution = await runMetaEvolution({
      repoRoot,
      state,
      cycleReport: {
        cycle_number: cycleNumber,
        experiment_id: experimentId,
        score,
        verdict: pivotDecision.verdict,
        ratchet,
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

    // 10. Update metrics, memory, next_instruction, dialogue log & chat status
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
      ratchet,
      sandbox_check: sandboxCheck,
      archived_skill: archivedSkill?.id || null,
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
    if (!ratchet.keep) statusPieces.push('Ratchet Reverted');
    if (archivedSkill) statusPieces.push(`+Skill: ${archivedSkill.name}`);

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
    };

    const writes = [
      writeJsonAtomic(path.join(stateDir, STATE_FILES.ledger), nextLedger),
      writeJsonAtomic(path.join(stateDir, STATE_FILES.experiments), nextExperiments),
      writeJsonAtomic(path.join(stateDir, STATE_FILES.metrics), nextMetrics),
      writeJsonAtomic(path.join(stateDir, STATE_FILES.approvalQueue), nextQueue),
      writeJsonAtomic(path.join(stateDir, STATE_FILES.vitality), metabolism.vitality),
      writeJsonAtomic(path.join(stateDir, STATE_FILES.graveyard), metabolism.graveyard),
      writeTextAtomic(path.join(stateDir, STATE_FILES.memory), nextMemoryText),
      writeTextAtomic(path.join(stateDir, STATE_FILES.nextInstruction), nextInstructionText),
      appendDialogueEntry(repoRoot, dialogueEntry),
      appendChatMessage(repoRoot, chatStatus),
    ];

    // Clear one-shot manual directive once executed so team never gets stuck on old orders
    if (state.config.manual_directive && String(state.config.manual_directive).trim()) {
      const nextConfig = structuredClone(state.config);
      nextConfig.manual_directive = '';
      nextConfig.updated_at = startedAt;
      writes.push(writeJsonAtomic(path.join(stateDir, STATE_FILES.config), nextConfig));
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
