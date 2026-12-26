import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  classifyAction,
  resolveSafeWorkspacePath,
  scanForForbiddenContent,
  scanForSecrets,
  validateApprovalProposal,
} from '../runner/guardrails.js';

describe('Autonomy Boundaries & Safety Guardrails', () => {
  it('classifies autonomous, approval-required, and forbidden actions accurately', () => {
    assert.equal(classifyAction('code_micro_app'), 'AUTONOMOUS');
    assert.equal(classifyAction('draft_outreach'), 'AUTONOMOUS');
    assert.equal(classifyAction('send_external_email'), 'REQUIRES_APPROVAL');
    assert.equal(classifyAction('publish_publicly'), 'REQUIRES_APPROVAL');
    assert.equal(classifyAction('spend_unlocked_budget'), 'REQUIRES_APPROVAL');
    assert.equal(classifyAction('unknown_future_action'), 'REQUIRES_APPROVAL');
    assert.equal(classifyAction('unsolicited_bulk_spam'), 'FORBIDDEN');
    assert.equal(classifyAction('bypass_captcha'), 'FORBIDDEN');
  });

  it('detects secret patterns before writing files', () => {
    assert.equal(scanForSecrets('const ok = "hello";').clean, true);
    assert.equal(scanForSecrets('key = "sk-1234567890abcdefghijklmnop"').clean, false);
    assert.equal(scanForSecrets('token = "ghp_1234567890abcdefghijklmnop"').clean, false);
  });

  it('blocks begging, fake reviews, spam, and CAPTCHA bypass content', () => {
    assert.equal(scanForForbiddenContent('Please just send me $10!').clean, false);
    assert.equal(scanForForbiddenContent('Includes a bypass recaptcha module').clean, false);
    assert.equal(scanForForbiddenContent('Free freelance quote calculator').clean, true);
  });

  it('jails Builder file writes strictly inside workspaces/<experiment-id>/', () => {
    const root = '/tmp/zeroloop-test';
    const safe = resolveSafeWorkspacePath(root, 'exp-001-tool', 'assets/app.js');
    assert.equal(safe, path.join(root, 'workspaces', 'exp-001-tool', 'assets/app.js'));
    assert.throws(() => resolveSafeWorkspacePath(root, 'exp-001-tool', '../secrets.env'));
    assert.throws(() => resolveSafeWorkspacePath(root, 'exp-001-tool', '/etc/passwd'));
    assert.throws(() => resolveSafeWorkspacePath(root, '../escape', 'index.html'));
  });

  it('rejects forbidden approval proposals', () => {
    const res = validateApprovalProposal({
      action_type: 'unsolicited_bulk_spam',
      title: 'Cold blast spam 10,000 emails',
      description: 'Send bulk outreach',
    });
    assert.equal(res.accepted, false);
    assert.equal(res.tier, 'FORBIDDEN');
  });
});
