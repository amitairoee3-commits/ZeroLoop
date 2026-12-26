/**
 * ZeroLoop Deterministic Pivot & Kill Criteria Engine
 *
 * Keeps the autonomous loop disciplined by evaluating hard evidence:
 * - Immediate kill on policy risk, zero-cost violation, or critical failure
 * - Pivot on low viability (< 40) or stalled traction after max_stalled_cycles
 * - CONTINUE when score >= 78 and no critical blockers exist
 * - OPTIMIZE otherwise
 */

export const VERDICTS = Object.freeze({
  CONTINUE: 'CONTINUE',
  OPTIMIZE: 'OPTIMIZE',
  KILL_AND_PIVOT: 'KILL_AND_PIVOT',
});

/**
 * Evaluate an experiment + critic assessment and return a deterministic verdict.
 *
 * @param {object} params
 * @param {object} params.experiment Active experiment record
 * @param {object} params.critic Critic output ({ score, policy_risk, zero_cost_compliant, critical_issues, recommended_verdict })
 * @param {object} params.config Runner config ({ max_stalled_cycles })
 * @param {number} params.unlockedBudgetUsd Current ledger unlocked budget
 * @returns {{ verdict: 'CONTINUE'|'OPTIMIZE'|'KILL_AND_PIVOT', reason: string, triggered_rules: string[] }}
 */
export function evaluatePivotDecision({ experiment, critic, config = {}, unlockedBudgetUsd = 0 }) {
  const triggered = [];
  const maxStalled = Number.isFinite(Number(config.max_stalled_cycles))
    ? Number(config.max_stalled_cycles)
    : 5;

  const score = Number(critic?.score ?? 0);
  const policyRisk = Boolean(critic?.policy_risk);
  const zeroCostCompliant = critic?.zero_cost_compliant !== false;
  const requiredCostUsd = Number(critic?.required_cost_usd ?? 0);
  const criticalIssues = Array.isArray(critic?.critical_issues) ? critic.critical_issues : [];

  const cycleCount = Number(experiment?.cycle_count ?? 0);
  const metrics = experiment?.metrics ?? {};
  const clicks = Number(metrics.clicks ?? 0);
  const signups = Number(metrics.signups ?? 0);
  const revenueUsd = Number(metrics.revenue_usd ?? 0);
  const hasRealTraction = clicks > 0 || signups > 0 || revenueUsd > 0;

  if (policyRisk) {
    triggered.push('policy_risk');
    return {
      verdict: VERDICTS.KILL_AND_PIVOT,
      reason: 'Policy, legal, or anti-spam risk detected. Immediately aborting niche.',
      triggered_rules: triggered,
    };
  }

  if (!zeroCostCompliant || requiredCostUsd > unlockedBudgetUsd) {
    triggered.push('zero_cost_violation');
    return {
      verdict: VERDICTS.KILL_AND_PIVOT,
      reason: `Requires $${requiredCostUsd.toFixed(2)} spend, exceeding unlocked budget of $${unlockedBudgetUsd.toFixed(2)}.`,
      triggered_rules: triggered,
    };
  }

  if (critic?.recommended_verdict === VERDICTS.KILL_AND_PIVOT) {
    triggered.push('critic_kill_recommendation');
    return {
      verdict: VERDICTS.KILL_AND_PIVOT,
      reason: critic.kill_reason || 'Critic recommended killing this experiment and pivoting.',
      triggered_rules: triggered,
    };
  }

  if (score < 40) {
    triggered.push('low_viability_score');
    return {
      verdict: VERDICTS.KILL_AND_PIVOT,
      reason: `Viability score ${score}/100 fell below minimum threshold (40).`,
      triggered_rules: triggered,
    };
  }

  if (cycleCount >= maxStalled && !hasRealTraction) {
    triggered.push('stalled_traction');
    return {
      verdict: VERDICTS.KILL_AND_PIVOT,
      reason: `Reached ${cycleCount} cycles with zero verified clicks, signups, or revenue (limit: ${maxStalled}).`,
      triggered_rules: triggered,
    };
  }

  if (score >= 78 && criticalIssues.length === 0) {
    triggered.push('high_quality_no_blockers');
    return {
      verdict: VERDICTS.CONTINUE,
      reason: `Strong viability (${score}/100) with zero critical blockers. Double down on polish and distribution kit.`,
      triggered_rules: triggered,
    };
  }

  triggered.push(criticalIssues.length > 0 ? 'has_critical_issues' : 'needs_optimization');
  return {
    verdict: VERDICTS.OPTIMIZE,
    reason:
      criticalIssues.length > 0
        ? `Viable (${score}/100) but has ${criticalIssues.length} issue(s) to fix before scaling.`
        : `Moderate score (${score}/100). Iterate on buyer utility and conversion clarity.`,
    triggered_rules: triggered,
  };
}

/**
 * Archive an experiment record on KILL_AND_PIVOT and return updated list.
 */
export function applyPivotArchive(experimentsState, experimentId, reason, timestamp = new Date().toISOString()) {
  const next = structuredClone(experimentsState);
  const exp = next.experiments.find((e) => e.id === experimentId);
  if (exp) {
    exp.status = 'killed_pivoted';
    exp.pivot_reason = reason;
    exp.ended_at = timestamp;
  }
  if (next.active_experiment_id === experimentId) {
    next.active_experiment_id = null;
  }
  return next;
}
