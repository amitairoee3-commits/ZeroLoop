import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { runCycle } from '../runner/engine.js';
import { loadAllState, STATE_FILES, writeJsonAtomic } from '../runner/state.js';

describe('ZeroLoop End-to-End DRY_RUN Cycle', () => {
  it('runs a full cycle, generates starter artifacts, enforces $0 ledger, and respects kill switch', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'zeroloop-e2e-'));
    try {
      const first = await runCycle({ repoRoot: tmp, dryRun: true });
      assert.equal(first.status, 'completed');
      assert.equal(first.cycle_number, 1);
      assert.equal(first.unlocked_budget_usd, 0);
      assert.ok(first.files_written >= 4);

      const state = await loadAllState(tmp);
      assert.equal(state.dialogue.length, 1);
      assert.equal(state.ledger.starting_capital_usd, 0);
      assert.equal(state.ledger.unlocked_budget_usd, 0);
      assert.ok(state.ledger.transactions.some((tx) => tx.type === 'spend_refused'));
      assert.ok(state.approvalQueue.items.length >= 1);
      assert.ok(state.nextInstruction.includes('Cycle 2'));

      const htmlExists = await fs
        .access(path.join(tmp, 'workspaces', first.experiment_id, 'index.html'))
        .then(() => true)
        .catch(() => false);
      assert.equal(htmlExists, true);

      // Verify pause kill switch exits cleanly without running another cycle
      state.config.paused = true;
      await writeJsonAtomic(path.join(tmp, 'state', STATE_FILES.config), state.config);
      const paused = await runCycle({ repoRoot: tmp, dryRun: true });
      assert.equal(paused.status, 'paused');

      const afterPause = await loadAllState(tmp);
      assert.equal(afterPause.dialogue.length, 1);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});
