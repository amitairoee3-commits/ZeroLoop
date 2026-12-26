#!/usr/bin/env node
/**
 * ZeroLoop Static Dashboard Build Script
 *
 * Bundles dashboard/, state/, and workspaces/ into dist/ for zero-cost static hosting
 * on GitHub Pages, Vercel, Cloudflare Pages, or any static file server.
 * Validates all JSON state files and checks for accidentally leaked secrets.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanForSecrets } from '../runner/guardrails.js';
import { rebuildArtifactsIndex } from '../runner/state.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const DASHBOARD = path.join(ROOT, 'dashboard');
const STATE = path.join(ROOT, 'state');
const WORKSPACES = path.join(ROOT, 'workspaces');

async function copyDir(src, dest) {
  await fs.mkdir(dest, { recursive: true });
  let entries = [];
  try {
    entries = await fs.readdir(src, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') return;
    throw err;
  }

  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.name !== '.nojekyll') continue;
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDir(s, d);
    } else if (entry.isFile()) {
      await fs.copyFile(s, d);
    }
  }
}

async function validateStateJson(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const full = path.join(dir, entry.name);
    const text = await fs.readFile(full, 'utf8');

    const secretCheck = scanForSecrets(text);
    if (!secretCheck.clean) {
      throw new Error(`Secret pattern detected in state/${entry.name}: ${secretCheck.findings.join(', ')}`);
    }

    if (entry.name.endsWith('.json')) {
      JSON.parse(text);
    } else if (entry.name.endsWith('.jsonl')) {
      for (const [idx, line] of text.split('\n').entries()) {
        if (!line.trim()) continue;
        try {
          JSON.parse(line);
        } catch (err) {
          throw new Error(`Invalid JSONL in state/${entry.name} line ${idx + 1}: ${err.message}`);
        }
      }
    }
  }
}

async function build() {
  const index = await rebuildArtifactsIndex(ROOT);
  await validateStateJson(STATE);

  await fs.rm(DIST, { recursive: true, force: true });
  await fs.mkdir(DIST, { recursive: true });

  await copyDir(DASHBOARD, DIST);
  await copyDir(STATE, path.join(DIST, 'state'));
  await copyDir(WORKSPACES, path.join(DIST, 'workspaces'));

  // Disable Jekyll processing on GitHub Pages
  await fs.writeFile(path.join(DIST, '.nojekyll'), '', 'utf8');

  const html = await fs.readFile(path.join(DIST, 'index.html'), 'utf8');
  if (!html.includes('ZeroLoop') || !html.includes('app.js')) {
    throw new Error('Dashboard index.html validation failed.');
  }

  console.log(
    `[build] Built dist/ cleanly (${index.workspace_count} workspace(s), ${index.total_files} artifact file(s)).`
  );
}

build().catch((err) => {
  console.error(`[build] FAILED: ${err.message}`);
  process.exit(1);
});
