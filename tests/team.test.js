import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { processPendingChat } from '../runner/chat.js';
import { appendChatMessage, loadAllState, loadChatMessages } from '../runner/state.js';
import { runTeamHuddle } from '../runner/team.js';

describe('Multi-Bot Team Huddle & Collaboration', () => {
  it('runs a multi-bot huddle with distinct senders and saves team consensus', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'zeroloop-team-'));
    try {
      const res = await runTeamHuddle({ repoRoot: tmp, dryRun: true, turns: 3 });
      assert.equal(res.status, 'completed');
      assert.equal(res.turns_posted, 3);
      assert.ok(res.agreed_next_step);

      const msgs = await loadChatMessages(tmp);
      const teamMsgs = msgs.filter((m) => m.mode === 'team');
      const pluginCards = msgs.filter((m) => m.mode === 'plugin_request');
      assert.equal(teamMsgs.length, 3);
      assert.equal(teamMsgs[0].sender_name, 'ZeroLoop');
      assert.equal(teamMsgs[1].sender_name, 'Nova');
      assert.equal(pluginCards.length, 1);
      assert.equal(pluginCards[0].plugin_id, 'youtube');

      const state = await loadAllState(tmp);
      assert.ok(state.nextInstruction.includes('Team consensus'));
      assert.ok(state.learnings.entries.length >= 1);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('has a second bot chime in on Order / Idea messages', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'zeroloop-team-order-'));
    try {
      await appendChatMessage(tmp, {
        id: 'u-team-1',
        timestamp: new Date().toISOString(),
        role: 'user',
        mode: 'order',
        text: 'Let us brainstorm a free invoice checker for freelancers',
      });
      await processPendingChat({ repoRoot: tmp, dryRun: true });
      const msgs = await loadChatMessages(tmp);
      assert.equal(msgs.length, 3); // user + ZeroLoop + Nova
      assert.equal(msgs[1].sender_name, 'ZeroLoop');
      assert.equal(msgs[2].sender_name, 'Nova');
      assert.equal(msgs[2].action_type, 'team_followup');
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});
