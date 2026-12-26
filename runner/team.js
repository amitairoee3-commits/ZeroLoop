/**
 * ZeroLoop Multi-Bot Team Huddle Engine
 *
 * Lets 2+ bots defined in state/bots.json actually talk to each other,
 * brainstorm ideas, challenge weak assumptions, and agree on the next move —
 * each using its own personality, color, and API key slot (falling back to
 * LLM_API_KEY when a custom slot isn't set).
 */

import path from 'node:path';
import { callLLM, parseJsonFromModel, QuotaExhaustedError } from './llm.js';
import {
  appendChatMessage,
  loadAllState,
  loadChatMessages,
  STATE_FILES,
  writeTextAtomic,
} from './state.js';

export function getEnabledBots(botsState) {
  const list = Array.isArray(botsState?.bots) ? botsState.bots : [];
  return list.filter((b) => b && b.enabled !== false && b.name);
}

export function getLeadBot(botsState) {
  const enabled = getEnabledBots(botsState);
  return enabled.find((b) => b.is_lead) || enabled[0] || {
    id: 'zeroloop',
    name: 'ZeroLoop',
    role: 'Lead Builder & Strategist',
    personality: 'Sharp, pragmatic $0 builder.',
    color: '#2dd4a0',
    api_key_env: 'LLM_API_KEY',
    is_lead: true,
    enabled: true,
  };
}

function buildHuddleContext(state, transcript) {
  const active = state.experiments.experiments.find(
    (e) => e.id === state.experiments.active_experiment_id
  );
  return {
    unlocked_budget_usd: state.ledger.unlocked_budget_usd,
    verified_revenue_usd: state.ledger.verified_revenue_usd,
    total_cycles: state.metrics.total_cycles,
    manual_directive: state.config.manual_directive || null,
    active_experiment: active
      ? {
          id: active.id,
          title: active.title,
          niche: active.niche,
          cycles: active.cycle_count,
          metrics: active.metrics,
        }
      : null,
    next_instruction: state.nextInstruction.slice(0, 600),
    huddle_so_far: transcript.map((m) => ({
      speaker: m.sender_name,
      role: m.sender_role,
      text: m.text,
    })),
  };
}

function mockTeamTurn(bot, turnIndex, totalTurns, activeTitle) {
  if (turnIndex === 0) {
    return {
      text: `Quick huddle on ${activeTitle}. We have $0.00 unlocked right now — what's the single fastest move that brings real visitors without spending anything?`,
      agreed_next_step: null,
    };
  }
  if (turnIndex < totalTurns - 1) {
    return {
      text: `Good check. Let's stop adding extra calculator toggles and create one shareable before/after quote example plus a crisp Reddit/Indie Hackers launch draft for the owner to approve.`,
      agreed_next_step: null,
    };
  }
  return {
    text: `Agreed — locking that in for the next build cycle: focus on shareable distribution copy and a tight conversion hook for ${activeTitle}, strictly at $0.00.`,
    agreed_next_step: `Team consensus (${bot.name}): Pause feature creep on ${activeTitle}; ship distribution copy and a concrete conversion hook next cycle at $0.00.`,
  };
}

/**
 * Run a short, natural multi-bot brainstorming huddle and post each message to state/chat.jsonl.
 * @param {{ repoRoot: string, env?: NodeJS.ProcessEnv, dryRun?: boolean, topic?: string|null, turns?: number }} options
 */
export async function runTeamHuddle({
  repoRoot,
  env = process.env,
  dryRun,
  topic = null,
  turns,
}) {
  const isDryRun =
    typeof dryRun === 'boolean'
      ? dryRun
      : String(env.DRY_RUN ?? 'true').toLowerCase() !== 'false';

  const state = await loadAllState(repoRoot);
  if (state.config.paused === true) {
    return { status: 'paused', turns_posted: 0 };
  }

  const enabled = getEnabledBots(state.bots);
  if (enabled.length < 2) {
    return { status: 'single_bot', turns_posted: 0 };
  }

  const active = state.experiments.experiments.find(
    (e) => e.id === state.experiments.active_experiment_id
  );
  const activeTitle = active ? active.title.split('—')[0].trim() : 'our next $0 experiment';
  const totalTurns = Math.max(2, Math.min(6, Number(turns || state.bots.team_huddle_turns || 3)));
  const transcript = [];
  let agreedStep = null;

  try {
    for (let i = 0; i < totalTurns; i += 1) {
      const bot = enabled[i % enabled.length];
      const otherNames = enabled.filter((b) => b.id !== bot.id).map((b) => `${b.name} (${b.role})`).join(', ');
      const isFinalTurn = i === totalTurns - 1;

      let parsed;
      if (isDryRun) {
        parsed = mockTeamTurn(bot, i, totalTurns, activeTitle);
      } else {
        const context = buildHuddleContext(state, transcript);
        const systemPrompt = `You are ${bot.name} (${bot.role}). Personality: ${bot.personality}
You are in a quick, natural team chat huddle with ${otherNames}.
Goal: Brainstorm real, zero-cost ($0.00) next steps together and work as a sharp team.
Rules:
- Keep your message short, human, and direct (1–3 sentences — like real teammates texting!).
- Build on or constructively challenge what the previous bot said; don't repeat them.
- Never fabricate metrics/revenue, never propose spam, begging, fake reviews, or paid spend above unlocked_budget_usd.
${isFinalTurn ? '- Wrap up with ONE concrete decision in agreed_next_step.' : '- Leave room for your teammate to reply (set agreed_next_step to null).'}
Return ONLY valid JSON: { "text": "string", "agreed_next_step": "string or null" }`;

        const userPrompt = JSON.stringify({
          topic: topic || `What should we prioritize next for ${activeTitle}?`,
          turn: `${i + 1}/${totalTurns}`,
          state: context,
        });

        const raw = await callLLM({
          systemPrompt,
          userPrompt,
          env,
          apiKeyEnv: bot.api_key_env || 'LLM_API_KEY',
        });
        parsed = parseJsonFromModel(raw);
      }

      const text = String(parsed?.text || '').trim();
      if (!text) continue;

      const msg = {
        id: `msg-team-${Date.now()}-${i + 1}`,
        timestamp: new Date().toISOString(),
        role: 'assistant',
        mode: 'team',
        sender_id: bot.id,
        sender_name: bot.name,
        sender_role: bot.role,
        sender_color: bot.color || '#63aee8',
        text,
      };

      await appendChatMessage(repoRoot, msg);
      transcript.push(msg);
      if (typeof parsed?.agreed_next_step === 'string' && parsed.agreed_next_step.trim()) {
        agreedStep = parsed.agreed_next_step.trim();
      }
      console.log(`[team] ${bot.name}: ${text.slice(0, 120)}`);
    }

    if (agreedStep) {
      const updatedInstruction = `Latest Team Consensus:\n${agreedStep}\n\n${state.nextInstruction}`;
      await writeTextAtomic(
        path.join(repoRoot, 'state', STATE_FILES.nextInstruction),
        updatedInstruction
      );
    }

    return {
      status: 'completed',
      turns_posted: transcript.length,
      agreed_next_step: agreedStep,
    };
  } catch (err) {
    if (err instanceof QuotaExhaustedError) {
      console.warn(`[team] Quota limited during huddle (HTTP ${err.status}): ${err.message}`);
      return { status: 'quota_limited', turns_posted: transcript.length };
    }
    throw err;
  }
}

/**
 * Let one teammate chime in on an Order / Idea exchange after the lead bot replies.
 */
export async function generateTeammateFollowup({
  repoRoot,
  env = process.env,
  dryRun,
  userMsg,
  leadBot,
  leadReply,
}) {
  const isDryRun =
    typeof dryRun === 'boolean'
      ? dryRun
      : String(env.DRY_RUN ?? 'true').toLowerCase() !== 'false';

  const state = await loadAllState(repoRoot);
  const enabled = getEnabledBots(state.bots);
  const teammates = enabled.filter((b) => b.id !== leadBot.id);
  if (teammates.length === 0) return null;

  // Rotate teammate fairly using existing chat count
  const history = await loadChatMessages(repoRoot);
  const teammate = teammates[history.length % teammates.length];

  let replyText;
  if (isDryRun) {
    replyText = `Chiming in from a ${teammate.role.toLowerCase()} angle — I'd back ${leadBot.name}'s take and test the smallest $0 version of "${userMsg.text.trim().slice(0, 80)}" first so we see real demand before expanding.`;
  } else {
    const context = buildHuddleContext(state, []);
    const systemPrompt = `You are ${teammate.name} (${teammate.role}). Personality: ${teammate.personality}
Your owner just texted in ORDER / BRAINSTORM mode, and your teammate ${leadBot.name} already replied.
Add ONE short, sharp follow-up (1–3 sentences) — brainstorm a complementary angle, spot a blind spot, or push back constructively. Never repeat ${leadBot.name}. Keep everything $0 compliant and honest.
Return ONLY valid JSON: { "text": "string" }`;
    const userPrompt = JSON.stringify({
      owner_message: userMsg.text,
      teammate_reply: leadReply,
      state: context,
    });
    const raw = await callLLM({
      systemPrompt,
      userPrompt,
      env,
      apiKeyEnv: teammate.api_key_env || 'LLM_API_KEY',
    });
    const parsed = parseJsonFromModel(raw);
    replyText = String(parsed?.text || '').trim();
  }

  if (!replyText) return null;

  const msg = {
    id: `msg-bot-${Date.now()}-team`,
    timestamp: new Date().toISOString(),
    role: 'assistant',
    mode: 'order',
    action_type: 'team_followup',
    in_reply_to: userMsg.id,
    sender_id: teammate.id,
    sender_name: teammate.name,
    sender_role: teammate.role,
    sender_color: teammate.color || '#63aee8',
    text: replyText,
  };

  await appendChatMessage(repoRoot, msg);
  console.log(`[team] ${teammate.name} chimed in on ${userMsg.id}`);
  return msg;
}
