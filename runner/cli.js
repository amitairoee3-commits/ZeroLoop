#!/usr/bin/env node
/**
 * ZeroLoop CLI
 *
 * Usage:
 *   node runner/cli.js run-once [--dry-run] [--force]
 *   node runner/cli.js loop [--interval-minutes=240]
 *   node runner/cli.js status
 *   node runner/cli.js verify-ledger
 *   node runner/cli.js build-index
 *   node runner/cli.js pause | resume
 *   node runner/cli.js directive "Focus on developer SEO tools"
 *   node runner/cli.js log-revenue --amount=19 --source=Gumroad --ref=ORD-101 [--note="First pack sale"]
 *   node runner/cli.js approve <approval-id>
 *   node runner/cli.js reject <approval-id> [--reason="Not needed"]
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { processPendingChat } from './chat.js';
import { runCycle } from './engine.js';
import { executeApprovedActions } from './executor.js';
import { runTeamHuddle } from './team.js';
import {
  commitApprovedSpend,
  evaluateSpendPermission,
  logVerifiedRevenue,
  releasePendingSpend,
  validateLedgerInvariant,
} from './ledger.js';
import {
  loadAllState,
  rebuildArtifactsIndex,
  STATE_FILES,
  writeJsonAtomic,
} from './state.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, '..');

function parseFlags(args) {
  const positional = [];
  const flags = {};
  for (const arg of args) {
    if (arg.startsWith('--')) {
      const [key, ...rest] = arg.slice(2).split('=');
      flags[key] = rest.length > 0 ? rest.join('=') : true;
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const [command = 'status', ...rest] = process.argv.slice(2);
  const { positional, flags } = parseFlags(rest);
  const repoRoot = flags.root ? path.resolve(String(flags.root)) : DEFAULT_ROOT;
  const stateDir = path.join(repoRoot, 'state');

  switch (command) {
    case 'execute-approved': {
      const dryRun = flags['dry-run'] ? true : String(process.env.DRY_RUN ?? 'true').toLowerCase() !== 'false';
      const state = await loadAllState(repoRoot);
      const res = await executeApprovedActions({ repoRoot, state, env: process.env, dryRun });
      console.log(`[zeroloop] execute-approved count=${res.executed.length}`);
      break;
    }

    case 'team-huddle': {
      const dryRun = flags['dry-run'] ? true : undefined;
      const res = await runTeamHuddle({
        repoRoot,
        env: process.env,
        dryRun,
        topic: flags.topic ? String(flags.topic) : null,
        turns: flags.turns ? Number(flags.turns) : undefined,
      });
      console.log(`[zeroloop] team-huddle status=${res.status} turns=${res.turns_posted}`);
      break;
    }

    case 'reply-chat': {
      const dryRun = flags['dry-run'] ? true : undefined;
      const res = await processPendingChat({ repoRoot, env: process.env, dryRun });
      console.log(`[zeroloop] chat status=${res.status} replied=${res.replied_count} trigger_cycle=${res.trigger_cycle_now}`);
      if (res.trigger_cycle_now && !flags['no-cycle']) {
        await runCycle({ repoRoot, env: process.env, dryRun, force: Boolean(flags.force) });
      }
      break;
    }

    case 'heartbeat': {
      const dryRun = flags['dry-run'] ? true : undefined;
      const preState = await loadAllState(repoRoot);
      await executeApprovedActions({
        repoRoot,
        state: preState,
        env: process.env,
        dryRun: typeof dryRun === 'boolean' ? dryRun : String(process.env.DRY_RUN ?? 'true').toLowerCase() !== 'false',
      });
      const chatRes = await processPendingChat({ repoRoot, env: process.env, dryRun });
      if (chatRes.status === 'quota_limited') {
        process.exit(0);
      }
      if (flags['chat-only'] && !chatRes.trigger_cycle_now) {
        break;
      }
      await runTeamHuddle({ repoRoot, env: process.env, dryRun });
      const result = await runCycle({
        repoRoot,
        env: process.env,
        dryRun,
        force: Boolean(flags.force),
      });
      if (result.status === 'quota_limited') {
        console.log('[zeroloop] Exiting 0 so cron waits cleanly until quota resets.');
        process.exit(0);
      }
      break;
    }

    case 'run-once': {
      const dryRun = flags['dry-run'] ? true : undefined;
      const result = await runCycle({
        repoRoot,
        env: process.env,
        dryRun,
        force: Boolean(flags.force),
      });
      if (result.status === 'quota_limited') {
        console.log('[zeroloop] Exiting 0 so cron waits cleanly until quota resets.');
        process.exit(0);
      }
      break;
    }

    case 'loop': {
      const state = await loadAllState(repoRoot);
      const minutes = Number(
        flags['interval-minutes'] ||
          process.env.LOOP_INTERVAL_MINUTES ||
          state.config.cycle_interval_minutes ||
          15
      );
      const intervalMs = Math.max(1, minutes) * 60_000;
      console.log(`[zeroloop] Starting continuous loop (every ${minutes} min). Press Ctrl+C to stop.`);
      while (true) {
        await processPendingChat({ repoRoot, env: process.env, dryRun: flags['dry-run'] ? true : undefined });
        const res = await runCycle({ repoRoot, env: process.env, dryRun: flags['dry-run'] ? true : undefined });
        if (res.status === 'paused') {
          console.log('[zeroloop] Engine is paused. Listening for chat messages.');
        }
        await sleep(intervalMs);
      }
    }

    case 'status': {
      const state = await loadAllState(repoRoot);
      const ledgerCheck = validateLedgerInvariant(state.ledger);
      const pending = state.approvalQueue.items.filter((i) => i.status === 'pending');
      console.log('=== ZeroLoop Status ===');
      console.log(`Kill Switch:       ${state.config.paused ? 'PAUSED' : 'ACTIVE'}`);
      console.log(`Total Cycles:      ${state.metrics.total_cycles}`);
      console.log(`Active Experiment: ${state.experiments.active_experiment_id || 'none'}`);
      console.log(`Starting Capital:  $${state.ledger.starting_capital_usd.toFixed(2)}`);
      console.log(`Verified Revenue:  $${state.ledger.verified_revenue_usd.toFixed(2)}`);
      console.log(`Spent / Pending:   $${state.ledger.spent_usd.toFixed(2)} / $${state.ledger.pending_spend_usd.toFixed(2)}`);
      console.log(`Unlocked Budget:   $${state.ledger.unlocked_budget_usd.toFixed(2)} (${ledgerCheck.valid ? 'invariant OK' : 'INVALID!'})`);
      console.log(`Pending Approvals: ${pending.length}`);
      break;
    }

    case 'verify-ledger': {
      const state = await loadAllState(repoRoot);
      const check = validateLedgerInvariant(state.ledger);
      if (!check.valid) {
        console.error('[verify-ledger] FAILED:', check.errors.join('; '));
        process.exit(1);
      }
      console.log(`[verify-ledger] OK — unlocked_budget_usd = $${check.expected_unlocked_usd.toFixed(2)}`);
      break;
    }

    case 'build-index': {
      const index = await rebuildArtifactsIndex(repoRoot);
      console.log(`[build-index] Indexed ${index.workspace_count} workspace(s), ${index.total_files} file(s).`);
      break;
    }

    case 'pause':
    case 'resume': {
      const state = await loadAllState(repoRoot);
      state.config.paused = command === 'pause';
      state.config.updated_at = new Date().toISOString();
      await writeJsonAtomic(path.join(stateDir, STATE_FILES.config), state.config);
      console.log(`[zeroloop] Engine is now ${state.config.paused ? 'PAUSED' : 'RESUMED'}.`);
      break;
    }

    case 'directive': {
      const text = positional.join(' ').trim();
      const state = await loadAllState(repoRoot);
      state.config.manual_directive = text;
      state.config.updated_at = new Date().toISOString();
      await writeJsonAtomic(path.join(stateDir, STATE_FILES.config), state.config);
      console.log(text ? `[zeroloop] Manual directive updated.` : `[zeroloop] Manual directive cleared.`);
      break;
    }

    case 'log-revenue': {
      const amountUsd = Number(flags.amount);
      const source = String(flags.source || '');
      const referenceId = String(flags.ref || `manual-${Date.now()}`);
      const note = String(flags.note || '');
      const state = await loadAllState(repoRoot);
      const { ledger, transaction } = logVerifiedRevenue(state.ledger, {
        amountUsd,
        source,
        referenceId,
        note,
        verificationType: flags.webhook ? 'payment_webhook' : 'user_dashboard',
      });
      state.metrics.verified_revenue_usd = ledger.verified_revenue_usd;
      state.metrics.updated_at = ledger.updated_at;
      await Promise.all([
        writeJsonAtomic(path.join(stateDir, STATE_FILES.ledger), ledger),
        writeJsonAtomic(path.join(stateDir, STATE_FILES.metrics), state.metrics),
      ]);
      console.log(`[log-revenue] Logged $${transaction.amount_usd.toFixed(2)} from ${transaction.source}. Unlocked budget: $${ledger.unlocked_budget_usd.toFixed(2)}`);
      break;
    }

    case 'approve':
    case 'reject': {
      const id = positional[0];
      if (!id) throw new Error(`Usage: node runner/cli.js ${command} <approval-id>`);
      const state = await loadAllState(repoRoot);
      const item = state.approvalQueue.items.find((i) => i.id === id);
      if (!item) throw new Error(`Approval item not found: ${id}`);
      if (item.status !== 'pending') throw new Error(`Item ${id} is already ${item.status}.`);

      const now = new Date().toISOString();
      if (command === 'approve') {
        const approvalRecord = { ...item, status: 'approved', approved_by: 'human', decided_at: now };
        if (Number(item.estimated_cost_usd) > 0) {
          const check = evaluateSpendPermission(
            { ...state.ledger, pending_spend_usd: 0, unlocked_budget_usd: state.ledger.unlocked_budget_usd + Number(item.estimated_cost_usd) },
            Number(item.estimated_cost_usd),
            approvalRecord
          );
          if (!check.allowed) throw new Error(`Spend blocked by ledger guard: ${check.reason}`);
          const committed = commitApprovedSpend(state.ledger, {
            amountUsd: Number(item.estimated_cost_usd),
            approvalRecord,
            description: item.title,
            experimentId: item.experiment_id,
            timestamp: now,
          });
          await writeJsonAtomic(path.join(stateDir, STATE_FILES.ledger), committed.ledger);
        }
        item.status = 'approved';
        item.approved_by = 'human';
        item.decided_at = now;
      } else {
        if (Number(item.estimated_cost_usd) > 0) {
          const released = releasePendingSpend(state.ledger, {
            amountUsd: Number(item.estimated_cost_usd),
            approvalId: item.id,
            reason: String(flags.reason || 'Rejected by human via CLI'),
            timestamp: now,
          });
          await writeJsonAtomic(path.join(stateDir, STATE_FILES.ledger), released.ledger);
        }
        item.status = 'rejected';
        item.approved_by = 'human';
        item.decided_at = now;
        item.rejection_reason = String(flags.reason || '');
      }

      state.approvalQueue.updated_at = now;
      await writeJsonAtomic(path.join(stateDir, STATE_FILES.approvalQueue), state.approvalQueue);
      console.log(`[zeroloop] ${id} marked ${item.status.toUpperCase()}.`);
      break;
    }

    default:
      console.error(`Unknown command: ${command}`);
      process.exit(1);
  }
}

main().catch((err) => {
  console.error(`[zeroloop] ERROR: ${err.message}`);
  process.exit(1);
});
