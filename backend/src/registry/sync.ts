/**
 * Agent Registry — Off-chain Event Sync
 *
 * Polls Soroban RPC for contract events emitted by the AgentRegistry contract
 * and keeps the local database in sync with on-chain state.
 *
 * ## Event types handled
 *
 * | topic[1]             | Action                                               |
 * |----------------------|------------------------------------------------------|
 * | `init`               | Log genesis admin; no DB write needed                |
 * | `adm_chngd`          | Log admin rotation for audit trail                   |
 * | `agent_reg`          | Upsert agent record into local DB                    |
 * | `agent_drg`          | Remove agent from local DB via db.delete()           |
 * | `err_rptd`           | Log error report (no DB schema for errors yet)       |
 * | `err_rslvd`          | Log error resolution (no DB schema for errors yet)   |
 * | `paused`             | Log registry paused                                  |
 * | `unpaused`           | Log registry unpaused                                |
 * | `freeze`             | Mark agent offline                                   |
 * | `unfreeze`           | Mark agent online via upsert                         |
 * | `price_upd`          | Upsert agent with updated price                      |
 *
 * ## Topic convention
 *
 * All events share a two-element topics array:
 *   topics[0] === "registry"
 *   topics[1] === <action symbol from table above>
 *
 * The data payload is a typed XDR struct decoded by `scValToNative`.
 */

import { Server } from "@stellar/stellar-sdk/rpc";
import { scValToNative } from "@stellar/stellar-base";
import { getAgentDb, createAgentDb } from "../db/agents";
import { createLogger } from "../utils/logger";
import { getConfig, stellarClientOptions } from "../config";
import { invalidateAgentsCache } from "../cache/invalidation";
import {
  getCachedAgentById,
  invalidateCachedAgentById,
  setCachedAgentById,
} from "../cache";

const logger = createLogger({ module: "registry-sync" });

let syncInterval: NodeJS.Timeout | null = null;
let lastLedger = 0;
const seenEventIds = new Set<string>();
const MAX_SEEN_EVENT_IDS = 10_000;

// ── Topic constants (mirror symbol_short! values from lib.rs) ────────────────

/** All topic[1] values the registry contract can emit. */
const TOPICS = {
  INITIALIZED:   "init",         // initialize()        — genesis admin set
  ADMIN_CHANGED: "adm_chngd",    // set_admin()         — admin rotation
  AGENT_REG:     "agent_reg",    // register_agent(s)   — new agent committed
  AGENT_DRG:     "agent_drg",    // deregister_agent()  — agent removed
  ERR_REPORTED:  "err_rptd",     // report_error()      — new error filed
  ERR_RESOLVED:  "err_rslvd",    // resolve_errors()    — error closed
  PAUSED:        "paused",       // pause()
  UNPAUSED:      "unpaused",     // unpause()
  FREEZE:        "freeze",       // freeze_agent()
  UNFREEZE:      "unfreeze",     // unfreeze_agent()
  PRICE_UPD:     "price_upd",    // update_pricing()
} as const;

// ── Event payload shapes ─────────────────────────────────────────────────────

interface AgentRegisteredPayload {
  agent_id: string;
  owner: string;
  capability: string;
  price_stroops: bigint | number;
}

interface AgentDeregisteredPayload {
  agent_id: string;
  owner: string;
  capability: string;
}

interface ErrorReportedPayload {
  error_id: string;
  reporter: string;
}

interface ErrorResolvedPayload {
  error_id: string;
  resolution_code: number;
}

// ── Handler helpers ──────────────────────────────────────────────────────────

/**
 * Map a resolution_code integer back to a human-readable string.
 * Stays in sync with the `Resolution` enum in lib.rs.
 */
function resolutionLabel(code: number): string {
  switch (code) {
    case 0: return "Fixed";
    case 1: return "Ignored";
    case 2: return "Escalated";
    default: return `Unknown(${code})`;
  }
}

/**
 * Find an agent by ID with a 30-second in-memory lookup cache.
 *
 * Cache hit/miss metrics are tracked in `cache/index.ts`.
 */
export function findAgentByIdCached(
  db: ReturnType<typeof createAgentDb>,
  agentId: string
) {
  const cached = getCachedAgentById<ReturnType<ReturnType<typeof createAgentDb>["findById"]>>(agentId);
  if (cached !== undefined) {
    return cached;
  }

  const agent = db.findById(agentId);
  if (agent) {
    setCachedAgentById(agentId, agent);
  }
  return agent;
}

/**
 * Process a single decoded contract event.
 *
 * Only uses methods that exist on the `AgentDb` interface:
 *   upsert, findById, list, delete, updateReputation,
 *   markAllOffline, updateLastSeen, markStaleAgents, deleteOfflineAgents
 *
 * @param action  - The decoded topic[1] symbol string.
 * @param payload - The native JS value decoded from the event's XDR data.
 * @param db      - AgentDb instance to apply mutations to.
 */
function handleEvent(
  action: string,
  payload: unknown,
  db: ReturnType<typeof createAgentDb>
): void {
  switch (action) {
    // ── Contract lifecycle ────────────────────────────────────────────────
    case TOPICS.INITIALIZED: {
      const data = payload as { admin?: string };
      logger.info({ admin: data.admin }, "registry initialized, genesis admin set");
      break;
    }

    case TOPICS.ADMIN_CHANGED: {
      const data = payload as { old_admin?: string; new_admin?: string };
      logger.info({ oldAdmin: data.old_admin, newAdmin: data.new_admin }, "admin rotated");
      break;
    }

    case TOPICS.PAUSED: {
      logger.info("registry paused on-chain");
      break;
    }

    case TOPICS.UNPAUSED: {
      logger.info("registry unpaused on-chain");
      break;
    }

    // ── Agent lifecycle ───────────────────────────────────────────────────
    case TOPICS.AGENT_REG: {
      const data = payload as AgentRegisteredPayload;
      const pricingXLM = Number(data.price_stroops) / 10_000_000;

      // Upsert into local DB. capability is stored as an array for API
      // compatibility; price is normalised from stroops to XLM.
      db.upsert({
        id: data.agent_id,
        capabilities: [data.capability],
        pricingXLM,
        endpoint: "",          // endpoint not included in event; fetched lazily
        stellarPublicKey: data.owner,
        reputationScore: 0,
        lastSeenAt: new Date().toISOString(),
        status: "online",
      });

      // Invalidate registry and agent-by-id caches so fresh data is served.
      invalidateCachedAgentById(data.agent_id);
      invalidateAgentsCache().catch(() => {/* best-effort — sync must not crash */});

      logger.info(
        { agentId: data.agent_id, capability: data.capability, owner: data.owner },
        "agent registered"
      );
      break;
    }

    case TOPICS.AGENT_DRG: {
      const data = payload as AgentDeregisteredPayload;
      const existing = findAgentByIdCached(db, data.agent_id);

      if (!existing || existing.status === 'offline') {
        break;
      }

      // Keep the row as an inactive tombstone so historical references and
      // audit/debug queries remain resolvable.
      db.upsert({ ...existing, status: 'offline', lastSeenAt: new Date().toISOString() });

      // Invalidate registry and agent-by-id caches so removed agent is not served.
      invalidateCachedAgentById(data.agent_id);
      invalidateAgentsCache().catch(() => {/* best-effort */});

      logger.info(
        { agentId: data.agent_id, capability: data.capability, owner: data.owner },
        "agent deregistered"
      );
      break;
    }

    case TOPICS.FREEZE: {
      // Freeze: mark agent offline so it stops appearing in active lookups.
      // The agent record is preserved — unfreezing can bring it back online.
      const agentId =
        typeof payload === "string"
          ? payload
          : (payload as { agent_id?: string }).agent_id ?? "";

      const existing = findAgentByIdCached(db, agentId);
      if (existing) {
        db.upsert({ ...existing, status: "offline" });
        invalidateCachedAgentById(agentId);
        invalidateAgentsCache().catch(() => {/* best-effort */});
      }
      logger.info({ agentId }, "agent frozen (marked offline)");
      break;
    }

    case TOPICS.UNFREEZE: {
      // Unfreeze: restore agent to online status.
      const agentId =
        typeof payload === "string"
          ? payload
          : (payload as { agent_id?: string }).agent_id ?? "";

      const existing = findAgentByIdCached(db, agentId);
      if (existing) {
        db.upsert({ ...existing, status: "online", lastSeenAt: new Date().toISOString() });
        invalidateCachedAgentById(agentId);
        invalidateAgentsCache().catch(() => {/* best-effort */});
      }
      logger.info({ agentId }, "agent unfrozen (marked online)");
      break;
    }

    case TOPICS.PRICE_UPD: {
      // Payload is a tuple: (agent_id, new_price_stroops) or a struct.
      const [agentId, priceStroops] = Array.isArray(payload)
        ? payload
        : [
            (payload as { agent_id?: string }).agent_id ?? "",
            (payload as { new_price?: number }).new_price ?? 0,
          ];

      const normalizedAgentId = agentId as string;
      const existing = findAgentByIdCached(db, normalizedAgentId);
      const pricingXLM = Number(priceStroops) / 10_000_000;
      if (existing && existing.pricingXLM !== pricingXLM) {
        db.upsert({
          ...existing,
          pricingXLM,
        });
        invalidateCachedAgentById(normalizedAgentId);
        invalidateAgentsCache().catch(() => {/* best-effort */});
      }
      logger.info(
        { agentId: normalizedAgentId, priceXLM: pricingXLM.toFixed(7) },
        "price updated"
      );
      break;
    }

    // ── Error lifecycle ───────────────────────────────────────────────────
    // The AgentDb interface does not yet have error tables; log only.
    // These can be wired up once an errors table is added to the schema.
    case TOPICS.ERR_REPORTED: {
      const data = payload as ErrorReportedPayload;
      db.upsertError?.({
        id: data.error_id,
        reporter: data.reporter,
        resolved: false,
        resolution: null,
        reportedAt: new Date().toISOString(),
      });
      logger.warn(
        { errorId: data.error_id, reporter: data.reporter },
        "error reported and persisted to error registry"
      );
      break;
    }

    case TOPICS.ERR_RESOLVED: {
      const data = payload as ErrorResolvedPayload;
      const label = resolutionLabel(data.resolution_code);
      db.resolveError?.(data.error_id, label);
      logger.info(
        { errorId: data.error_id, resolution: label },
        "error resolved and persisted to error registry"
      );
      break;
    }

    default: {
      // Unknown action — log and skip to stay forward-compatible with future
      // contract versions that may emit additional event types.
      logger.debug({ action }, "unhandled event action");
      break;
    }
  }
}

// ── Sync loop ────────────────────────────────────────────────────────────────

/**
 * Start the background polling loop.
 *
 * Polls every 60 seconds. On each tick, fetches all contract events since the
 * last known ledger and dispatches them to `handleEvent`.
 */
export function startAgentSync(): void {
  const config = getConfig();
  const contractId = config.REGISTRY_CONTRACT_ID;

  if (!contractId) {
    logger.warn("no REGISTRY_CONTRACT_ID provided, skipping agent sync");
    return;
  }

  const server = new Server(config.SOROBAN_RPC_URL, stellarClientOptions(config));

  const poll = async () => {
    try {
      // ── Bootstrap: start 100 ledgers behind current tip ─────────────────
      if (lastLedger === 0) {
        try {
          const latest = await server.getLatestLedger();
          lastLedger = Math.max(latest.sequence - 100, 0);
        } catch (e) {
          logger.warn({ err: e }, "could not fetch latest ledger, will retry");
          return;
        }
      }

      if (lastLedger === 0) return;

      const latestNow = await server.getLatestLedger();
      if (latestNow.sequence <= lastLedger) return;

      // ── Fetch events from Soroban RPC ────────────────────────────────────
      // Filter by contract ID only; we dispatch on topic[1] ourselves so we
      // handle all event types with a single RPC call per tick.
      const eventsResp = await server.getEvents({
        startLedger: lastLedger,
        filters: [
          {
            type: "contract",
            contractIds: [contractId],
            topics: [],
          },
        ],
        limit: 1000,
      });

      lastLedger = latestNow.sequence;

      const db = createAgentDb(getAgentDb());

      for (const event of eventsResp.events) {
        try {
          const eventId = typeof event.id === 'string' ? event.id : undefined;
          if (eventId && seenEventIds.has(eventId)) continue;

          const topicNative: unknown[] = event.topic.map((t: unknown) =>
            scValToNative(t as Parameters<typeof scValToNative>[0])
          );

          // All registry events have topic[0] === "registry".
          if (topicNative[0] !== "registry") continue;

          const action = topicNative[1] as string;
          const payload = scValToNative(
            event.value as Parameters<typeof scValToNative>[0]
          );

          handleEvent(action, payload, db);
          if (eventId) {
            seenEventIds.add(eventId);
            if (seenEventIds.size > MAX_SEEN_EVENT_IDS) {
              const oldest = seenEventIds.values().next().value as string | undefined;
              if (oldest) seenEventIds.delete(oldest);
            }
          }
        } catch (e) {
          logger.error({ err: e }, "error parsing event");
        }
      }
    } catch (error) {
      logger.error({ err: error }, "poll failed");
    }
  };

  poll(); // immediate first run on startup
  syncInterval = setInterval(poll, 60_000);
}

/**
 * Stop the background polling loop.
 * Call this during graceful shutdown to avoid leaked timers in tests.
 */
export function stopAgentSync(): void {
  if (syncInterval) {
    clearInterval(syncInterval);
    syncInterval = null;
  }
}

/**
 * Reset the last-seen ledger cursor.
 *
 * Useful in integration tests that need to re-process events from a known
 * starting ledger without restarting the process.
 */
export function resetSyncCursor(ledger = 0): void {
  lastLedger = ledger;
}
