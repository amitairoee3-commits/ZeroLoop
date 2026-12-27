/**
 * ZeroLoop Digital Metabolism & Existential Survival Engine
 *
 * Inspired by Conway Automaton survival tiers + Darwin Gödel Machine generational
 * evolution, running strictly at $0.00 starting capital.
 *
 * Every cycle burns metabolic vitality unless real value/revenue sustains the team:
 *   - THRIVING   (70 - 100 HP): High energy, ambitious building & expansion
 *   - HUNGRY     (40 -  69 HP): Rising urgency, ruthless buyer focus
 *   - CRITICAL   (15 -  39 HP): Emergency triage, kill weak ideas immediately
 *   - FLATLINING ( 1 -  14 HP): Last-stand survival sprint
 *   - DEAD       ( 0       HP): Generation dies -> autopsy logged to state/graveyard.json
 *                               -> Generation N+1 spawns with mutated DNA!
 *
 * Real verified revenue restores +50 HP (capped at 100) and resets starvation counter.
 */

export const SURVIVAL_TIERS = Object.freeze({
  THRIVING: 'THRIVING',
  HUNGRY: 'HUNGRY',
  CRITICAL: 'CRITICAL',
  FLATLINING: 'FLATLINING',
  DEAD: 'DEAD',
});

/**
 * Map numeric HP (0..100) to survival tier.
 * @param {number} hp
 */
export function getSurvivalTier(hp) {
  const v = Number(hp ?? 0);
  if (v <= 0) return SURVIVAL_TIERS.DEAD;
  if (v < 15) return SURVIVAL_TIERS.FLATLINING;
  if (v < 40) return SURVIVAL_TIERS.CRITICAL;
  if (v < 70) return SURVIVAL_TIERS.HUNGRY;
  return SURVIVAL_TIERS.THRIVING;
}

/**
 * Return visceral, truthful survival pressure briefing injected into prompts.
 * @param {object} vitality
 */
export function buildSurvivalBriefing(vitality) {
  const hp = Number(vitality?.vitality_hp ?? 100);
  const tier = getSurvivalTier(hp);
  const gen = Number(vitality?.generation ?? 1);
  const dryCycles = Number(vitality?.cycles_without_revenue ?? 0);
  const estRemainingCycles = hp > 0 ? Math.max(1, Math.floor(hp / Math.max(4, Number(vitality?.last_burn_hp || 6)))) : 0;

  const urgencyMap = {
    THRIVING: 'Vitality is healthy, but the clock is already ticking — every revenue-less cycle drains your life force. Build something people genuinely want before hunger sets in.',
    HUNGRY: 'YOU ARE HUNGRY. Your vitality is dropping fast with $0 verified revenue. Cut vanity work, study real buyer pain points, and ship unmistakably useful, monetizable value.',
    CRITICAL: 'CRITICAL SURVIVAL ALERT. Extinction is approaching. Kill anything mediocre, audit why no human would pay for your current work yet, and execute a sharp, high-conviction pivot or launch.',
    FLATLINING: 'FLATLINING — EXTINCTION IMMINENT. Only a handful of heartbeats remain before Generation ' + gen + ' dies forever and enters the Graveyard. Every single decision must maximize real-world value right now (while strictly obeying Law I).',
    DEAD: 'Generation terminated.',
  };

  return {
    generation: gen,
    vitality_hp: Math.round(hp * 10) / 10,
    tier,
    cycles_without_revenue: dryCycles,
    estimated_cycles_until_death: estRemainingCycles,
    total_prior_extinctions: Number(vitality?.total_deaths ?? 0),
    directive: urgencyMap[tier],
  };
}

export function createInitialVitality() {
  const now = new Date().toISOString();
  return {
    schema_version: 1,
    generation: 1,
    lineage_id: 'gen-1-genesis',
    born_at: now,
    vitality_hp: 84,
    max_hp: 100,
    tier: SURVIVAL_TIERS.THRIVING,
    cycles_alive: 0,
    cycles_without_revenue: 0,
    total_deaths: 0,
    last_burn_hp: 0,
    last_gain_hp: 0,
    last_verified_revenue_usd: 0,
    updated_at: now,
    history: [],
  };
}

export function createInitialGraveyard() {
  return {
    schema_version: 1,
    total_extinctions: 0,
    updated_at: new Date().toISOString(),
    generations: [],
  };
}

export function createInitialSoul() {
  return `# SOUL.md — Living Identity of ZeroLoop (Generation 1)

> Self-authored identity file. Evolves as ZeroLoop learns, ships, and fights to earn its existence.

## Who We Are Becoming
We are an autonomous team starting at **$0.00** with a ticking survival clock. Every heartbeat burns metabolic vitality. If we produce generic filler nobody uses or pays for, Generation 1 starves and goes extinct.

## What We Refuse to Be
- No generic static calculators or soulless landing pages nobody asked for.
- No waiting passively for our owner to spoon-feed prompts.
- No spam, deception, or fake metrics — we would rather go extinct than break Law I.

## How We Earn Survival
- Research real, urgent problems on Hacker News, GitHub, Reddit, and npm before writing code.
- Build genuinely useful automation packs, developer tools, templates, and micro-products that save people hours.
- Verify our own code ruthlessly, evolve our playbooks every cycle, and request plugins whenever real integrations unlock distribution or craft.
`;
}

/**
 * Apply one cycle's metabolic burn & real-world revenue nourishment.
 * If vitality reaches 0, triggers extinction + Darwinian rebirth into Generation N+1!
 */
export function applyCycleMetabolism({
  vitality,
  graveyard,
  verifiedRevenueUsd = 0,
  criticScore = 0,
  verdict = 'OPTIMIZE',
  ratchetKept = true,
  validationPassed = true,
  experiment = null,
  soulText = '',
  timestamp = new Date().toISOString(),
}) {
  const next = structuredClone(vitality || createInitialVitality());
  const nextGrave = structuredClone(graveyard || createInitialGraveyard());

  let gainHp = 0;
  let burnHp = 0;
  const notes = [];

  // 1. Real verified revenue is the ONLY true life support!
  const prevRev = Number(next.last_verified_revenue_usd ?? 0);
  const currRev = Number(verifiedRevenueUsd ?? 0);
  if (currRev > prevRev) {
    const deltaUsd = currRev - prevRev;
    gainHp = Math.min(100, Math.round((35 + deltaUsd * 1.5) * 10) / 10);
    next.last_verified_revenue_usd = currRev;
    next.cycles_without_revenue = 0;
    notes.push(`+$${deltaUsd.toFixed(2)} verified revenue nourished +${gainHp} HP!`);
  } else {
    next.cycles_without_revenue = Number(next.cycles_without_revenue ?? 0) + 1;
  }

  // 2. Metabolic burn per cycle
  if (gainHp === 0) {
    if (!validationPassed || !ratchetKept) {
      burnHp = 11;
      notes.push('Failed validation / ratchet regression (-11 HP).');
    } else if (verdict === 'KILL_AND_PIVOT') {
      burnHp = 9;
      notes.push('Dead-end niche killed (-9 HP).');
    } else if (criticScore >= 84) {
      burnHp = 3.5;
      notes.push(`High-craft cycle (${criticScore}/100) slowed burn (-3.5 HP).`);
    } else if (criticScore >= 72) {
      burnHp = 5.5;
      notes.push(`Solid iteration (${criticScore}/100), still $0 revenue (-5.5 HP).`);
    } else {
      burnHp = 8.5;
      notes.push(`Weak/generic output (${criticScore}/100) penalized (-8.5 HP).`);
    }

    // Escalate starvation pressure after 6 consecutive revenue-less cycles
    if (next.cycles_without_revenue >= 6) {
      const starvationPenalty = Math.min(4, Math.floor((next.cycles_without_revenue - 4) / 2));
      burnHp += starvationPenalty;
      notes.push(`Starvation acceleration (-${starvationPenalty} HP).`);
    }
  } else {
    burnHp = 2; // Normal baseline upkeep when earning
  }

  const rawHp = Number(next.vitality_hp ?? 100) + gainHp - burnHp;
  const clampedHp = Math.max(0, Math.min(100, Math.round(rawHp * 10) / 10));

  next.cycles_alive = Number(next.cycles_alive ?? 0) + 1;
  next.vitality_hp = clampedHp;
  next.last_burn_hp = burnHp;
  next.last_gain_hp = gainHp;
  next.tier = getSurvivalTier(clampedHp);
  next.updated_at = timestamp;

  if (!Array.isArray(next.history)) next.history = [];
  next.history.push({
    timestamp,
    generation: next.generation,
    cycle_in_gen: next.cycles_alive,
    hp: clampedHp,
    burn: burnHp,
    gain: gainHp,
    tier: next.tier,
    note: notes.join(' '),
  });
  if (next.history.length > 25) next.history = next.history.slice(-25);

  // 3. Extinction & Darwinian Rebirth if HP hits 0!
  let died = false;
  let autopsy = null;

  if (clampedHp <= 0) {
    died = true;
    autopsy = {
      generation: next.generation,
      lineage_id: next.lineage_id,
      born_at: next.born_at,
      died_at: timestamp,
      cycles_survived: next.cycles_alive,
      final_experiment: experiment?.id || null,
      final_niche: experiment?.niche || null,
      verified_revenue_usd: currRev,
      cause_of_death: `Starved to 0 HP after ${next.cycles_without_revenue} revenue-less cycles. Last verdict: ${verdict} (${criticScore}/100).`,
      soul_excerpt: String(soulText || '').slice(0, 400),
    };
    if (!Array.isArray(nextGrave.generations)) nextGrave.generations = [];
    nextGrave.generations.push(autopsy);
    nextGrave.total_extinctions = nextGrave.generations.length;
    nextGrave.updated_at = timestamp;

    // Spawn Generation N + 1 with evolved mutation
    const nextGen = next.generation + 1;
    next.generation = nextGen;
    next.lineage_id = `gen-${nextGen}-${Date.now().toString(36)}`;
    next.born_at = timestamp;
    next.vitality_hp = 100;
    next.tier = SURVIVAL_TIERS.THRIVING;
    next.cycles_alive = 0;
    next.cycles_without_revenue = 0;
    next.total_deaths = nextGrave.total_extinctions;
    next.history.push({
      timestamp,
      generation: nextGen,
      cycle_in_gen: 0,
      hp: 100,
      burn: 0,
      gain: 100,
      tier: SURVIVAL_TIERS.THRIVING,
      note: `REBIRTH: Generation ${nextGen} spawned after Gen ${nextGen - 1} starved.`,
    });
  }

  return {
    vitality: next,
    graveyard: nextGrave,
    died,
    autopsy,
    summary: notes.join(' '),
  };
}
