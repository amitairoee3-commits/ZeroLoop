import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { processPendingChat } from '../runner/chat.js';
import { appendChatMessage, loadAllState, loadChatMessages } from '../runner/state.js';

describe('2-Mode Chat Handler', () => {
  it('keeps Ask mode strictly read-only', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'zeroloop-chat-ask-'));
    try {
      await appendChatMessage(tmp, {
        id: 'u1',
        timestamp: new Date().toISOString(),
        role: 'user',
        mode: 'ask',
        text: 'What are you working on?',
      });
      const res = await processPendingChat({ repoRoot: tmp, dryRun: true });
      assert.equal(res.replied_count, 1);
      assert.equal(res.trigger_cycle_now, false);

      const state = await loadAllState(tmp);
      assert.equal(state.config.manual_directive, '');
      const msgs = await loadChatMessages(tmp);
      assert.equal(msgs.length, 2);
      assert.equal(msgs[1].role, 'assistant');
      assert.equal(msgs[1].in_reply_to, 'u1');
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('saves directives and supports brainstorm/pause/resume in Order mode', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'zeroloop-chat-order-'));
    try {
      await appendChatMessage(tmp, {
        id: 'u2',
        timestamp: new Date().toISOString(),
        role: 'user',
        mode: 'order',
        text: 'Focus on invoice template calculators',
      });
      const r1 = await processPendingChat({ repoRoot: tmp, dryRun: true });
      assert.equal(r1.replied_count, 1);
      assert.equal(r1.trigger_cycle_now, true);

      const state1 = await loadAllState(tmp);
      assert.equal(state1.config.manual_directive, 'Focus on invoice template calculators');
      assert.ok(state1.nextInstruction.includes('Focus on invoice template calculators'));

      await appendChatMessage(tmp, {
        id: 'u3',
        timestamp: new Date().toISOString(),
        role: 'user',
        mode: 'order',
        text: 'pause for now',
      });
      await processPendingChat({ repoRoot: tmp, dryRun: true });
      const state2 = await loadAllState(tmp);
      assert.equal(state2.config.paused, true);

      await appendChatMessage(tmp, {
        id: 'u4',
        timestamp: new Date().toISOString(),
        role: 'user',
        mode: 'order',
        text: 'sk-1234567890abcdefghijklmnop',
      });
      await processPendingChat({ repoRoot: tmp, dryRun: true });
      const msgs = await loadChatMessages(tmp);
      assert.match(msgs[msgs.length - 1].text, /API key or secret/i);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});
