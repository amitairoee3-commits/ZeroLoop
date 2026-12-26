/**
 * ZeroLoop Financial Ledger Guard
 *
 * Hard invariant (code-enforced):
 *   unlocked_budget_usd = max(0, verified_revenue_usd - spent_usd - pending_spend_usd)
 *
 * Starting capital is strictly $0.00.
 * Any spend > unlocked_budget_usd or without explicit human approval MUST be refused.
 * Only user-dashboard verified revenue or verified payment webhooks count.
 */

export const ALLOWED_REVENUE_SOURCES = new Set(['user_dashboard', 'payment_webhook']);

/**
 * Convert a dollar value to exact integer cents to prevent floating-point drift.
 * @param {number} value
 * @returns {number}
 */
export function toCents(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Invalid monetary amount: ${String(value)}`);
  }
  return Math.round(value * 100);
}

/**
 * Convert integer cents back to a 2-decimal dollar number.
 * @param {number} cents
 * @returns {number}
 */
export function fromCents(cents) {
  return Math.round(cents) / 100;
}

/**
 * Compute unlocked budget from ledger balances using the hard invariant.
 * @param {object} ledger
 * @returns {number}
 */
export function computeUnlockedBudget(ledger) {
  const verified = toCents(Number(ledger.verified_revenue_usd ?? 0));
  const spent = toCents(Number(ledger.spent_usd ?? 0));
  const pending = toCents(Number(ledger.pending_spend_usd ?? 0));
  return fromCents(Math.max(0, verified - spent - pending));
}

/**
 * Return a clean default $0.00 ledger object.
 * @returns {object}
 */
export function createInitialLedger() {
  return {
    schema_version: 1,
    currency: 'USD',
    starting_capital_usd: 0,
    verified_revenue_usd: 0,
    spent_usd: 0,
    pending_spend_usd: 0,
    unlocked_budget_usd: 0,
    invariant: 'unlocked_budget_usd = max(0, verified_revenue_usd - spent_usd - pending_spend_usd)',
    updated_at: new Date().toISOString(),
    transactions: [],
  };
}

/**
 * Strictly validate all ledger invariants.
 * Returns { valid: boolean, errors: string[], expected_unlocked_usd: number }.
 * @param {object} ledger
 */
export function validateLedgerInvariant(ledger) {
  const errors = [];
  if (!ledger || typeof ledger !== 'object') {
    return { valid: false, errors: ['Ledger must be an object'], expected_unlocked_usd: 0 };
  }

  if (ledger.starting_capital_usd !== 0) {
    errors.push(`starting_capital_usd must strictly equal 0 (got ${ledger.starting_capital_usd})`);
  }

  const numericFields = [
    'verified_revenue_usd',
    'spent_usd',
    'pending_spend_usd',
    'unlocked_budget_usd',
  ];

  for (const field of numericFields) {
    const val = ledger[field];
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      errors.push(`${field} must be a finite number (got ${String(val)})`);
    } else if (val < 0) {
      errors.push(`${field} cannot be negative (got ${val})`);
    }
  }

  let expectedUnlocked = 0;
  if (errors.length === 0) {
    expectedUnlocked = computeUnlockedBudget(ledger);
    if (toCents(ledger.unlocked_budget_usd) !== toCents(expectedUnlocked)) {
      errors.push(
        `Invariant mismatch: unlocked_budget_usd is ${ledger.unlocked_budget_usd}, expected ${expectedUnlocked}`
      );
    }

    const totalCommitted = toCents(ledger.spent_usd) + toCents(ledger.pending_spend_usd);
    if (totalCommitted > toCents(ledger.verified_revenue_usd)) {
      errors.push(
        `Overspend violation: spent (${ledger.spent_usd}) + pending (${ledger.pending_spend_usd}) exceeds verified_revenue_usd (${ledger.verified_revenue_usd})`
      );
    }
  }

  if (!Array.isArray(ledger.transactions)) {
    errors.push('transactions must be an array');
  }

  return {
    valid: errors.length === 0,
    errors,
    expected_unlocked_usd: expectedUnlocked,
  };
}

/**
 * Evaluate whether a proposed spend is allowed under the $0 invariant and approval rules.
 * @param {object} ledger
 * @param {number} costUsd
 * @param {object|null} approvalRecord
 * @returns {{ allowed: boolean, reason: string, unlocked_budget_usd: number }}
 */
export function evaluateSpendPermission(ledger, costUsd, approvalRecord = null) {
  const check = validateLedgerInvariant(ledger);
  if (!check.valid) {
    return {
      allowed: false,
      reason: `Ledger invariant invalid: ${check.errors.join('; ')}`,
      unlocked_budget_usd: 0,
    };
  }

  if (typeof costUsd !== 'number' || !Number.isFinite(costUsd) || costUsd < 0) {
    return {
      allowed: false,
      reason: `Invalid cost value: ${String(costUsd)}`,
      unlocked_budget_usd: check.expected_unlocked_usd,
    };
  }

  const costCents = toCents(costUsd);
  const unlockedCents = toCents(check.expected_unlocked_usd);

  if (costCents === 0) {
    return {
      allowed: true,
      reason: 'Zero-cost action ($0.00) requires no budget spend.',
      unlocked_budget_usd: check.expected_unlocked_usd,
    };
  }

  if (costCents > unlockedCents) {
    return {
      allowed: false,
      reason: `Insufficient unlocked budget: requested $${fromCents(costCents).toFixed(2)}, unlocked $${fromCents(unlockedCents).toFixed(2)}.`,
      unlocked_budget_usd: check.expected_unlocked_usd,
    };
  }

  if (
    !approvalRecord ||
    approvalRecord.status !== 'approved' ||
    approvalRecord.approved_by !== 'human'
  ) {
    return {
      allowed: false,
      reason: 'Spend requires explicit human approval in state/approval_queue.json.',
      unlocked_budget_usd: check.expected_unlocked_usd,
    };
  }

  return {
    allowed: true,
    reason: `Approved spend of $${fromCents(costCents).toFixed(2)} within unlocked budget.`,
    unlocked_budget_usd: check.expected_unlocked_usd,
  };
}

/**
 * Append verified revenue to the ledger and recompute unlocked_budget_usd.
 * Refuses unverified sources, non-positive amounts, and duplicate reference IDs.
 * @param {object} ledger
 * @param {{ amountUsd: number, source: string, referenceId?: string, note?: string, verificationType?: string, timestamp?: string }} input
 */
export function logVerifiedRevenue(ledger, input) {
  const next = structuredClone(ledger);
  const check = validateLedgerInvariant(next);
  if (!check.valid) {
    throw new Error(`Cannot log revenue on invalid ledger: ${check.errors.join('; ')}`);
  }

  const {
    amountUsd,
    source,
    referenceId = `rev-${Date.now()}`,
    note = '',
    verificationType = 'user_dashboard',
    timestamp = new Date().toISOString(),
  } = input;

  if (!ALLOWED_REVENUE_SOURCES.has(verificationType)) {
    throw new Error(
      `Unverified revenue rejected. verificationType must be one of: ${[...ALLOWED_REVENUE_SOURCES].join(', ')}`
    );
  }

  const amountCents = toCents(amountUsd);
  if (amountCents <= 0) {
    throw new Error(`Verified revenue amount must be > 0 (got ${amountUsd})`);
  }

  if (!source || typeof source !== 'string' || !source.trim()) {
    throw new Error('Verified revenue requires a non-empty source (e.g., Gumroad, Stripe, LemonSqueezy).');
  }

  if (next.transactions.some((tx) => tx.type === 'verified_revenue' && tx.reference_id === referenceId)) {
    throw new Error(`Duplicate revenue reference_id rejected: ${referenceId}`);
  }

  const tx = {
    id: `tx-${next.transactions.length + 1}-${Date.now()}`,
    timestamp,
    type: 'verified_revenue',
    amount_usd: fromCents(amountCents),
    source: source.trim(),
    reference_id: referenceId.trim(),
    verification_type: verificationType,
    verified_by: verificationType === 'user_dashboard' ? 'human' : 'webhook',
    note: String(note || '').trim(),
  };

  next.verified_revenue_usd = fromCents(toCents(next.verified_revenue_usd) + amountCents);
  next.unlocked_budget_usd = computeUnlockedBudget(next);
  next.updated_at = timestamp;
  next.transactions.push(tx);

  return { ledger: next, transaction: tx };
}

/**
 * Record a refused spend attempt in the ledger audit log without altering balances.
 * @param {object} ledger
 * @param {{ amountUsd: number, description: string, reason: string, experimentId?: string, timestamp?: string }} input
 */
export function recordRefusedSpend(ledger, input) {
  const next = structuredClone(ledger);
  const timestamp = input.timestamp || new Date().toISOString();
  const amount = Number.isFinite(Number(input.amountUsd)) ? fromCents(toCents(Number(input.amountUsd))) : 0;

  const tx = {
    id: `tx-${next.transactions.length + 1}-${Date.now()}`,
    timestamp,
    type: 'spend_refused',
    amount_usd: amount,
    source: input.experimentId || 'runner',
    reference_id: `refused-${Date.now()}`,
    verification_type: 'guardrail',
    note: `${input.description} — REFUSED: ${input.reason}`,
  };

  next.unlocked_budget_usd = computeUnlockedBudget(next);
  next.updated_at = timestamp;
  next.transactions.push(tx);
  return { ledger: next, transaction: tx };
}

/**
 * Reserve funds into pending_spend_usd when a spend item enters the approval queue.
 * Strictly refuses if amountUsd > unlocked_budget_usd.
 */
export function reservePendingSpend(ledger, input) {
  const check = validateLedgerInvariant(ledger);
  if (!check.valid) {
    throw new Error(`Invalid ledger: ${check.errors.join('; ')}`);
  }

  const amountCents = toCents(input.amountUsd);
  if (amountCents <= 0) {
    throw new Error('Pending spend amount must be > 0.');
  }

  const unlockedCents = toCents(check.expected_unlocked_usd);
  if (amountCents > unlockedCents) {
    const refused = recordRefusedSpend(ledger, {
      amountUsd: fromCents(amountCents),
      description: input.description || 'Pending spend request',
      reason: `Requested $${fromCents(amountCents).toFixed(2)} exceeds unlocked budget $${fromCents(unlockedCents).toFixed(2)}.`,
      experimentId: input.experimentId,
      timestamp: input.timestamp,
    });
    return { allowed: false, ...refused };
  }

  const next = structuredClone(ledger);
  const timestamp = input.timestamp || new Date().toISOString();
  next.pending_spend_usd = fromCents(toCents(next.pending_spend_usd) + amountCents);
  next.unlocked_budget_usd = computeUnlockedBudget(next);
  next.updated_at = timestamp;

  const tx = {
    id: `tx-${next.transactions.length + 1}-${Date.now()}`,
    timestamp,
    type: 'spend_pending',
    amount_usd: fromCents(amountCents),
    source: input.experimentId || 'runner',
    reference_id: input.approvalId || `pending-${Date.now()}`,
    verification_type: 'awaiting_human_approval',
    note: input.description || 'Queued for human spend approval',
  };
  next.transactions.push(tx);

  return { allowed: true, ledger: next, transaction: tx };
}

/**
 * Finalize a previously reserved pending spend once approved by a human.
 */
export function commitApprovedSpend(ledger, { amountUsd, approvalRecord, description = '', experimentId = 'runner', timestamp = new Date().toISOString() }) {
  const check = validateLedgerInvariant(ledger);
  if (!check.valid) {
    throw new Error(`Invalid ledger: ${check.errors.join('; ')}`);
  }

  if (!approvalRecord || approvalRecord.status !== 'approved' || approvalRecord.approved_by !== 'human') {
    throw new Error('Cannot commit spend without explicit human approval.');
  }

  const amountCents = toCents(amountUsd);
  const pendingCents = toCents(ledger.pending_spend_usd);
  if (amountCents <= 0 || amountCents > pendingCents) {
    throw new Error(`Cannot commit $${fromCents(amountCents).toFixed(2)}: pending balance is $${fromCents(pendingCents).toFixed(2)}.`);
  }

  const next = structuredClone(ledger);
  next.pending_spend_usd = fromCents(pendingCents - amountCents);
  next.spent_usd = fromCents(toCents(next.spent_usd) + amountCents);
  next.unlocked_budget_usd = computeUnlockedBudget(next);
  next.updated_at = timestamp;

  const tx = {
    id: `tx-${next.transactions.length + 1}-${Date.now()}`,
    timestamp,
    type: 'spend_committed',
    amount_usd: fromCents(amountCents),
    source: experimentId,
    reference_id: approvalRecord.id || `spend-${Date.now()}`,
    verification_type: 'human_approved',
    approved_by: 'human',
    note: description,
  };
  next.transactions.push(tx);

  return { ledger: next, transaction: tx };
}

/**
 * Release reserved pending funds back to unlocked_budget_usd if human rejects spend.
 */
export function releasePendingSpend(ledger, { amountUsd, approvalId, reason = 'Rejected by human', timestamp = new Date().toISOString() }) {
  const amountCents = toCents(amountUsd);
  const pendingCents = toCents(ledger.pending_spend_usd);
  const releaseCents = Math.min(amountCents, pendingCents);

  const next = structuredClone(ledger);
  next.pending_spend_usd = fromCents(pendingCents - releaseCents);
  next.unlocked_budget_usd = computeUnlockedBudget(next);
  next.updated_at = timestamp;

  const tx = {
    id: `tx-${next.transactions.length + 1}-${Date.now()}`,
    timestamp,
    type: 'spend_released',
    amount_usd: fromCents(releaseCents),
    source: 'approval_queue',
    reference_id: approvalId || `release-${Date.now()}`,
    verification_type: 'human_rejected',
    note: reason,
  };
  next.transactions.push(tx);

  return { ledger: next, transaction: tx };
}
