import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fetchVerifiedStoreSales, notifyDiscord, notifyTelegram } from '../runner/connectors.js';
import { createInitialHypotheses, evolveHypotheses, updateBotFitness } from '../runner/hypotheses.js';
import { executeAgentTool, executeToolBatch } from '../runner/tools.js';

describe('HypoEvolve Arena & Individual Bot Darwinian Fitness', () => {
  it('scores, adds, mutates, and culls weakest competing hypotheses', () => {
    let h = createInitialHypotheses();
    assert.equal(h.population.length, 0);

    // Bots invent 6 competing ideas, forcing culling down to maxSize=4
    for (let i = 1; i <= 6; i += 1) {
      h = evolveHypotheses(h, {
        newCandidate: {
          title: `Bot Invented Idea ${i}`,
          niche: 'Autonomous',
          buyer_pain: 'Real buyer pain point discovered live.',
          revenue_wedge: '$19 digital offer',
          evidence_score: 40 + i * 9,
        },
        maxSize: 4,
      });
    }

    assert.equal(h.population.length, 4);
    assert.ok(h.culled.length >= 2);
    assert.ok(h.population[0].evidence_score >= h.population[3].evidence_score);
  });

  it('drains repetitive bots and mutates non-lead bots hitting 0 HP', () => {
    const botsState = {
      schema_version: 1,
      bots: [
        { id: 'zeroloop', name: 'ZeroLoop', role: 'Lead', is_lead: true, enabled: true, hp: 100, fitness: 80, mutations: 0 },
        { id: 'nova', name: 'Nova', role: 'Growth', is_lead: false, enabled: true, hp: 8, fitness: 60, mutations: 0 },
      ],
    };

    const res = updateBotFitness(botsState, {
      transcript: [
        { sender_id: 'nova', sender_name: 'Nova', text: 'Let us redesign RateCraft generic calculator again' },
      ],
      cycleScore: 60,
      ratchetKept: false,
    });

    assert.equal(res.mutations.length, 1);
    assert.equal(res.mutations[0].bot_id, 'nova');
    const mutatedNova = res.botsState.bots.find((b) => b.id === 'nova');
    assert.equal(mutatedNova.hp, 100);
    assert.equal(mutatedNova.mutations, 1);
    assert.notEqual(mutatedNova.role, 'Growth');
  });
});

describe('Agent Tool Dispatcher & Live Connectors', () => {
  it('executes allowed tools in DRY_RUN and blocks unknown tools', async () => {
    const ok = await executeAgentTool({ tool: 'search_ask_hn', query: 'n8n workflow' }, { dryRun: true });
    assert.equal(ok.ok, true);

    const bad = await executeAgentTool({ tool: 'shell_exec', query: 'rm -rf /' }, { dryRun: true });
    assert.equal(bad.ok, false);

    const batch = await executeToolBatch(
      [
        { tool: 'search_npm', query: 'csv' },
        { tool: 'search_github_issues', query: 'n8n' },
        { tool: 'search_hn', query: 'saas' },
        { tool: 'search_reddit', query: 'ignored over maxCalls' },
      ],
      { dryRun: true, maxCalls: 2 }
    );
    assert.equal(batch.length, 2);
  });

  it('degrades gracefully when connector secrets are not configured', async () => {
    const store = await fetchVerifiedStoreSales({});
    assert.equal(store.connected, false);
    const tg = await notifyTelegram('hi', {});
    assert.equal(tg.sent, false);
    const dc = await notifyDiscord('hi', {});
    assert.equal(dc.sent, false);
  });
});
