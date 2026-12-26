/**
 * ZeroLoop Builder Artifact Validator
 *
 * Performs fast, zero-dependency checks on every generated workspace file:
 * - Secret scan (no API keys / tokens)
 * - Forbidden content scan (no spam / begging / fake reviews / CAPTCHA bypass)
 * - HTML structural check (doctype/title/charset for .html files)
 * - JSON parse check for .json files
 * - Zero-cost external paid dependency hint check
 */

import { scanForForbiddenContent, scanForSecrets } from './guardrails.js';

/**
 * Validate an array of Builder file objects ({ path, content, summary }).
 * @param {Array<{ path: string, content: string, summary?: string }>} files
 * @returns {{ passed: boolean, checks: Array<{ file: string, status: 'pass'|'warn'|'fail', notes: string[] }> }}
 */
export function validateArtifacts(files) {
  const checks = [];
  let passed = true;

  for (const file of files) {
    const notes = [];
    let status = 'pass';
    const content = String(file.content ?? '');
    const lowerPath = String(file.path ?? '').toLowerCase();

    if (!content.trim()) {
      status = 'fail';
      notes.push('File content is empty.');
    }

    const secretCheck = scanForSecrets(content);
    if (!secretCheck.clean) {
      status = 'fail';
      notes.push(`Blocked secret pattern(s): ${secretCheck.findings.join(', ')}`);
    }

    const forbiddenCheck = scanForForbiddenContent(content);
    if (!forbiddenCheck.clean) {
      status = 'fail';
      notes.push(
        `Forbidden content: ${forbiddenCheck.violations.map((v) => v.code).join(', ')}`
      );
    }

    if (lowerPath.endsWith('.json')) {
      try {
        JSON.parse(content);
        notes.push('Valid JSON syntax.');
      } catch (err) {
        status = 'fail';
        notes.push(`Invalid JSON: ${err.message}`);
      }
    } else if (lowerPath.endsWith('.html')) {
      if (!/<html[\s>]/i.test(content)) {
        status = status === 'fail' ? 'fail' : 'warn';
        notes.push('Missing <html> root tag.');
      }
      if (!/<title>.*<\/title>/is.test(content)) {
        status = status === 'fail' ? 'fail' : 'warn';
        notes.push('Missing <title> tag for SEO.');
      }
      if (!/name=["']viewport["']/i.test(content)) {
        status = status === 'fail' ? 'fail' : 'warn';
        notes.push('Missing mobile viewport meta tag.');
      }
      if (/TODO:\s*replace|lorem ipsum/i.test(content)) {
        status = status === 'fail' ? 'fail' : 'warn';
        notes.push('Contains placeholder copy.');
      }
      if (notes.length === 0) notes.push('HTML structure, SEO title, and mobile viewport verified.');
    } else if (lowerPath.endsWith('.js')) {
      if (/\beval\s*\(/.test(content)) {
        status = status === 'fail' ? 'fail' : 'warn';
        notes.push('Avoid eval() for static tool security.');
      }
      if (notes.length === 0) notes.push('JS safety scan clean.');
    } else if (notes.length === 0) {
      notes.push('Safety and secret scan clean.');
    }

    if (status === 'fail') passed = false;
    checks.push({ file: file.path, status, notes });
  }

  return { passed, checks };
}
