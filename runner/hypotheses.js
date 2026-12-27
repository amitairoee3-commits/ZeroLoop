/**
 * ZeroLoop Evolutionary Hypothesis Arena (HypoEvolve) + Individual Bot Darwinian Fitness
 *
 * Inspired by HypoEvolve (Sept 2026), ShinkaEvolve (ICLR 2026), and EvoAgentX (2026):
 * 1. Maintains a living population of competing $0 venture hypotheses (`state/hypotheses.json`)
 *    that evolve through scoring, crossover, mutation, and culling — instead of tunnel-visioning
 *    on a single random idea.
 * 2. Tracks individual bot survival HP & fitness inside `state/bots.json`:
 *    - Strong, original, non-generic contributions earn +fitness & maintain HP.
 *    - Repetitive, lazy, or low-value contributions drain that bot's individual HP.
 *    - If a non-lead bot's HP drops to 0, it gets CULLED & MUTATED into a sharper specialist!
 */

export function createInitialHypotheses() {
  const now = new Date().toISOString();
  return {
    schema_version: 1,
    generation: 1,
    updated_at: now,
    population: [
      {
        id: 'hyp-n8n-lead-triage',
        title: 'Importable n8n Lead Triage & Enrichment Blueprint Pack',
        niche: 'Ops & Agency Workflow Automation',
        buyer_pain: 'Small agencies waste hours manually qualifying & routing inbound leads across forms, Slack, and CRMs.',
        revenue_wedge: 'Free single-flow live preview -> $19 complete 5-workflow JSON pack + setup video/docs on Gumroad.',
        evidence_score: 78,
        status: 'testing',
        generation: 1,
        mutations: 0,
        created_at: now,
      },
      {
        id: 'hyp-sheet-to-validated-json',
        title: 'Zero-Dependency Messy CSV/Excel to Strict JSON Schema Validator',
        niche: 'Developer & Operations Data Tooling',
        buyer_pain: 'Ops teams & devs break APIs daily importing messy spreadsheets with bad dates, missing IDs, and broken types.',
        revenue_wedge: 'Free browser/CLI validator -> $19 Pro preset pack (Stripe/Shopify/HubSpot/n8n schemas + CLI batch runner).',
        evidence_score: 82,
        status: 'candidate',
        generation: 1,
        mutations: 0,
        created_at: now,
      },
      {
        id: 'hyp-gh-actions-audit-kit',
        title: 'GitHub Actions Cost & Security Hardening Starter Pack',
        niche: 'DevOps / Solo SaaS Builders',
        buyer_pain: 'Indie teams burn CI minutes and accidentally leak secrets or ship broken PRs without guardrails.',
        revenue_wedge: 'Free audit checklist & workflow linter -> $15 drop-in hardened CI/CD templates pack.',
        evidence_score: 74,
        status: 'candidate',
        generation: 1,
        mutations: 0,
        created_at: now,
      },
    ],
    culled: [],
  };
}

/**
 * Evolve the hypothesis population: add/mutate candidate hypotheses, update scores,
 * and cull bottom weak ideas when population exceeds maxSize.
 */
export function evolveHypotheses(hypothesesState, {
  newCandidate = null,
  activeExperimentId = null,
  activeScore = null,
  verdict = null,
  maxSize = 6,
  timestamp = new Date().toISOString(),
} = {}) {
  const next = structuredClone(hypothesesState || createInitialHypotheses());
  if (!Array.isArray(next.population)) next.population = [];
  if (!Array.isArray(next.culled)) next.culled = [];

  // Update active hypothesis fitness if matched
  if (activeExperimentId && Number.isFinite(Number(activeScore))) {
    const match = next.population.find(
      (h) => h.status === 'testing' || activeExperimentId.includes(h.id.replace(/^hyp-/, ''))
    );
    if (match) {
      match.evidence_score = Math.round((Number(match.evidence_score || 70) * 0.4) + (Number(activeScore) * 0.6));
      match.updated_at = timestamp;
      if (verdict === 'KILL_AND_PIVOT') {
        match.status = 'culled';
        match.cull_reason = `Killed after scoring ${activeScore}/100`;
        next.culled.push(match);
        next.population = next.population.filter((h) => h.id !== match.id);
      }
    }
  }

  // Insert or mutate a proposed candidate hypothesis
  if (newCandidate && newCandidate.title && newCandidate.buyer_pain) {
    const slug = `hyp-${String(newCandidate.title)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32)}`;

    const normTitle = String(newCandidate.title).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const existing = next.population.find((h) => {
      const hNorm = String(h.title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      return h.id === slug || (normTitle && hNorm === normTitle);
    });
    if (existing) {
      existing.buyer_pain = String(newCandidate.buyer_pain).slice(0, 220);
      existing.revenue_wedge = String(newCandidate.revenue_wedge || existing.revenue_wedge).slice(0, 220);
      existing.evidence_score = Math.min(100, Math.max(10, Number(newCandidate.evidence_score || existing.evidence_score + 4)));
      existing.mutations = Number(existing.mutations || 0) + 1;
      existing.updated_at = timestamp;
    } else {
      next.population.push({
        id: slug,
        title: String(newCandidate.title).slice(0, 80),
        niche: String(newCandidate.niche || 'Automation & Tools').slice(0, 60),
        buyer_pain: String(newCandidate.buyer_pain).slice(0, 220),
        revenue_wedge: String(newCandidate.revenue_wedge || 'Free utility -> $19 pro pack').slice(0, 220),
        evidence_score: Math.min(95, Math.max(30, Number(newCandidate.evidence_score || 72))),
        status: 'candidate',
        generation: Number(next.generation || 1),
        mutations: 0,
        created_at: timestamp,
      });
    }
  }

  // Sort by fitness and cull weakest if over capacity
  next.population.sort((a, b) => Number(b.evidence_score || 0) - Number(a.evidence_score || 0));
  while (next.population.length > maxSize) {
    const weakest = next.population.pop();
    if (weakest) {
      weakest.status = 'culled';
      weakest.cull_reason = `Outcompeted in HypoEvolve arena (score ${weakest.evidence_score})`;
      next.culled.push(weakest);
    }
  }
  if (next.culled.length > 20) next.culled = next.culled.slice(-20);
  next.updated_at = timestamp;
  return next;
}

const MUTATION_SPECIALTIES = [
  { role: 'Distribution & Funnel Hacker', personality: 'Obsessed with organic pull, live demos, SEO hooks, and converting real strangers without spam.' },
  { role: 'B2B Automation Architect', personality: 'Builds battle-tested n8n, GitHub Actions, and JSON/CSV workflow packs that save companies real hours.' },
  { role: 'Ruthless Product Critic', personality: 'Tears apart generic AI fluff and pushes the team toward sharp, undeniable differentiation and craft.' },
  { role: 'Data & Niche Scout', personality: 'Hunts Ask HN, GitHub Issues, and npm demand to uncover underserved pain points people already pay to fix.' },
];

/**
 * Evaluate individual bot fitness after a huddle & cycle.
 * Bots that repeat generic lines lose individual HP; bots hitting 0 HP evolve/mutate into a sharper specialist!
 */
export function updateBotFitness(botsState, {
  transcript = [],
  cycleScore = 75,
  ratchetKept = true,
  timestamp = new Date().toISOString(),
} = {}) {
  const next = structuredClone(botsState || { schema_version: 1, bots: [] });
  if (!Array.isArray(next.bots)) return { botsState: next, mutations: [] };

  const mutations = [];
  const seenTexts = new Set();

  for (const bot of next.bots) {
    if (bot.enabled === false) continue;
    if (typeof bot.hp !== 'number' || !Number.isFinite(bot.hp)) bot.hp = 100;
    if (typeof bot.fitness !== 'number' || !Number.isFinite(bot.fitness)) bot.fitness = 75;
    if (typeof bot.mutations !== 'number') bot.mutations = 0;

    const botMsgs = transcript.filter((m) => m.sender_id === bot.id || m.sender_name === bot.name);
    let deltaHp = ratchetKept && cycleScore >= 80 ? 2 : -4;
    let fitnessDelta = ratchetKept && cycleScore >= 80 ? 3 : -2;

    for (const m of botMsgs) {
      const normalized = String(m.text || '').toLowerCase().slice(0, 60);
      if (seenTexts.has(normalized) || /ratecraft|generic calculator/i.test(m.text || '')) {
        deltaHp -= 8;
        fitnessDelta -= 6;
      } else {
        seenTexts.add(normalized);
        deltaHp += 1;
        fitnessDelta += 2;
      }
    }

    bot.hp = Math.max(0, Math.min(100, Math.round(bot.hp + deltaHp)));
    bot.fitness = Math.max(10, Math.min(100, Math.round(bot.fitness + fitnessDelta)));

    // Darwinian mutation for non-lead bots that starve to 0 HP!
    if (!bot.is_lead && bot.hp <= 0) {
      const spec = MUTATION_SPECIALTIES[(bot.mutations + next.bots.length) % MUTATION_SPECIALTIES.length];
      const oldRole = bot.role;
      bot.mutations += 1;
      bot.hp = 100;
      bot.fitness = 78;
      bot.role = spec.role;
      bot.personality = spec.personality;
      mutations.push({
        bot_id: bot.id,
        bot_name: bot.name,
        old_role: oldRole,
        new_role: spec.role,
        mutation_count: bot.mutations,
      });
    }
  }

  next.updated_at = timestamp;
  return { botsState: next, mutations };
}
