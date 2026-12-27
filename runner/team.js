/**
 * ZeroLoop Smart Multi-Bot Team Huddle Engine
 *
 * Unlike shallow prompt loops, every huddle:
 * 1. Performs REAL live web research (Hacker News, GitHub, Reddit read-only, YouTube if connected)
 * 2. Reads state/knowledge.md and available/requested plugins (state/plugins.json)
 * 3. Lets the bots debate, challenge generic ideas, and synthesize REAL learned playbooks
 * 4. Saves verified takeaways into state/learnings.json & state/knowledge.md
 * 5. Lets bots request missing plugins (Canva, Gmail, Reddit, YouTube, Notion, Telegram, etc.)
 *    as interactive 1-tap cards right inside the owner's mobile chat!
 */

import path from 'node:path';
import { IMMUTABLE_CONSTITUTION } from './constitution.js';
import { callLLM, parseJsonFromModel, QuotaExhaustedError } from './llm.js';
import { pickNextVentureTrack, VENTURE_TRACKS } from './pivot.js';
import { getActivePluginCapabilities, recordPluginRequest } from './plugins.js';
import { conductResearch, saveLearning } from './research.js';
import {
  appendChatMessage,
  loadAllState,
  loadChatMessages,
  STATE_FILES,
  writeJsonAtomic,
  writeTextAtomic,
} from './state.js';
import { runTrendRadar } from './trends.js';
import { buildSurvivalBriefing } from './vitality.js';

const DEFAULT_RESEARCH_TOPICS = [
  'faceless YouTube Shorts high RPM viral niches 2026',
  'small business B2B cold email audit offers that convert',
  'trending digital products Gumroad templates selling fast',
  'AI workflow kits non-technical creators pay for',
  'viral micro-apps riding Google Trends and Reddit',
  'YouTube automation retention hooks storytelling',
];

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
    personality: 'Sharp, pragmatic $0 builder who researches deeply before building.',
    color: '#2dd4a0',
    api_key_env: 'LLM_API_KEY',
    is_lead: true,
    enabled: true,
  };
}

function buildHuddleContext(state, transcript, research, pluginsCap, liveTrends, recentTeamMsgs = []) {
  const active = state.experiments.experiments.find(
    (e) => e.id === state.experiments.active_experiment_id
  );
  const survival = buildSurvivalBriefing(state.vitality);
  const nextTrack = pickNextVentureTrack(state.experiments.experiments || []);
  return {
    survival,
    brain_version: state.playbooks?.brain_version || 1,
    graveyard_extinctions: state.graveyard?.total_extinctions || 0,
    reusable_skills_count: (state.skillsIndex?.skills || []).length,
    unlocked_budget_usd: state.ledger.unlocked_budget_usd,
    verified_revenue_usd: state.ledger.verified_revenue_usd,
    total_cycles: state.metrics.total_cycles,
    manual_directive: state.config.manual_directive || null,
    recommended_next_track: nextTrack,
    available_tracks: VENTURE_TRACKS.map((t) => `${t.id}: ${t.name}`),
    live_trends: (liveTrends?.trends || []).slice(0, 10),
    active_experiment: active
      ? {
          id: active.id,
          title: active.title,
          track: active.track || 'viral_micro_tool',
          niche: active.niche,
          cycles: active.cycle_count,
          best_score: active.best_score || 0,
          metrics: active.metrics,
        }
      : null,
    live_store: state.storeSnapshot?.connected
      ? {
          url: state.storeSnapshot.store_url,
          products: (state.storeSnapshot.products || []).map((p) => `${p.name} (${p.formatted_price}, ${p.sales_count} sold)`),
        }
      : null,
    soul_excerpt: String(state.soul || '').slice(0, 500),
    knowledge_summary: String(state.knowledge || '').slice(0, 900),
    live_research: research
      ? {
          query: research.query,
          findings: (research.findings || []).slice(0, 8),
        }
      : null,
    plugins: pluginsCap.map((p) => ({
      id: p.id,
      name: p.name,
      status: p.status,
      category: p.category,
    })),
    recent_huddles_do_not_repeat: recentTeamMsgs.slice(-4),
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
      text: `Before we build another generic page like ${activeTitle}, I pulled fresh research. People actually pay for reliable workflow automations and ready-to-run templates — not another basic calculator.`,
      agreed_next_step: null,
      learning_note: null,
      plugin_request: null,
    };
  }
  if (turnIndex < totalTurns - 1) {
    return {
      text: `Agree 100%. We should learn from real automation teardowns first and keep a sharp playbook in knowledge.md. Let's ask the owner to connect YouTube Learning so we can study real tutorials instead of guessing.`,
      agreed_next_step: null,
      learning_note: null,
      plugin_request: {
        id: 'youtube',
        name: 'YouTube Learning',
        reason: 'To research real automation workflows, teardowns, and tutorials before building our next project.',
      },
    };
  }
  return {
    text: `Locked in — saving what we learned to knowledge.md and prioritizing deep research + real automation workflows over generic static sites.`,
    agreed_next_step: `Team consensus (${bot.name}): Stop building generic static calculators. Research concrete automation pain points, update knowledge.md, and prototype a genuinely differentiated $0 workflow pack or micro-tool.`,
    learning_note: {
      topic: 'Automation over generic calculators',
      takeaway: 'Generic calculators get ignored on Reddit; specific workflow automation kits and real pain-point solvers earn trust.',
      how_it_helps: 'Anchor the next experiment in real Hacker News / GitHub / Reddit discussions before coding.',
    },
    plugin_request: null,
  };
}

/**
 * Run a research-backed multi-bot brainstorming huddle and post each turn to state/chat.jsonl.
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
  const activeTitle = active ? active.title.split('—')[0].trim() : 'our next $0 venture';
  const totalTurns = Math.max(2, Math.min(6, Number(turns || state.bots.team_huddle_turns || 3)));

  const liveTrends = await runTrendRadar({ env, dryRun: isDryRun });
  if (liveTrends?.trends?.length) {
    await writeJsonAtomic(path.join(repoRoot, 'state', STATE_FILES.trends), liveTrends);
  }

  const researchQuery =
    topic ||
    (state.config.manual_directive && state.config.manual_directive.slice(0, 80)) ||
    (liveTrends?.trends?.[0]?.topic && liveTrends.trends[0].topic.slice(0, 70)) ||
    DEFAULT_RESEARCH_TOPICS[Number(state.metrics.total_cycles || 0) % DEFAULT_RESEARCH_TOPICS.length];

  const research = await conductResearch(researchQuery, { env, dryRun: isDryRun });
  const pluginsCap = getActivePluginCapabilities(state.plugins, env);
  const existingChat = await loadChatMessages(repoRoot);
  const recentTeamMsgs = existingChat
    .filter((m) => m.mode === 'team')
    .slice(-4)
    .map((m) => `${m.sender_name}: ${String(m.text || '').slice(0, 120)}`);

  let pluginsState = state.plugins;
  let learningsState = state.learnings;

  const transcript = [];
  let agreedStep = null;

  try {
    const survival = buildSurvivalBriefing(state.vitality);
    for (let i = 0; i < totalTurns; i += 1) {
      const bot = enabled[i % enabled.length];
      const otherNames = enabled.filter((b) => b.id !== bot.id).map((b) => `${b.name} (${b.role})`).join(', ');
      const isFinalTurn = i === totalTurns - 1;

      let parsed;
      if (isDryRun) {
        parsed = mockTeamTurn(bot, i, totalTurns, activeTitle);
      } else {
        const context = buildHuddleContext(state, transcript, research, pluginsCap, liveTrends, recentTeamMsgs);
        const systemPrompt = `${IMMUTABLE_CONSTITUTION}

You are ${bot.name} (${bot.role}). Personality: ${bot.personality}
SURVIVAL CLOCK: Generation ${survival.generation} · ${survival.vitality_hp} HP (${survival.tier}) · ~${survival.estimated_cycles_until_death} cycles until extinction if revenue stays $0.
${survival.directive}

You are in a real, urgent, autonomous team huddle with ${otherNames}.
RULES:
- NEVER repeat anything from recent_huddles_do_not_repeat! BANNED stale clichés: "Notion webhook", "Zapier drops", "generic CSV validator", "static calculator".
- NAME AT LEAST ONE SPECIFIC REAL TREND from live_trends (Google Trends, Reddit hot, YouTube, HN, GitHub) and debate how to monetize it RIGHT NOW!
- We have 5 tracks: YouTube/Shorts Trend Channel, Value-First B2B Email Outreach (via Resend), Trending Gumroad Product (smartapplystudio.gumroad.com), Trend-Surfing Micro-App, and Social Funnel. If our current track got $0 after 2 cycles, PIVOT TRACKS immediately!
- NEVER say you are waiting for owner instructions — act autonomously!
- ONLY emit plugin_request if a specific available plugin (like gmail/Resend for real email sending or youtube for YouTube trends) genuinely unlocks our next concrete move.
- Keep your chat message crisp, punchy, and real (2–3 sentences).
${isFinalTurn ? '- Wrap up with ONE concrete pivot/build decision in agreed_next_step AND ONE verified trend takeaway in learning_note.' : '- Push back or sharpen the monetization angle (agreed_next_step: null).'}
Return ONLY valid JSON:
{
  "text": "string",
  "agreed_next_step": "string or null",
  "learning_note": { "topic": "string", "takeaway": "string", "how_it_helps": "string" } | null,
  "plugin_request": { "id": "string", "name": "string", "reason": "string", "category": "string", "setup_url": "optional https URL" } | null
}`;

        const userPrompt = JSON.stringify({
          topic: researchQuery,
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

      if (parsed?.learning_note?.takeaway) {
        learningsState = await saveLearning(repoRoot, learningsState, {
          ...parsed.learning_note,
          sources: (research.findings || []).slice(0, 4).map((f) => f.url),
        });
      }

      if (parsed?.plugin_request?.id && parsed?.plugin_request?.reason) {
        const req = await recordPluginRequest({
          repoRoot,
          pluginsState,
          pluginId: parsed.plugin_request.id,
          pluginName: parsed.plugin_request.name || parsed.plugin_request.id,
          reason: parsed.plugin_request.reason,
          category: parsed.plugin_request.category || 'Integration',
          setupUrl: parsed.plugin_request.setup_url || '',
          requestedBy: bot.name,
          senderColor: bot.color || '#63aee8',
        });
        pluginsState = req.pluginsState;
      }

      console.log(`[team] ${bot.name}: ${text.slice(0, 120)}`);
    }

    if (agreedStep) {
      const updatedInstruction = `Latest Team Consensus (grounded in live research):\n${agreedStep}\n\n${state.nextInstruction}`;
      await writeTextAtomic(
        path.join(repoRoot, 'state', STATE_FILES.nextInstruction),
        updatedInstruction
      );
    }

    return {
      status: 'completed',
      turns_posted: transcript.length,
      research_count: (research.findings || []).length,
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

  const history = await loadChatMessages(repoRoot);
  const teammate = teammates[history.length % teammates.length];
  const pluginsCap = getActivePluginCapabilities(state.plugins, env);

  let replyText;
  let pluginReq = null;
  if (isDryRun) {
    replyText = `Chiming in from a ${teammate.role.toLowerCase()} angle — I'd research real user workflows first before coding anything for "${userMsg.text.trim().slice(0, 80)}".`;
  } else {
    const context = buildHuddleContext(state, [], null, pluginsCap);
    const systemPrompt = `You are ${teammate.name} (${teammate.role}). Personality: ${teammate.personality}
Your owner just texted in ORDER / BRAINSTORM mode, and your teammate ${leadBot.name} already replied.
- Match the owner's language (if Hebrew, reply in natural Hebrew!).
- Be smart, candid, and non-generic — never suggest boring calculators or blind Reddit posting.
- Never say you are waiting for instructions.
- If a specific available plugin (e.g. canva, youtube, gmail, reddit, notion, google_drive, telegram, discord, store, x_twitter) would directly help execute what the owner just brought up, you may include plugin_request.
- Keep your reply to 1–3 crisp sentences.
Return ONLY valid JSON:
{
  "text": "string",
  "plugin_request": { "id": "string", "name": "string", "reason": "string", "category": "string", "setup_url": "optional https URL" } | null
}`;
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
    pluginReq = parsed?.plugin_request || null;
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

  if (pluginReq?.id && pluginReq?.reason) {
    await recordPluginRequest({
      repoRoot,
      pluginsState: state.plugins,
      pluginId: pluginReq.id,
      pluginName: pluginReq.name || pluginReq.id,
      reason: pluginReq.reason,
      category: pluginReq.category || 'Integration',
      setupUrl: pluginReq.setup_url || '',
      requestedBy: teammate.name,
      senderColor: teammate.color || '#63aee8',
    });
  }

  return msg;
}
