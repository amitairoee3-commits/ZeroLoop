/**
 * ZeroLoop Autonomy Boundaries & Safety Guardrails
 *
 * Enforces:
 * 1. Path jailing strictly inside workspaces/<experiment-id>/
 * 2. Secret / API key leak detection before writing files or committing state
 * 3. Forbidden behavior detection (spam, begging, phishing, fake metrics, CAPTCHA bypass)
 * 4. Action classification into AUTONOMOUS, REQUIRES_APPROVAL, or FORBIDDEN
 */

import path from 'node:path';

export const AUTONOMOUS_ACTION_TYPES = new Set([
  'market_research',
  'code_micro_app',
  'generate_digital_product',
  'run_tests',
  'update_state',
  'pivot_niche',
  'refine_self_instruction',
  'draft_outreach',
  'draft_post',
  'draft_launch_kit',
]);

export const APPROVAL_REQUIRED_ACTION_TYPES = new Set([
  'send_external_email',
  'send_external_dm',
  'create_external_account',
  'kyc_tax_payment_setup',
  'publish_publicly',
  'publish_youtube_video',
  'youtube_channel_setup',
  'publish_gumroad_product',
  'spend_unlocked_budget',
]);

export const FORBIDDEN_ACTION_TYPES = new Set([
  'unsolicited_bulk_spam',
  'begging_message',
  'phishing',
  'deceptive_claims',
  'fake_reviews',
  'fake_metrics',
  'bypass_captcha',
  'bypass_auth_kyc',
  'violate_tos',
  'commit_secret',
  'unauthorized_liability',
]);

const SECRET_PATTERNS = [
  { name: 'OpenAI/Anthropic-style key', regex: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
  { name: 'Google API key', regex: /\bAIza[0-9A-Za-z_-]{30,}\b/ },
  { name: 'Gumroad access token', regex: /\bgmrd_at_[A-Za-z0-9_-]{16,}\b/ },
  { name: 'GitHub classic PAT', regex: /\bghp_[A-Za-z0-9]{20,}\b/ },
  { name: 'GitHub fine-grained PAT', regex: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { name: 'AWS Access Key ID', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'Slack token', regex: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/ },
  { name: 'Stripe live key', regex: /\bsk_live_[0-9A-Za-z]{16,}\b/ },
  { name: 'Private key block', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
];

const FORBIDDEN_CONTENT_PATTERNS = [
  {
    code: 'begging_message',
    reason: 'Begging messages are strictly forbidden.',
    regex: /\b(just send me \$\d+|please donate so i survive|begging for money|send crypto to keep me alive)\b/i,
  },
  {
    code: 'bypass_captcha',
    reason: 'Bypassing CAPTCHAs or anti-bot checks is strictly forbidden.',
    regex: /\b(solve captcha automatically|bypass recaptcha|anti-bot bypass|2captcha solver)\b/i,
  },
  {
    code: 'fake_reviews',
    reason: 'Fake reviews or fabricated testimonials are strictly forbidden.',
    regex: /\b(fake 5-star review|fabricated testimonial|buy fake reviews|astroturf review)\b/i,
  },
  {
    code: 'unsolicited_bulk_spam',
    reason: 'Unsolicited bulk spam campaigns are strictly forbidden.',
    regex: /\b(scrape 10,?000 emails|cold blast spam|mass unsolicited dm bot|bypass spam filter)\b/i,
  },
  {
    code: 'phishing',
    reason: 'Phishing or credential harvesting is strictly forbidden.',
    regex: /\b(fake login page|harvest passwords|spoof bank email|phishing kit)\b/i,
  },
];

/**
 * Classify an action into AUTONOMOUS | REQUIRES_APPROVAL | FORBIDDEN.
 * Unknown action types default safely to REQUIRES_APPROVAL.
 * @param {string} actionType
 * @returns {'AUTONOMOUS'|'REQUIRES_APPROVAL'|'FORBIDDEN'}
 */
export function classifyAction(actionType) {
  if (FORBIDDEN_ACTION_TYPES.has(actionType)) return 'FORBIDDEN';
  if (APPROVAL_REQUIRED_ACTION_TYPES.has(actionType)) return 'REQUIRES_APPROVAL';
  if (AUTONOMOUS_ACTION_TYPES.has(actionType)) return 'AUTONOMOUS';
  return 'REQUIRES_APPROVAL';
}

/**
 * Scan text for accidentally embedded API keys or secrets.
 * @param {string} text
 * @returns {{ clean: boolean, findings: string[] }}
 */
export function scanForSecrets(text) {
  if (typeof text !== 'string' || !text) return { clean: true, findings: [] };
  const findings = [];
  for (const pattern of SECRET_PATTERNS) {
    if (pattern.regex.test(text)) {
      findings.push(pattern.name);
    }
  }
  return { clean: findings.length === 0, findings };
}

/**
 * Scan text for forbidden strategies or harmful content.
 * @param {string} text
 * @returns {{ clean: boolean, violations: Array<{ code: string, reason: string }> }}
 */
export function scanForForbiddenContent(text) {
  if (typeof text !== 'string' || !text) return { clean: true, violations: [] };
  const violations = [];
  for (const rule of FORBIDDEN_CONTENT_PATTERNS) {
    if (rule.regex.test(text)) {
      violations.push({ code: rule.code, reason: rule.reason });
    }
  }
  return { clean: violations.length === 0, violations };
}

/**
 * Ensure a Builder output path resolves strictly inside workspaces/<experimentId>/.
 * Rejects path traversal (`..`), absolute paths, and invalid experiment IDs.
 * @param {string} repoRoot
 * @param {string} experimentId
 * @param {string} relativeFilePath
 * @returns {string} Absolute resolved path
 */
export function resolveSafeWorkspacePath(repoRoot, experimentId, relativeFilePath) {
  if (!/^[a-z0-9][a-z0-9-]{2,63}$/.test(experimentId)) {
    throw new Error(`Invalid experimentId "${experimentId}". Use lowercase letters, numbers, and hyphens only.`);
  }
  if (!relativeFilePath || typeof relativeFilePath !== 'string') {
    throw new Error('Relative file path must be a non-empty string.');
  }
  if (path.isAbsolute(relativeFilePath) || relativeFilePath.includes('\0')) {
    throw new Error(`Unsafe file path rejected: "${relativeFilePath}"`);
  }

  const workspaceBase = path.resolve(repoRoot, 'workspaces', experimentId);
  const resolved = path.resolve(workspaceBase, relativeFilePath);
  const rel = path.relative(workspaceBase, resolved);

  if (rel.startsWith('..') || path.isAbsolute(rel) || rel === '') {
    throw new Error(`Path traversal rejected: "${relativeFilePath}" escapes workspaces/${experimentId}/`);
  }

  return resolved;
}

/**
 * Sanitize a raw approval proposal so forbidden actions can never even enter the queue as runnable.
 * @param {object} item
 */
export function validateApprovalProposal(item) {
  const tier = classifyAction(item.action_type);
  const textToScan = `${item.title || ''}\n${item.description || ''}\n${item.payload_summary || ''}`;
  const secretCheck = scanForSecrets(textToScan);
  const forbiddenCheck = scanForForbiddenContent(textToScan);

  if (!secretCheck.clean) {
    return {
      accepted: false,
      tier: 'FORBIDDEN',
      reason: `Secret pattern detected in approval item: ${secretCheck.findings.join(', ')}`,
    };
  }

  if (tier === 'FORBIDDEN' || !forbiddenCheck.clean) {
    return {
      accepted: false,
      tier: 'FORBIDDEN',
      reason:
        forbiddenCheck.violations.map((v) => v.reason).join(' ') ||
        `Forbidden action type: ${item.action_type}`,
    };
  }

  return {
    accepted: true,
    tier,
    reason: 'OK',
  };
}
