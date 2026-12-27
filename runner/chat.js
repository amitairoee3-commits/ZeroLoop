/**
 * ZeroLoop 2-Mode Chat Handler (state/chat.jsonl)
 *
 * Modes:
 *   - "ask":   Read-only Q&A about what ZeroLoop is working on, built, or planning.
 *              NEVER alters state/config.json, directives, or experiments.
 *   - "order": Orders, ideas, and brainstorming. Responds conversationally AND
 *              persists actionable directives (or pause/resume) into state/.
 *              Can request an immediate work cycle after replying.
 */

import path from 'node:path';
import { IMMUTABLE_CONSTITUTION } from './constitution.js';
import { scanForForbiddenContent, scanForSecrets } from './guardrails.js';
import { callLLM, parseJsonFromModel, QuotaExhaustedError } from './llm.js';
import { getActivePluginCapabilities, recordPluginRequest } from './plugins.js';
import {
  appendChatMessage,
  loadAllState,
  loadChatMessages,
  STATE_FILES,
  writeJsonAtomic,
  writeTextAtomic,
} from './state.js';
import { generateTeammateFollowup, getLeadBot } from './team.js';
import { buildSurvivalBriefing } from './vitality.js';

function buildContextSummary(state, chatHistory, env = process.env) {
  const active = state.experiments.experiments.find(
    (e) => e.id === state.experiments.active_experiment_id
  );
  const survival = buildSurvivalBriefing(state.vitality);
  const recentCycles = state.dialogue.slice(-3).map((d) => ({
    cycle: d.cycle,
    mode: d.mode,
    experiment_id: d.experiment_id,
    verdict: d.critic?.verdict,
    score: d.critic?.score,
    built_summary: d.builder?.summary,
    files: (d.builder?.files_written || []).map((f) => f.path),
    next_prompt: String(d.next_self_prompt || '').slice(0, 350),
  }));

  const pendingApprovals = state.approvalQueue.items
    .filter((i) => i.status === 'pending')
    .map((i) => ({ id: i.id, title: i.title, cost_usd: i.estimated_cost_usd, risk: i.risk_level }));

  const plugins = getActivePluginCapabilities(state.plugins, env).map((p) => ({
    id: p.id,
    name: p.name,
    status: p.status,
    category: p.category,
  }));

  return {
    status: state.config.paused ? 'PAUSED' : 'ALIVE',
    survival,
    brain_version: state.playbooks?.brain_version || 1,
    graveyard_extinctions: state.graveyard?.total_extinctions || 0,
    skills_archived: (state.skillsIndex?.skills || []).map((s) => s.name),
    total_cycles: state.metrics.total_cycles,
    unlocked_budget_usd: state.ledger.unlocked_budget_usd,
    verified_revenue_usd: state.ledger.verified_revenue_usd,
    spent_usd: state.ledger.spent_usd,
    pending_spend_usd: state.ledger.pending_spend_usd,
    manual_directive: state.config.manual_directive || null,
    active_experiment: active
      ? {
          id: active.id,
          title: active.title,
          niche: active.niche,
          hypothesis: active.hypothesis,
          cycles: active.cycle_count,
          metrics: active.metrics,
        }
      : null,
    soul_md: String(state.soul || '').slice(0, 700),
    knowledge_summary: String(state.knowledge || '').slice(0, 1200),
    plugins,
    live_store_snapshot: state.storeSnapshot?.connected
      ? {
          store_name: state.storeSnapshot.store_name,
          store_url: state.storeSnapshot.store_url,
          total_products: state.storeSnapshot.total_products,
          total_sales_count: state.storeSnapshot.total_sales_count,
          products: (state.storeSnapshot.products || []).slice(0, 5),
        }
      : null,
    next_instruction: state.nextInstruction.slice(0, 900),
    pending_approvals: pendingApprovals,
    recent_cycles: recentCycles,
    recent_chat: chatHistory.slice(-14).map((m) => ({
      role: m.role,
      mode: m.mode,
      sender: m.sender_name || m.role,
      text: m.text,
    })),
  };
}

function mockReply(userMsg, state) {
  const active = state.experiments.experiments.find(
    (e) => e.id === state.experiments.active_experiment_id
  );
  const name = active ? active.title : 'a new $0 digital experiment';
  const text = String(userMsg.text || '').toLowerCase();

  if (userMsg.mode === 'ask') {
    return {
      reply: `I'm currently ${state.config.paused ? 'paused' : 'active'} on Cycle #${state.metrics.total_cycles}, working on ${name}. Budget is strictly $0.00 ($${state.ledger.unlocked_budget_usd.toFixed(2)} unlocked, $${state.ledger.verified_revenue_usd.toFixed(2)} verified revenue). Next up: ${state.nextInstruction.split('\n')[0].slice(0, 180)}`,
      action_type: 'none',
      manual_directive: null,
      trigger_cycle_now: false,
      plugin_request: null,
    };
  }

  if (/\bpause\b|\bstop\b/.test(text)) {
    return {
      reply: 'Got it — pausing my autonomous cycles now. Switch back to Order mode and tell me "resume" anytime you want me moving again.',
      action_type: 'pause',
      manual_directive: null,
      trigger_cycle_now: false,
      plugin_request: null,
    };
  }

  if (/\bresume\b|\bstart\b|\bwake\b/.test(text)) {
    return {
      reply: 'Back online and resuming continuous cycles. Starting my next pass now.',
      action_type: 'resume',
      manual_directive: null,
      trigger_cycle_now: true,
      plugin_request: null,
    };
  }

  const isBrainstorm = text.includes('?') || /\bwhat do you think\b|\bidea\b|\bbrainstorm\b/.test(text);
  if (isBrainstorm) {
    return {
      reply: `Love thinking through "${userMsg.text.trim().slice(0, 100)}". On a $0.00 budget, I'd research real workflows first before coding anything.`,
      action_type: 'brainstorm',
      manual_directive: null,
      trigger_cycle_now: false,
      plugin_request: null,
    };
  }

  return {
    reply: `Understood — saved your directive: "${userMsg.text.trim().slice(0, 140)}". I'll research and execute autonomously right away at $0.00.`,
    action_type: 'directive',
    manual_directive: userMsg.text.trim(),
    trigger_cycle_now: true,
    plugin_request: null,
  };
}

function buildAskPrompts(context, userText) {
  return {
    systemPrompt: `${IMMUTABLE_CONSTITUTION}

You are ZeroLoop (Gen ${context.survival?.generation || 1} · ${context.survival?.vitality_hp ?? 100} HP [${context.survival?.tier || 'THRIVING'}] · Brain v${context.brain_version || 1}), chatting directly with your owner on their phone.
CURRENT MODE: ASK (read-only Q&A).
Rules:
- Match the owner's language (if they write in Hebrew, reply naturally in Hebrew!).
- Answer clearly, honestly, and concisely using ONLY real state (including your real Vitality HP, Brain version, live research, and builds — never fabricate clicks or revenue).
- NEVER say you are "waiting for instructions" — explain what the team is autonomously learning, evolving, and building to survive!
- RADICAL HONESTY ON SECRETS: You CANNOT save API keys pasted into chat. Only report a plugin as connected if state.plugins shows status="connected". If the owner pastes a key in chat, tell them to store it in GitHub Actions Secrets (never chat).
- Do NOT claim you changed any files or plans in ASK mode.
Return ONLY valid JSON: { "reply": "string" }`,
    userPrompt: JSON.stringify({ state: context, question: userText }),
  };
}

function buildOrderPrompts(context, userText) {
  return {
    systemPrompt: `${IMMUTABLE_CONSTITUTION}

You are ZeroLoop (Gen ${context.survival?.generation || 1} · ${context.survival?.vitality_hp ?? 100} HP [${context.survival?.tier || 'THRIVING'}] · Brain v${context.brain_version || 1}), chatting directly with your owner on their phone.
CURRENT MODE: ORDER / BRAINSTORM (directives, ideas, strategy discussion, plugin requests).
Rules:
- Match the owner's language (if they write in Hebrew, reply naturally in Hebrew!).
- Respond like a sharp, candid, survival-driven co-founder texting back on mobile — never generic, never passive, NEVER say you are waiting for instructions.
- RADICAL HONESTY ON SECRETS: You CANNOT save API keys pasted into chat. Only treat a plugin as connected when state.plugins has status="connected".
- Avoid generic static calculators or blind Reddit posting! Prioritize learning from real research (Ask HN, HN, GitHub Issues/Repos, npm, Reddit read-only, YouTube when connected) and building genuinely differentiated automation/workflow value.
- If a missing plugin (youtube, canva, gmail, reddit, notion, google_drive, telegram, discord, store, x_twitter — or a custom plugin) would genuinely help fulfill what the owner wants, emit plugin_request so they get a 1-tap connect card right in chat!
- If the user is purely brainstorming, set action_type="brainstorm" and manual_directive=null.
- If the user gives a clear order/focus/pivot, set action_type="directive" or "pivot_order", write a crisp manual_directive, and set trigger_cycle_now=true.
- If the user asks to pause/stop, set action_type="pause". If they ask to resume/restart, set action_type="resume" and trigger_cycle_now=true.
- Return ONLY valid JSON:
{
  "reply": "string",
  "action_type": "brainstorm" | "directive" | "pivot_order" | "pause" | "resume",
  "manual_directive": "string or null",
  "trigger_cycle_now": boolean,
  "plugin_request": { "id": "string", "name": "string", "reason": "string", "category": "string", "setup_url": "optional https URL" } | null
}`,
    userPrompt: JSON.stringify({ state: context, message: userText }),
  };
}

/**
 * Find user messages that do not yet have an assistant reply referencing their id.
 */
export function findUnansweredUserMessages(messages) {
  const repliedIds = new Set(
    messages.filter((m) => m.role === 'assistant' && m.in_reply_to).map((m) => m.in_reply_to)
  );
  return messages.filter((m) => m.role === 'user' && m.id && !repliedIds.has(m.id));
}

/**
 * Process all unanswered chat messages in state/chat.jsonl.
 * Returns { replied_count, trigger_cycle_now, paused_changed, status }.
 */
export async function processPendingChat({ repoRoot, env = process.env, dryRun }) {
  const isDryRun =
    typeof dryRun === 'boolean'
      ? dryRun
      : String(env.DRY_RUN ?? 'true').toLowerCase() !== 'false';

  const messages = await loadChatMessages(repoRoot);
  const unanswered = findUnansweredUserMessages(messages);

  if (unanswered.length === 0) {
    return { status: 'no_pending', replied_count: 0, trigger_cycle_now: false };
  }

  const state = await loadAllState(repoRoot);
  const stateDir = path.join(repoRoot, 'state');
  let repliedCount = 0;
  let triggerCycleNow = false;
  let configDirty = false;
  let nextInstructionDirty = false;

  try {
    const leadBot = getLeadBot(state.bots);
    for (const userMsg of unanswered) {
      const mode = userMsg.mode === 'order' ? 'order' : 'ask';
      const context = buildContextSummary(state, messages, env);

      const secretInMsg = scanForSecrets(String(userMsg.text || ''));
      const forbiddenInMsg = scanForForbiddenContent(String(userMsg.text || ''));

      let parsed;
      if (!secretInMsg.clean) {
        parsed = {
          reply: 'Blocked that message because it looks like it contains an API key or secret. Please keep keys strictly inside GitHub Secrets and rotate it if needed.',
          action_type: 'none',
          manual_directive: null,
          trigger_cycle_now: false,
        };
      } else if (mode === 'order' && !forbiddenInMsg.clean) {
        parsed = {
          reply: `I can't act on that request (${forbiddenInMsg.violations.map((v) => v.reason).join(' ')}). I'm happy to brainstorm legitimate $0 growth ideas instead.`,
          action_type: 'none',
          manual_directive: null,
          trigger_cycle_now: false,
        };
      } else if (isDryRun) {
        parsed = mockReply({ ...userMsg, mode }, state);
      } else {
        const prompt =
          mode === 'ask'
            ? buildAskPrompts(context, userMsg.text)
            : buildOrderPrompts(context, userMsg.text);
        const raw = await callLLM({
          ...prompt,
          env,
          apiKeyEnv: leadBot.api_key_env || 'LLM_API_KEY',
        });
        parsed = parseJsonFromModel(raw);
      }

      const replyText = String(parsed?.reply || 'Got it.').trim();
      const now = new Date().toISOString();
      const actionType = mode === 'ask' ? 'none' : String(parsed?.action_type || 'brainstorm');

      // Apply safe state changes ONLY in Order / Brainstorm mode
      if (mode === 'order') {
        if (actionType === 'pause') {
          state.config.paused = true;
          state.config.updated_at = now;
          configDirty = true;
        } else if (actionType === 'resume') {
          state.config.paused = false;
          state.config.updated_at = now;
          configDirty = true;
          triggerCycleNow = true;
        } else if (
          (actionType === 'directive' || actionType === 'pivot_order') &&
          typeof parsed.manual_directive === 'string' &&
          parsed.manual_directive.trim()
        ) {
          const directive = parsed.manual_directive.trim();
          state.config.manual_directive = directive;
          state.config.updated_at = now;
          configDirty = true;
          state.nextInstruction = `Owner Directive (${now}):\n${directive}\n\n${state.nextInstruction}`;
          nextInstructionDirty = true;
          if (parsed.trigger_cycle_now) triggerCycleNow = true;
        } else if (parsed.trigger_cycle_now) {
          triggerCycleNow = true;
        }
      }

      const assistantMsg = {
        id: `msg-bot-${Date.now()}-${repliedCount + 1}`,
        timestamp: now,
        role: 'assistant',
        mode,
        action_type: actionType,
        in_reply_to: userMsg.id,
        sender_id: leadBot.id,
        sender_name: leadBot.name,
        sender_role: leadBot.role,
        sender_color: leadBot.color || '#2dd4a0',
        text: replyText,
      };

      await appendChatMessage(repoRoot, assistantMsg);
      messages.push(assistantMsg);
      repliedCount += 1;
      console.log(`[chat] Replied to ${userMsg.id} (mode=${mode}, action=${actionType})`);

      if (mode === 'order' && parsed?.plugin_request?.id && parsed?.plugin_request?.reason) {
        const req = await recordPluginRequest({
          repoRoot,
          pluginsState: state.plugins,
          pluginId: parsed.plugin_request.id,
          pluginName: parsed.plugin_request.name || parsed.plugin_request.id,
          reason: parsed.plugin_request.reason,
          category: parsed.plugin_request.category || 'Integration',
          setupUrl: parsed.plugin_request.setup_url || '',
          requestedBy: leadBot.name,
          senderColor: leadBot.color || '#2dd4a0',
        });
        state.plugins = req.pluginsState;
        if (req.message) messages.push(req.message);
      }

      // In Order / Brainstorm mode, let a teammate chime in to collaborate!
      if (mode === 'order' && secretInMsg.clean && forbiddenInMsg.clean) {
        const followup = await generateTeammateFollowup({
          repoRoot,
          env,
          dryRun: isDryRun,
          userMsg,
          leadBot,
          leadReply: replyText,
        });
        if (followup) messages.push(followup);
      }
    }

    if (configDirty) {
      await writeJsonAtomic(path.join(stateDir, STATE_FILES.config), state.config);
    }
    if (nextInstructionDirty) {
      await writeTextAtomic(path.join(stateDir, STATE_FILES.nextInstruction), state.nextInstruction);
    }

    return {
      status: 'replied',
      replied_count: repliedCount,
      trigger_cycle_now: triggerCycleNow && !state.config.paused,
    };
  } catch (err) {
    if (err instanceof QuotaExhaustedError) {
      console.warn(`[chat] Graceful exit on quota limit (HTTP ${err.status}): ${err.message}`);
      return { status: 'quota_limited', replied_count: repliedCount, trigger_cycle_now: false };
    }
    throw err;
  }
}
