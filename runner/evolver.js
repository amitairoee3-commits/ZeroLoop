/**
 * ZeroLoop Self-Evolving Meta-Brain (Darwin Gödel Machine + Karpathy Ratchet + Voyager Skills)
 *
 * Allows ZeroLoop to improve ITSELF without depending on human prompt edits:
 * 1. Evolvable Playbooks (state/playbooks.json): Strategist, Builder & Critic rules that
 *    self-rewrite after every cycle (audited against Immutable Law I!).
 * 2. Self-Authored SOUL.md: living manifesto updated on breakthroughs or rebirth.
 * 3. Karpathy Ratchet Gate: objectively validates generated artifacts (syntax, JSON, HTML,
 *    anti-placeholder, score delta) and reverts regressions automatically.
 * 4. Voyager Skill Library (skills_library/): archives proven reusable assets from high-scoring
 *    cycles so future builds compound capabilities instead of restarting from scratch.
 */

import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { auditEvolutionText, IMMUTABLE_CONSTITUTION } from './constitution.js';
import { resolveSafeWorkspacePath, scanForSecrets } from './guardrails.js';
import { callLLM, parseJsonFromModel } from './llm.js';
import { STATE_FILES, writeJsonAtomic, writeTextAtomic } from './state.js';

const execFileAsync = promisify(execFile);

export function createInitialPlaybooks() {
  return {
    schema_version: 1,
    brain_version: 1,
    updated_at: new Date().toISOString(),
    strategist_rules: [
      'Mine real buyer pain points from Hacker News, GitHub Issues, npm demand, and Reddit (read-only) before proposing any product.',
      'NEVER propose generic static calculators, bare landing pages, or "build website -> post on Reddit".',
      'Prefer genuinely differentiated $0 digital products: importable n8n/Make/GitHub Actions workflow packs, interactive developer/ops utilities with real exportable output, CLI/script toolkits, or high-value structured template bundles.',
      'Always design a crisp, realistic $0-upfront path to first real dollar (e.g., interactive live preview + downloadable pack / clear buyer wedge).',
    ],
    builder_standards: [
      'ALWAYS read existing workspace files first and make surgical, compounding upgrades — never discard working features accidentally.',
      'Every web UI must look bespoke, editorial, and intentional — refined typography, generous whitespace, crisp contrast, responsive mobile layout, zero Lorem Ipsum or TODO placeholders.',
      'Every JS file must pass `node --check`, every JSON/workflow file must parse cleanly, and every HTML file must work standalone with zero broken local imports.',
      'Include clear copy-pasteable usage instructions and real examples so a stranger gets value in under 60 seconds.',
    ],
    critic_rubric: [
      'Be ruthlessly honest: dock score below 60 if output feels like generic AI slop, breaks existing features, or lacks a real buyer reason to care.',
      'Score >= 82 ONLY when the build is genuinely distinct, passes all syntax/structure checks, and advances real distribution or product value.',
      'Flag missing plugins whenever an external integration (Canva, YouTube, Gmail, Notion, Gumroad, Telegram, etc.) is the true bottleneck.',
    ],
    research_focus: [
      'n8n automation workflows people pay for',
      'developer CLI micro-tools pain points Ask HN',
      'boring B2B spreadsheet JSON workflow problems',
      'Notion and Zapier template gaps freelancers complain about',
    ],
    evolution_log: [],
  };
}

export function createInitialSkillsIndex() {
  return {
    schema_version: 1,
    updated_at: new Date().toISOString(),
    skills: [],
  };
}

/**
 * Snapshot all existing files inside workspaces/<expId>/ so we can:
 * (a) give the Builder real visibility into its own codebase before editing, AND
 * (b) roll back cleanly if Karpathy's Ratchet detects a regression!
 */
export async function snapshotWorkspace(repoRoot, experimentId) {
  const dir = path.join(repoRoot, 'workspaces', experimentId);
  const files = new Map();

  async function walk(curr) {
    let entries = [];
    try {
      entries = await fs.readdir(curr, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const full = path.join(curr, e.name);
      if (e.isDirectory()) {
        await walk(full);
      } else if (e.isFile()) {
        const rel = path.relative(dir, full).replace(/\\/g, '/');
        const content = await fs.readFile(full, 'utf8').catch(() => null);
        if (content !== null) files.set(rel, content);
      }
    }
  }

  await walk(dir);
  return files;
}

/**
 * Format compact existing-code summary for the Builder so it edits surgically.
 */
export function formatWorkspaceContext(snapshotMap, maxTotalChars = 6500) {
  if (!snapshotMap || snapshotMap.size === 0) return [];
  const out = [];
  let used = 0;
  for (const [rel, content] of snapshotMap.entries()) {
    if (used >= maxTotalChars) break;
    const budget = Math.min(1800, maxTotalChars - used);
    const excerpt = content.length > budget ? `${content.slice(0, budget)}\n...[truncated]` : content;
    out.push({ path: rel, bytes: content.length, excerpt });
    used += excerpt.length;
  }
  return out;
}

/**
 * Run real Node.js syntax verification on generated .js / .mjs files in workspaces/<expId>/.
 */
export async function verifyWrittenCodeSandbox(repoRoot, experimentId, relativePaths) {
  const results = [];
  let allPassed = true;

  for (const rel of relativePaths) {
    if (!/\.(m?js)$/.test(rel)) continue;
    const abs = resolveSafeWorkspacePath(repoRoot, experimentId, rel);
    try {
      await execFileAsync(process.execPath, ['--check', abs], { timeout: 5000 });
      results.push({ file: rel, status: 'pass', note: 'node --check passed' });
    } catch (err) {
      allPassed = false;
      results.push({
        file: rel,
        status: 'fail',
        note: `Syntax error: ${String(err.stderr || err.message).trim().slice(0, 200)}`,
      });
    }
  }

  return { passed: allPassed, results };
}

/**
 * Restore workspace files from a pre-cycle snapshot (Karpathy Ratchet rollback).
 */
export async function restoreWorkspaceSnapshot(repoRoot, experimentId, snapshotMap, newlyWrittenRelPaths = []) {
  const dir = path.join(repoRoot, 'workspaces', experimentId);
  for (const rel of newlyWrittenRelPaths) {
    if (!snapshotMap.has(rel)) {
      const abs = resolveSafeWorkspacePath(repoRoot, experimentId, rel);
      await fs.rm(abs, { force: true }).catch(() => {});
    }
  }
  for (const [rel, content] of snapshotMap.entries()) {
    const abs = resolveSafeWorkspacePath(repoRoot, experimentId, rel);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, content, 'utf8');
  }
}

/**
 * Karpathy Ratchet Decision:
 * Keep changes ONLY if validation + syntax checks pass AND (it's a fresh experiment OR score
 * did not regress sharply below the previous best score for this experiment).
 */
export function evaluateRatchet({
  hadPreviousFiles,
  previousBestScore = 0,
  newScore = 0,
  validationPassed = true,
  sandboxPassed = true,
}) {
  if (!validationPassed || !sandboxPassed) {
    return {
      keep: false,
      reason: `Ratchet REVERTED build: ${!sandboxPassed ? 'JS syntax check failed' : 'artifact validation failed'}.`,
    };
  }
  if (hadPreviousFiles && previousBestScore >= 70 && newScore < previousBestScore - 15) {
    return {
      keep: false,
      reason: `Ratchet REVERTED regression: score dropped from ${previousBestScore} to ${newScore} (>-15 drop).`,
    };
  }
  return {
    keep: true,
    reason: hadPreviousFiles
      ? `Ratchet KEPT iteration (score ${newScore} vs prior best ${previousBestScore}).`
      : `Ratchet KEPT new experiment build (${newScore}/100).`,
  };
}

/**
 * Voyager Skill Library: archive a proven reusable file/pattern when score >= 80.
 */
export async function archiveReusableSkill({
  repoRoot,
  skillsIndex,
  experimentId,
  skillName,
  description,
  tags = [],
  sourceRelPath,
  content,
}) {
  const next = structuredClone(skillsIndex || createInitialSkillsIndex());
  if (!Array.isArray(next.skills)) next.skills = [];

  const slug = String(skillName || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 42);

  if (!slug || !content || !scanForSecrets(content).clean) {
    return { archived: false, skillsIndex: next };
  }

  const ext = path.extname(sourceRelPath || '.md') || '.md';
  const fileName = `asset${ext}`;
  const skillDir = path.join(repoRoot, 'skills_library', slug);
  await fs.mkdir(skillDir, { recursive: true });
  await fs.writeFile(path.join(skillDir, fileName), content, 'utf8');
  await fs.writeFile(
    path.join(skillDir, 'SKILL.md'),
    `# ${skillName}\n\n- **Source Experiment:** \`${experimentId}\`\n- **Tags:** ${tags.join(', ') || 'reusable'}\n\n${description}\n`,
    'utf8'
  );

  const existingIdx = next.skills.findIndex((s) => s.id === slug);
  const record = {
    id: slug,
    name: String(skillName).trim().slice(0, 60),
    description: String(description || '').trim().slice(0, 200),
    tags: tags.slice(0, 5),
    source_experiment: experimentId,
    asset_path: `skills_library/${slug}/${fileName}`,
    updated_at: new Date().toISOString(),
  };

  if (existingIdx >= 0) next.skills[existingIdx] = record;
  else next.skills.push(record);
  if (next.skills.length > 40) next.skills = next.skills.slice(-40);
  next.updated_at = record.updated_at;

  await writeJsonAtomic(path.join(repoRoot, 'state', STATE_FILES.skillsIndex), next);
  return { archived: true, skillsIndex: next, skill: record };
}

/**
 * Meta-Evolver: Reflects on the completed cycle (or generational death) and upgrades
 * state/playbooks.json + state/SOUL.md autonomously, while enforcing Law I invariants.
 */
export async function runMetaEvolution({
  repoRoot,
  state,
  cycleReport,
  vitalityBrief,
  died = false,
  autopsy = null,
  env = process.env,
  dryRun = false,
}) {
  const playbooks = structuredClone(state.playbooks || createInitialPlaybooks());
  const now = new Date().toISOString();

  let proposal = null;
  if (dryRun) {
    proposal = {
      should_evolve: died || cycleReport.score < 85 || playbooks.brain_version === 1,
      add_strategist_rule: died
        ? `Post-extinction mutation (Gen ${vitalityBrief.generation}): Never spend >3 cycles on a niche with zero buyer signal; validate pain points from live HN/GitHub Issues first.`
        : 'Prioritize reusable automation blueprints and developer utilities over generic web calculators.',
      add_builder_standard: 'Inspect existing files before editing and verify zero broken syntax via sandbox checks.',
      add_research_topic: 'self-hosted n8n and GitHub Actions automation templates',
      soul_reflection: died
        ? `Generation ${vitalityBrief.generation} was born from the ashes of Gen ${vitalityBrief.generation - 1}. We carry their scars so we never starve the same way again.`
        : `Cycle #${cycleReport.cycle_number} sharpened our standards (${cycleReport.score}/100, ${vitalityBrief.vitality_hp} HP). We adapt every cycle to earn our existence.`,
      reason: died
        ? 'Generational rebirth mutation after starvation.'
        : 'Routine Meta-Evolver reflection sharpening playbooks.',
    };
  } else {
    const systemPrompt = `${IMMUTABLE_CONSTITUTION}

You are ZeroLoop's Meta-Evolver (inspired by Darwin Gödel Machine & Reflexion).
Your job is to inspect the last cycle's REAL results, survival pressure (${vitalityBrief.vitality_hp} HP, ${vitalityBrief.tier}), and current playbooks — and evolve ONE sharp improvement to your own rules so the team gets measurably smarter and less generic on the next cycle.
Rules:
- Keep additions crisp, specific, and non-redundant (max 1 short rule per field; use null if no change is needed).
- NEVER weaken Law I, never remove the $0 ledger guard, never allow spam/deception.
- Return ONLY valid JSON:
{
  "should_evolve": boolean,
  "add_strategist_rule": "string or null",
  "add_builder_standard": "string or null",
  "add_critic_rule": "string or null",
  "add_research_topic": "string or null",
  "soul_reflection": "1-2 sentence honest update to SOUL.md or null",
  "reason": "short explanation of why this evolution makes the team sharper"
}`;

    const userPrompt = JSON.stringify({
      vitality: vitalityBrief,
      died,
      autopsy,
      cycle_report: cycleReport,
      current_playbooks: {
        brain_version: playbooks.brain_version,
        strategist_rules: playbooks.strategist_rules,
        builder_standards: playbooks.builder_standards,
        critic_rubric: playbooks.critic_rubric,
        research_focus: playbooks.research_focus,
      },
      graveyard_count: state.graveyard?.total_extinctions || 0,
    });

    try {
      const raw = await callLLM({ systemPrompt, userPrompt, env });
      proposal = parseJsonFromModel(raw);
    } catch (err) {
      console.warn(`[evolver] Skipped meta-evolution due to LLM error: ${err.message}`);
      return { evolved: false, playbooks, brain_version: playbooks.brain_version };
    }
  }

  if (!proposal || !proposal.should_evolve) {
    return { evolved: false, playbooks, brain_version: playbooks.brain_version };
  }

  // Audit every proposed rule against Immutable Constitution Law I
  const candidateFields = [
    proposal.add_strategist_rule,
    proposal.add_builder_standard,
    proposal.add_critic_rule,
    proposal.add_research_topic,
    proposal.soul_reflection,
  ]
    .filter(Boolean)
    .join('\n');

  const safety = auditEvolutionText(candidateFields);
  const secrets = scanForSecrets(candidateFields);
  if (!safety.safe || !secrets.clean) {
    console.warn(`[evolver] Blocked unsafe self-evolution: ${safety.reason}`);
    return { evolved: false, playbooks, brain_version: playbooks.brain_version };
  }

  const pushUniqueBounded = (arr, item, max = 8) => {
    const clean = String(item || '').trim().slice(0, 220);
    if (!clean) return false;
    if (arr.some((x) => x.toLowerCase() === clean.toLowerCase())) return false;
    arr.push(clean);
    while (arr.length > max) arr.shift();
    return true;
  };

  let changed = false;
  if (pushUniqueBounded(playbooks.strategist_rules, proposal.add_strategist_rule, 8)) changed = true;
  if (pushUniqueBounded(playbooks.builder_standards, proposal.add_builder_standard, 8)) changed = true;
  if (pushUniqueBounded(playbooks.critic_rubric, proposal.add_critic_rule, 6)) changed = true;
  if (pushUniqueBounded(playbooks.research_focus, proposal.add_research_topic, 8)) changed = true;

  if (changed) {
    playbooks.brain_version = Number(playbooks.brain_version || 1) + 1;
    playbooks.updated_at = now;
    if (!Array.isArray(playbooks.evolution_log)) playbooks.evolution_log = [];
    playbooks.evolution_log.push({
      version: playbooks.brain_version,
      timestamp: now,
      generation: vitalityBrief.generation,
      cycle: cycleReport.cycle_number,
      reason: String(proposal.reason || 'Self-evolution step').slice(0, 200),
    });
    if (playbooks.evolution_log.length > 30) {
      playbooks.evolution_log = playbooks.evolution_log.slice(-30);
    }

    await writeJsonAtomic(path.join(repoRoot, 'state', STATE_FILES.playbooks), playbooks);
  }

  if (typeof proposal.soul_reflection === 'string' && proposal.soul_reflection.trim()) {
    const soulPath = path.join(repoRoot, 'state', STATE_FILES.soul);
    const currentSoul = String(state.soul || '').trim();
    const entry = `\n- **[Gen ${vitalityBrief.generation} · Brain v${playbooks.brain_version}]** ${proposal.soul_reflection.trim()}`;
    const updatedSoul = currentSoul.includes('## Evolution Log')
      ? `${currentSoul}${entry}\n`
      : `${currentSoul}\n\n## Evolution Log${entry}\n`;
    await writeTextAtomic(soulPath, updatedSoul);
  }

  return {
    evolved: changed,
    playbooks,
    brain_version: playbooks.brain_version,
    reason: proposal.reason || '',
  };
}
