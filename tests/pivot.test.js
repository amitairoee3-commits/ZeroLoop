import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { applyPivotArchive, evaluatePivotDecision, VERDICTS } from '../runner/pivot.js';

describe('Pivot & Kill Criteria Engine', () => {
  it('immediately kills and pivots on policy risk', () => {
    const res = evaluatePivotDecision({
      experiment: { cycle_count: 1, metrics: { clicks: 10, revenue_usd: 0 } },
      critic: { score: 90, policy_risk: true, zero_cost_compliant: true },
      config: { max_stalled_cycles: 5 },
      unlockedBudgetUsd: 100,
    });
    assert.equal(res.verdict, VERDICTS.KILL_AND_PIVOT);
    assert.ok(res.triggered_rules.includes('policy_risk'));
  });

  it('immediately kills and pivots when required cost exceeds unlocked budget', () => {
    const res = evaluatePivotDecision({
      experiment: { cycle_count: 1, metrics: {} },
      critic: { score: 85, zero_cost_compliant: false, required_cost_usd: 25 },
      config: { max_stalled_cycles: 5 },
      unlockedBudgetUsd: 0,
    });
    assert.equal(res.verdict, VERDICTS.KILL_AND_PIVOT);
    assert.ok(res.triggered_rules.includes('zero_cost_violation'));
  });

  it('kills and pivots after max_stalled_cycles with zero traction', () => {
    const res = evaluatePivotDecision({
      experiment: { cycle_count: 5, metrics: { clicks: 0, signups: 0, revenue_usd: 0 } },
      critic: { score: 75, zero_cost_compliant: true },
      config: { max_stalled_cycles: 5 },
      unlockedBudgetUsd: 0,
    });
    assert.equal(res.verdict, VERDICTS.KILL_AND_PIVOT);
    assert.ok(res.triggered_rules.includes('stalled_traction'));
  });

  it('does NOT kill on stalled cycles when real traction exists', () => {
    const res = evaluatePivotDecision({
      experiment: { cycle_count: 6, metrics: { clicks: 42, signups: 3, revenue_usd: 0 } },
      critic: { score: 82, zero_cost_compliant: true, critical_issues: [] },
      config: { max_stalled_cycles: 5 },
      unlockedBudgetUsd: 0,
    });
    assert.equal(res.verdict, VERDICTS.CONTINUE);
  });

  it('returns OPTIMIZE for moderate scores or unresolved issues', () => {
    const res = evaluatePivotDecision({
      experiment: { cycle_count: 2, metrics: {} },
      critic: { score: 68, zero_cost_compliant: true, critical_issues: ['Weak headline'] },
      config: { max_stalled_cycles: 5 },
      unlockedBudgetUsd: 0,
    });
    assert.equal(res.verdict, VERDICTS.OPTIMIZE);
  });

  it('archives killed experiments cleanly', () => {
    const state = {
      active_experiment_id: 'exp-bad',
      experiments: [{ id: 'exp-bad', status: 'active', niche: 'Spammy bot' }],
    };
    const next = applyPivotArchive(state, 'exp-bad', 'Policy violation');
    assert.equal(next.active_experiment_id, null);
    assert.equal(next.experiments[0].status, 'killed_pivoted');
    assert.equal(next.experiments[0].pivot_reason, 'Policy violation');
  });
});
