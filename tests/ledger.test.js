import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  commitApprovedSpend,
  computeUnlockedBudget,
  createInitialLedger,
  evaluateSpendPermission,
  logVerifiedRevenue,
  releasePendingSpend,
  reservePendingSpend,
  validateLedgerInvariant,
} from '../runner/ledger.js';

describe('Financial Ledger $0.00 Invariant', () => {
  it('starts strictly at $0.00 with a valid invariant', () => {
    const ledger = createInitialLedger();
    assert.equal(ledger.starting_capital_usd, 0);
    assert.equal(ledger.verified_revenue_usd, 0);
    assert.equal(ledger.spent_usd, 0);
    assert.equal(ledger.pending_spend_usd, 0);
    assert.equal(ledger.unlocked_budget_usd, 0);
    assert.equal(validateLedgerInvariant(ledger).valid, true);
  });

  it('refuses any positive spend when unlocked budget is $0.00', () => {
    const ledger = createInitialLedger();
    const perm = evaluateSpendPermission(ledger, 12, { status: 'approved', approved_by: 'human' });
    assert.equal(perm.allowed, false);
    assert.match(perm.reason, /Insufficient unlocked budget/i);
  });

  it('allows strictly zero-cost actions without approval', () => {
    const ledger = createInitialLedger();
    const perm = evaluateSpendPermission(ledger, 0, null);
    assert.equal(perm.allowed, true);
  });

  it('rejects unverified revenue sources and duplicate reference IDs', () => {
    const ledger = createInitialLedger();
    assert.throws(() =>
      logVerifiedRevenue(ledger, {
        amountUsd: 19,
        source: 'AI Estimate',
        verificationType: 'llm_guess',
      })
    );

    const first = logVerifiedRevenue(ledger, {
      amountUsd: 19,
      source: 'Gumroad',
      referenceId: 'ORD-001',
      verificationType: 'user_dashboard',
    });
    assert.equal(first.ledger.unlocked_budget_usd, 19);

    assert.throws(() =>
      logVerifiedRevenue(first.ledger, {
        amountUsd: 19,
        source: 'Gumroad',
        referenceId: 'ORD-001',
        verificationType: 'user_dashboard',
      })
    );
  });

  it('requires explicit human approval even when budget is unlocked', () => {
    const { ledger } = logVerifiedRevenue(createInitialLedger(), {
      amountUsd: 50,
      source: 'LemonSqueezy',
      referenceId: 'LS-100',
      verificationType: 'payment_webhook',
    });
    assert.equal(evaluateSpendPermission(ledger, 12, null).allowed, false);
    assert.equal(
      evaluateSpendPermission(ledger, 12, { status: 'pending', approved_by: null }).allowed,
      false
    );
    assert.equal(
      evaluateSpendPermission(ledger, 12, { status: 'approved', approved_by: 'agent' }).allowed,
      false
    );
    assert.equal(
      evaluateSpendPermission(ledger, 12, { status: 'approved', approved_by: 'human' }).allowed,
      true
    );
  });

  it('preserves exact cent invariant through reserve -> commit and reserve -> release', () => {
    const { ledger: funded } = logVerifiedRevenue(createInitialLedger(), {
      amountUsd: 19.99,
      source: 'Gumroad',
      referenceId: 'G-1',
    });

    const over = reservePendingSpend(funded, {
      amountUsd: 20.0,
      description: 'Too expensive domain',
    });
    assert.equal(over.allowed, false);
    assert.equal(over.ledger.pending_spend_usd, 0);
    assert.equal(over.ledger.unlocked_budget_usd, 19.99);

    const reserved = reservePendingSpend(funded, {
      amountUsd: 10.5,
      description: 'Custom domain',
      approvalId: 'apr-1',
    });
    assert.equal(reserved.allowed, true);
    assert.equal(reserved.ledger.pending_spend_usd, 10.5);
    assert.equal(reserved.ledger.unlocked_budget_usd, 9.49);

    const committed = commitApprovedSpend(reserved.ledger, {
      amountUsd: 10.5,
      approvalRecord: { id: 'apr-1', status: 'approved', approved_by: 'human' },
      description: 'Domain purchased after approval',
    });
    assert.equal(committed.ledger.spent_usd, 10.5);
    assert.equal(committed.ledger.pending_spend_usd, 0);
    assert.equal(committed.ledger.unlocked_budget_usd, 9.49);
    assert.equal(validateLedgerInvariant(committed.ledger).valid, true);

    const reserved2 = reservePendingSpend(committed.ledger, {
      amountUsd: 5.0,
      description: 'Optional icon pack',
      approvalId: 'apr-2',
    });
    const released = releasePendingSpend(reserved2.ledger, {
      amountUsd: 5.0,
      approvalId: 'apr-2',
    });
    assert.equal(released.ledger.pending_spend_usd, 0);
    assert.equal(released.ledger.unlocked_budget_usd, 9.49);
    assert.equal(computeUnlockedBudget(released.ledger), 9.49);
  });

  it('flags tampered unlocked_budget_usd or non-zero starting capital', () => {
    const tampered = { ...createInitialLedger(), starting_capital_usd: 100 };
    assert.equal(validateLedgerInvariant(tampered).valid, false);

    const drifted = { ...createInitialLedger(), unlocked_budget_usd: 500 };
    assert.equal(validateLedgerInvariant(drifted).valid, false);
  });
});
