/**
 * ZeroLoop Flat-File State Manager
 *
 * Manages all persistent state under /state/ with zero database dependencies:
 * - config.json
 * - ledger.json
 * - experiments.json
 * - metrics.json
 * - memory.md
 * - next_instruction.md
 * - approval_queue.json
 * - self_dialogue.jsonl (append-only)
 * - artifacts_index.json (auto-generated for static dashboard browsing)
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { createInitialPlaybooks, createInitialSkillsIndex } from './evolver.js';
import { createInitialHypotheses } from './hypotheses.js';
import { createInitialLedger } from './ledger.js';
import { createInitialTracks } from './pivot.js';
import { createDefaultPluginsState } from './plugins.js';
import {
  createInitialGraveyard,
  createInitialSoul,
  createInitialVitality,
} from './vitality.js';

export const STATE_FILES = Object.freeze({
  config: 'config.json',
  ledger: 'ledger.json',
  experiments: 'experiments.json',
  metrics: 'metrics.json',
  memory: 'memory.md',
  nextInstruction: 'next_instruction.md',
  approvalQueue: 'approval_queue.json',
  selfDialogue: 'self_dialogue.jsonl',
  artifactsIndex: 'artifacts_index.json',
  chat: 'chat.jsonl',
  bots: 'bots.json',
  plugins: 'plugins.json',
  learnings: 'learnings.json',
  knowledge: 'knowledge.md',
  vitality: 'vitality.json',
  graveyard: 'graveyard.json',
  playbooks: 'playbooks.json',
  skillsIndex: 'skills_index.json',
  soul: 'SOUL.md',
  hypotheses: 'hypotheses.json',
  wake: 'wake.json',
  storeSnapshot: 'store_snapshot.json',
  liveTrace: 'live_trace.json',
  trends: 'trends.json',
  tracks: 'tracks.json',
});

export function createDefaultWake() {
  return { requested_at: null, reason: '' };
}

export function createDefaultTrends() {
  return {
    schema_version: 1,
    updated_at: null,
    sources_scanned: [],
    trends: [],
  };
}

export function createDefaultStoreSnapshot() {
  return {
    connected: false,
    ok: false,
    provider: 'Gumroad',
    store_name: null,
    store_url: null,
    products: [],
    total_products: 0,
    total_sales_count: 0,
    checked_at: null,
  };
}

export function createDefaultLiveTrace() {
  return {
    status: 'idle',
    cycle_number: 0,
    phase: 'idle',
    actor: 'ZeroLoop',
    detail: 'Standing by for next heartbeat.',
    started_at: null,
    updated_at: new Date().toISOString(),
    steps: [],
  };
}

export function createDefaultLearnings() {
  return {
    schema_version: 1,
    updated_at: new Date().toISOString(),
    entries: [],
  };
}

export function createDefaultKnowledge() {
  return `# ZeroLoop Team Knowledge Base

> Real learnings gathered from live web research (Hacker News, GitHub, Reddit read-only, YouTube when connected).
> Read this before designing anything so the team stops building generic tools.

_(Research begins on the next heartbeat.)_
`;
}

export function createDefaultBots() {
  return {
    schema_version: 1,
    team_huddle_turns: 3,
    updated_at: new Date().toISOString(),
    bots: [
      {
        id: 'zeroloop',
        name: 'ZeroLoop',
        role: 'Lead Builder & Strategist',
        personality: 'Sharp, pragmatic builder focused on shipping working $0 digital tools fast and measuring real traction.',
        color: '#C8A04A',
        api_key_env: 'LLM_API_KEY',
        hp: 100,
        fitness: 82,
        mutations: 0,
        is_lead: true,
        enabled: true,
      },
      {
        id: 'nova',
        name: 'Nova',
        role: 'Growth & Idea Partner',
        personality: 'Creative, candid strategist who brainstorms monetization angles, challenges weak ideas, and suggests smart $0 distribution.',
        color: '#3B82B6',
        api_key_env: 'LLM_API_KEY_2',
        hp: 100,
        fitness: 80,
        mutations: 0,
        is_lead: false,
        enabled: true,
      },
    ],
  };
}

export function createDefaultConfig() {
  return {
    schema_version: 1,
    project_name: 'ZeroLoop',
    paused: false,
    cycle_interval_minutes: 15,
    cycle_interval_hours: 0.25,
    max_daily_cycles: 96,
    max_stalled_cycles: 5,
    starting_capital_usd: 0,
    manual_directive: '',
    llm: {
      provider_env: 'LLM_PROVIDER',
      default_provider: 'gemini',
      dry_run_default: true,
    },
    updated_at: new Date().toISOString(),
  };
}

export function createDefaultExperiments() {
  return {
    schema_version: 1,
    active_experiment_id: null,
    updated_at: new Date().toISOString(),
    experiments: [],
  };
}

export function createDefaultMetrics() {
  return {
    schema_version: 1,
    total_cycles: 0,
    cycles_today: 0,
    last_cycle_date: null,
    total_pivots: 0,
    verified_clicks: 0,
    verified_signups: 0,
    verified_revenue_usd: 0,
    note: 'Real verified metrics only. ZeroLoop never fabricates clicks, signups, or revenue.',
    updated_at: new Date().toISOString(),
    by_experiment: {},
  };
}

export function createDefaultApprovalQueue() {
  return {
    schema_version: 1,
    updated_at: new Date().toISOString(),
    items: [],
  };
}

export function createDefaultMemory() {
  return `# ZeroLoop Memory & Learnings

> Condensed operational memory persisted across autonomous heartbeats.
> Keep this factual, zero-cost compliant, and free of unverified claims.

## Hard Constraints
- Starting capital is strictly **$0.00**.
- Unlocked budget = \`max(0, verified_revenue_usd - spent_usd - pending_spend_usd)\`.
- Never spend or commit to external liabilities without unlocked funds + explicit human approval.
- Never fabricate clicks, revenue, reviews, or metrics.

## Learnings Log
- _(No cycles completed yet. First heartbeat will seed an initial zero-cost digital experiment.)_

## Killed / Pivoted Niches
- _(None yet.)_
`;
}

export function createDefaultNextInstruction() {
  return `Start Cycle 1 from a strict $0.00 budget.

1. Evaluate 3 legitimate zero-cost digital revenue experiments (static micro web utilities, SEO calculator tools, or free-to-paid template kits).
2. Select the highest-leverage experiment with fast time-to-value, clear buyer utility, zero hosting cost, and zero legal/spam risk.
3. Build a real, usable, mobile-first standalone tool inside \`workspaces/<experiment-id>/\` plus a concise README and unsent value-first outreach drafts.
4. Queue any external publishing or account/payment setup steps inside \`state/approval_queue.json\` for one-tap human approval.
5. Critique buyer utility, zero-cost compliance, and anti-spam safety honestly, then write the exact instruction for Cycle 2.
`;
}

async function readJsonSafe(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw new Error(`Failed reading JSON ${filePath}: ${err.message}`);
  }
}

async function readTextSafe(filePath, fallback) {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
}

export async function ensureStateDir(repoRoot) {
  const stateDir = path.join(repoRoot, 'state');
  const workspacesDir = path.join(repoRoot, 'workspaces');
  await fs.mkdir(stateDir, { recursive: true });
  await fs.mkdir(workspacesDir, { recursive: true });
  return { stateDir, workspacesDir };
}

export async function writeJsonAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  await fs.writeFile(tmpPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  await fs.rename(tmpPath, filePath);
}

export async function writeTextAtomic(filePath, content) {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  await fs.writeFile(tmpPath, content, 'utf8');
  await fs.rename(tmpPath, filePath);
}

/**
 * Initialize missing state files without overwriting existing data.
 */
export async function initStateIfMissing(repoRoot) {
  const { stateDir } = await ensureStateDir(repoRoot);

  const jsonSeeds = [
    [STATE_FILES.config, createDefaultConfig()],
    [STATE_FILES.ledger, createInitialLedger()],
    [STATE_FILES.experiments, createDefaultExperiments()],
    [STATE_FILES.metrics, createDefaultMetrics()],
    [STATE_FILES.approvalQueue, createDefaultApprovalQueue()],
    [STATE_FILES.bots, createDefaultBots()],
    [STATE_FILES.plugins, createDefaultPluginsState()],
    [STATE_FILES.learnings, createDefaultLearnings()],
    [STATE_FILES.vitality, createInitialVitality()],
    [STATE_FILES.graveyard, createInitialGraveyard()],
    [STATE_FILES.playbooks, createInitialPlaybooks()],
    [STATE_FILES.skillsIndex, createInitialSkillsIndex()],
    [STATE_FILES.hypotheses, createInitialHypotheses()],
    [STATE_FILES.wake, createDefaultWake()],
    [STATE_FILES.storeSnapshot, createDefaultStoreSnapshot()],
    [STATE_FILES.liveTrace, createDefaultLiveTrace()],
    [STATE_FILES.trends, createDefaultTrends()],
    [STATE_FILES.tracks, createInitialTracks()],
  ];

  for (const [filename, value] of jsonSeeds) {
    const target = path.join(stateDir, filename);
    try {
      await fs.access(target);
    } catch {
      await writeJsonAtomic(target, value);
    }
  }

  const textSeeds = [
    [STATE_FILES.memory, createDefaultMemory()],
    [STATE_FILES.nextInstruction, createDefaultNextInstruction()],
    [STATE_FILES.selfDialogue, ''],
    [STATE_FILES.chat, ''],
    [STATE_FILES.knowledge, createDefaultKnowledge()],
    [STATE_FILES.soul, createInitialSoul()],
  ];

  for (const [filename, value] of textSeeds) {
    const target = path.join(stateDir, filename);
    try {
      await fs.access(target);
    } catch {
      await writeTextAtomic(target, value);
    }
  }
}

export async function loadAllState(repoRoot) {
  await initStateIfMissing(repoRoot);
  const stateDir = path.join(repoRoot, 'state');

  const [
    config,
    ledger,
    experiments,
    metrics,
    approvalQueue,
    bots,
    plugins,
    learnings,
    vitality,
    graveyard,
    playbooks,
    skillsIndex,
    hypotheses,
    storeSnapshot,
    liveTrace,
    trends,
    tracks,
    memory,
    knowledge,
    soul,
    nextInstruction,
    dialogueRaw,
  ] = await Promise.all([
    readJsonSafe(path.join(stateDir, STATE_FILES.config), createDefaultConfig()),
    readJsonSafe(path.join(stateDir, STATE_FILES.ledger), createInitialLedger()),
    readJsonSafe(path.join(stateDir, STATE_FILES.experiments), createDefaultExperiments()),
    readJsonSafe(path.join(stateDir, STATE_FILES.metrics), createDefaultMetrics()),
    readJsonSafe(path.join(stateDir, STATE_FILES.approvalQueue), createDefaultApprovalQueue()),
    readJsonSafe(path.join(stateDir, STATE_FILES.bots), createDefaultBots()),
    readJsonSafe(path.join(stateDir, STATE_FILES.plugins), createDefaultPluginsState()),
    readJsonSafe(path.join(stateDir, STATE_FILES.learnings), createDefaultLearnings()),
    readJsonSafe(path.join(stateDir, STATE_FILES.vitality), createInitialVitality()),
    readJsonSafe(path.join(stateDir, STATE_FILES.graveyard), createInitialGraveyard()),
    readJsonSafe(path.join(stateDir, STATE_FILES.playbooks), createInitialPlaybooks()),
    readJsonSafe(path.join(stateDir, STATE_FILES.skillsIndex), createInitialSkillsIndex()),
    readJsonSafe(path.join(stateDir, STATE_FILES.hypotheses), createInitialHypotheses()),
    readJsonSafe(path.join(stateDir, STATE_FILES.storeSnapshot), createDefaultStoreSnapshot()),
    readJsonSafe(path.join(stateDir, STATE_FILES.liveTrace), createDefaultLiveTrace()),
    readJsonSafe(path.join(stateDir, STATE_FILES.trends), createDefaultTrends()),
    readJsonSafe(path.join(stateDir, STATE_FILES.tracks), createInitialTracks()),
    readTextSafe(path.join(stateDir, STATE_FILES.memory), createDefaultMemory()),
    readTextSafe(path.join(stateDir, STATE_FILES.knowledge), createDefaultKnowledge()),
    readTextSafe(path.join(stateDir, STATE_FILES.soul), createInitialSoul()),
    readTextSafe(path.join(stateDir, STATE_FILES.nextInstruction), createDefaultNextInstruction()),
    readTextSafe(path.join(stateDir, STATE_FILES.selfDialogue), ''),
  ]);

  const dialogue = dialogueRaw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line));

  return {
    config,
    ledger,
    experiments,
    metrics,
    approvalQueue,
    bots,
    plugins,
    learnings,
    vitality,
    graveyard,
    playbooks,
    skillsIndex,
    hypotheses,
    storeSnapshot,
    liveTrace,
    trends,
    tracks,
    memory,
    knowledge,
    soul,
    nextInstruction,
    dialogue,
  };
}

export async function appendDialogueEntry(repoRoot, entry) {
  const target = path.join(repoRoot, 'state', STATE_FILES.selfDialogue);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.appendFile(target, `${JSON.stringify(entry)}\n`, 'utf8');
}

export async function loadChatMessages(repoRoot) {
  const target = path.join(repoRoot, 'state', STATE_FILES.chat);
  const raw = await readTextSafe(target, '');
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

export async function appendChatMessage(repoRoot, message) {
  const target = path.join(repoRoot, 'state', STATE_FILES.chat);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.appendFile(target, `${JSON.stringify(message)}\n`, 'utf8');
}

async function listFilesRecursive(dirPath, rootDir) {
  const out = [];
  let entries = [];
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') return out;
    throw err;
  }

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      const nested = await listFilesRecursive(full, rootDir);
      out.push(...nested);
    } else if (entry.isFile()) {
      const stat = await fs.stat(full);
      const rel = path.relative(rootDir, full).replace(/\\/g, '/');
      out.push({ full, rel, size: stat.size, mtime: stat.mtime.toISOString() });
    }
  }
  return out;
}

function summarizeFileType(relPath) {
  const ext = path.extname(relPath).toLowerCase();
  if (ext === '.html') return 'web-app';
  if (ext === '.css') return 'stylesheet';
  if (ext === '.js' || ext === '.mjs') return 'script';
  if (ext === '.md') return 'document';
  if (ext === '.json') return 'data';
  return 'asset';
}

function extractShortSummary(relPath, content) {
  if (relPath.endsWith('.html')) {
    const titleMatch = content.match(/<title>([^<]+)<\/title>/i);
    const descMatch = content.match(/name=["']description["']\s+content=["']([^"']+)["']/i);
    if (descMatch) return descMatch[1].trim();
    if (titleMatch) return `Interactive HTML micro-tool: ${titleMatch[1].trim()}`;
    return 'Deployable HTML web utility';
  }
  const lines = content
    .split('\n')
    .map((l) => l.trim().replace(/^#+\s*/, '').replace(/^\/\*\*?\s*/, '').replace(/^\*\s?/, ''))
    .filter((l) => l && !l.startsWith('<!--') && !l.startsWith('*/') && l !== '<!DOCTYPE html>');
  return (lines[0] || 'Generated workspace artifact').slice(0, 140);
}

/**
 * Rebuild state/artifacts_index.json from workspaces/ for fast static dashboard browsing.
 */
export async function rebuildArtifactsIndex(repoRoot) {
  const { stateDir, workspacesDir } = await ensureStateDir(repoRoot);
  const experiments = await readJsonSafe(
    path.join(stateDir, STATE_FILES.experiments),
    createDefaultExperiments()
  );

  let expDirs = [];
  try {
    expDirs = (await fs.readdir(workspacesDir, { withFileTypes: true }))
      .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
      .map((d) => d.name)
      .sort();
  } catch {
    expDirs = [];
  }

  const workspaces = [];
  for (const expId of expDirs) {
    const dir = path.join(workspacesDir, expId);
    const rawFiles = await listFilesRecursive(dir, dir);
    rawFiles.sort((a, b) => a.rel.localeCompare(b.rel));

    const files = [];
    for (const f of rawFiles) {
      let summary = 'Generated artifact';
      try {
        if (f.size < 250_000) {
          const text = await fs.readFile(f.full, 'utf8');
          summary = extractShortSummary(f.rel, text);
        }
      } catch {
        summary = 'Binary asset';
      }
      files.push({
        name: f.rel,
        path: `workspaces/${expId}/${f.rel}`,
        type: summarizeFileType(f.rel),
        size_bytes: f.size,
        updated_at: f.mtime,
        summary,
        previewable: f.rel.endsWith('.html'),
      });
    }

    const expMeta = experiments.experiments.find((e) => e.id === expId);
    workspaces.push({
      experiment_id: expId,
      title: expMeta?.title || expId,
      niche: expMeta?.niche || 'Unregistered workspace',
      status: expMeta?.status || 'active',
      entry_url: files.find((f) => f.name === 'index.html')?.path || null,
      file_count: files.length,
      total_bytes: files.reduce((sum, f) => sum + f.size_bytes, 0),
      files,
    });
  }

  const index = {
    schema_version: 1,
    generated_at: new Date().toISOString(),
    workspace_count: workspaces.length,
    total_files: workspaces.reduce((sum, w) => sum + w.file_count, 0),
    workspaces,
  };

  await writeJsonAtomic(path.join(stateDir, STATE_FILES.artifactsIndex), index);
  return index;
}
