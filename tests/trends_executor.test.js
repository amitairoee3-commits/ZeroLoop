import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { executeApprovedActions, sendRealEmailViaResend } from '../runner/executor.js';
import { createInitialTracks, recordBotTrack, VERDICTS } from '../runner/pivot.js';
import { initStateIfMissing, loadAllState, STATE_FILES, writeJsonAtomic } from '../runner/state.js';
import { runTrendRadar } from '../runner/trends.js';

describe('Live Trend Radar, Open-Ended Bot Tracks & Real Action Executor', () => {
  it('returns multi-domain trends in DRY_RUN mode', async () => {
    const res = await runTrendRadar({ dryRun: true });
    assert.ok(res.trends.length >= 3);
  });

  it('lets bots invent unlimited original revenue tracks and marks dead ones exhausted', () => {
    let t = createInitialTracks();
    assert.equal(t.tracks.length, 0);
    t = recordBotTrack(t, { id: 'ai_voice_jingles', name: 'AI Podcast Intro Jingles', thesis: 'Sell custom intros', score: 80 });
    t = recordBotTrack(t, { id: 'micro_saas_benchmarks', name: 'Live SaaS Pricing Benchmarks', thesis: 'Sponsorships', score: 50, verdict: VERDICTS.KILL_AND_PIVOT });
    t = recordBotTrack(t, { id: 'micro_saas_benchmarks', name: 'Live SaaS Pricing Benchmarks', score: 42, verdict: VERDICTS.KILL_AND_PIVOT });
    assert.equal(t.tracks.length, 2);
    assert.equal(t.tracks.find((x) => x.id === 'ai_voice_jingles').status, 'active');
    assert.equal(t.tracks.find((x) => x.id === 'micro_saas_benchmarks').status, 'exhausted');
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
