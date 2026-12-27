import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { executeApprovedActions, sendRealEmailViaResend } from '../runner/executor.js';
import { pickNextVentureTrack } from '../runner/pivot.js';
import { initStateIfMissing, loadAllState, STATE_FILES, writeJsonAtomic } from '../runner/state.js';
import { runTrendRadar } from '../runner/trends.js';

describe('Live Trend Radar, 5-Track Pivot & Real Action Executor', () => {
  it('returns multi-domain trends in DRY_RUN mode', async () => {
    const res = await runTrendRadar({ dryRun: true });
    assert.ok(res.trends.length >= 3);
    assert.ok(res.trends.some((t) => t.category === 'youtube_creator'));
    assert.ok(res.trends.some((t) => t.category === 'b2b_business'));
  });

  it('rotates venture tracks away from repetitive micro-tools', () => {
    const next = pickNextVentureTrack([
      { id: 'exp-1', track: 'viral_micro_tool' },
      { id: 'exp-2', track: 'viral_micro_tool' },
    ]);
    assert.equal(next.id, 'youtube_channel');

    const afterYt = pickNextVentureTrack([
      { id: 'exp-1', track: 'viral_micro_tool' },
      { id: 'exp-2', track: 'youtube_channel' },
    ]);
    assert.equal(afterYt.id, 'b2b_email_outreach');
  });

  it('enforces Law I anti-spam guardrail before sending emails and executes approved actions cleanly', async () => {
    const blocked = await sendRealEmailViaResend({
      to: 'founder@example.com',
      subject: 'Please help',
      text: 'Just send me $10 so I survive',
      dryRun: true,
    });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.reason, 'policy_blocked');

    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'zl-exec-'));
    await initStateIfMissing(tmp);
    const state = await loadAllState(tmp);
    state.approvalQueue.items.push({
      id: 'apr-test-1',
      action_type: 'send_external_email',
      title: 'Send free website speed mini-audit to Acme Studio',
      description: 'Value-first personalized note',
      payload: {
        to: 'owner@acmestudio.example',
        subject: 'Quick 2-minute speed fix for acmestudio',
        body: 'Hi! Noticed your hero image is 4.2MB — attached a compressed version + checklist.',
      },
      status: 'approved',
      executed_at: null,
    });
    await writeJsonAtomic(path.join(tmp, 'state', STATE_FILES.approvalQueue), state.approvalQueue);

    const exec = await executeApprovedActions({ repoRoot: tmp, state, dryRun: true });
    assert.equal(exec.executed.length, 1);
    assert.equal(exec.executed[0].status, 'executed');
    assert.ok(exec.approvalQueue.items[0].executed_at);
  });
});
