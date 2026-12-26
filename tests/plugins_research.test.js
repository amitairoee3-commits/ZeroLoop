import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createDefaultPluginsState, getActivePluginCapabilities, recordPluginRequest } from '../runner/plugins.js';
import { fetchPageExcerpt, saveLearning } from '../runner/research.js';
import { loadAllState, loadChatMessages } from '../runner/state.js';

describe('Plugins & Live Research Engine', () => {
  it('records built-in and custom plugin requests and posts chat card', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'zeroloop-plug-'));
    try {
      const state = await loadAllState(tmp);
      const r1 = await recordPluginRequest({
        repoRoot: tmp,
        pluginsState: state.plugins,
        pluginId: 'canva',
        pluginName: 'Canva',
        reason: 'Design campaign graphics for our new automation kit.',
        requestedBy: 'Nova',
        senderColor: '#63aee8',
      });
      assert.equal(r1.updated, true);
      const canva = r1.pluginsState.plugins.find((p) => p.id === 'canva');
      assert.equal(canva.status, 'requested');
      assert.equal(canva.secret_env, 'PLUGIN_CANVA_API_KEY');

      // Duplicate request is ignored cleanly
      const rDup = await recordPluginRequest({
        repoRoot: tmp,
        pluginsState: r1.pluginsState,
        pluginId: 'canva',
        reason: 'Ask again',
      });
      assert.equal(rDup.updated, false);

      // Custom plugin request works dynamically
      const rCustom = await recordPluginRequest({
        repoRoot: tmp,
        pluginsState: r1.pluginsState,
        pluginId: 'apify',
        pluginName: 'Apify',
        reason: 'Gather structured public pricing benchmarks.',
        category: 'Data',
        requestedBy: 'ZeroLoop',
      });
      assert.equal(rCustom.updated, true);
      assert.ok(rCustom.pluginsState.plugins.some((p) => p.id === 'apify' && p.secret_env === 'PLUGIN_APIFY_API_KEY'));

      const msgs = await loadChatMessages(tmp);
      assert.equal(msgs.length, 2);
      assert.equal(msgs[0].mode, 'plugin_request');
      assert.equal(msgs[0].plugin_id, 'canva');
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('requires secret env var for non-built-in plugins to report connected', () => {
    const plugState = createDefaultPluginsState();
    const yt = plugState.plugins.find((p) => p.id === 'youtube');
    yt.status = 'connected';

    const withoutKey = getActivePluginCapabilities(plugState, {});
    assert.equal(withoutKey.find((p) => p.id === 'youtube').has_secret, false);
    assert.equal(withoutKey.find((p) => p.id === 'web_research').status, 'connected');

    const withKey = getActivePluginCapabilities(plugState, { PLUGIN_YOUTUBE_API_KEY: 'test-present' });
    assert.equal(withKey.find((p) => p.id === 'youtube').status, 'connected');
  });

  it('saves learnings into both learnings.json and knowledge.md', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'zeroloop-learn-'));
    try {
      const state = await loadAllState(tmp);
      await saveLearning(tmp, state.learnings, {
        topic: 'n8n workflow packs',
        takeaway: 'Teams pay for ready-to-import automation blueprints that remove manual triage.',
        how_it_helps: 'Design reusable workflow packs instead of generic HTML calculators.',
        sources: ['https://news.ycombinator.com/'],
      });
      const reloaded = await loadAllState(tmp);
      assert.equal(reloaded.learnings.entries.length, 1);
      assert.ok(reloaded.knowledge.includes('n8n workflow packs'));
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('blocks SSRF / private hosts in fetchPageExcerpt', async () => {
    assert.equal(await fetchPageExcerpt('http://127.0.0.1:8080/secret'), null);
    assert.equal(await fetchPageExcerpt('http://169.254.169.254/latest/meta-data'), null);
    assert.equal(await fetchPageExcerpt('file:///etc/passwd'), null);
  });
});
