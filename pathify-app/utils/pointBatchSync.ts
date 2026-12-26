import type { PointBatchClaim } from "./database/outboxRepository";
import type { AuthenticatedSyncTransport } from "./authenticatedSyncTransport";
import {
  MAX_POINT_BATCH_SIZE,
  parseHikeSyncState,
  parsePointBatchAck,
  pointBatchReceiptMatches,
  type PointBatchReceiptV1,
} from "./pointBatchProtocol";

export type PointBatchDispatchOutcome =
  | Readonly<{ kind: "success"; status: number; proof: PointBatchReceiptV1 }>
  | Readonly<{ kind: "retryable"; error: string; status?: number }>
  | Readonly<{ kind: "permanent"; error: string; status: number }>
  | Readonly<{ kind: "owner_changed"; error: string }>;

export type SyncPointBatchHandler = (
  claim: PointBatchClaim
) => Promise<PointBatchDispatchOutcome>;

const MAX_RECONCILIATION_PAGES = 200;

function rangesOverlap(
  firstA: number,
  lastA: number,
  firstB: number,
  lastB: number
): boolean {
  return firstA <= lastB && firstB <= lastA;
}

function statusFailure(
  phase: "reconcile" | "submit",
  outcome: Exclude<Awaited<ReturnType<AuthenticatedSyncTransport["send"]>>, { kind: "success" }>
): PointBatchDispatchOutcome {
  if (outcome.kind === "owner_changed" || outcome.kind === "retryable") return outcome;
  return {
    kind: "permanent",
    status: outcome.status,
    error: `point_batch_${phase}_http_status:${outcome.status}`,
  };
}

/**
 * Explicit PATH-033 protocol handler. It never accepts an arbitrary endpoint or
 * method: persisted batches can only reconcile and POST through these two routes.
 */
export function createPointBatchSyncHandler(
  transport: AuthenticatedSyncTransport
): SyncPointBatchHandler {
  return async (claim): Promise<PointBatchDispatchOutcome> => {
    const { batch, hikeId, ownerId } = claim;
    const endpoint = `/hike/hikes/${encodeURIComponent(hikeId)}`;
    // Start at the first immutable receipt boundary. This deliberately proves
    // the server's contiguous prefix and exercises the bounded cursor contract
    // instead of assuming a locally completed predecessor is still present.
    let cursor: number | undefined;

    for (let pageNumber = 0; pageNumber < MAX_RECONCILIATION_PAGES; pageNumber += 1) {
      const reconcile = await transport.send({
        ownerId,
        method: "GET",
        endpoint: `${endpoint}/sync-state`,
        query: {
          ...(cursor === undefined ? {} : { after_sequence: cursor }),
          limit: MAX_POINT_BATCH_SIZE,
        },
        expectJson: true,
      });
      if (reconcile.kind !== "success") return statusFailure("reconcile", reconcile);

      let state;
      try {
        state = parseHikeSyncState(reconcile.data);
      } catch {
        return {
          kind: "retryable",
          status: reconcile.status,
          error: "point_batch_sync_state_invalid",
        };
      }
      if (state.client_hike_id !== hikeId.toLowerCase()) {
        return {
          kind: "permanent",
          status: 409,
          error: "point_batch_sync_state_hike_conflict",
        };
      }

      const expectedFirst = cursor === undefined ? 0 : cursor + 1;
      if (state.receipts.length > 0 && state.receipts[0].first_sequence !== expectedFirst) {
        return {
          kind: "permanent",
          status: 409,
          error: "point_batch_reconciliation_gap",
        };
      }
      for (const receipt of state.receipts) {
        if (receipt.batch_id === batch.batch_id) {
          return pointBatchReceiptMatches(batch, receipt)
            ? { kind: "success", status: reconcile.status, proof: receipt }
            : {
              kind: "permanent",
              status: 409,
              error: "point_batch_identity_conflict",
            };
        }
        if (rangesOverlap(
          receipt.first_sequence,
          receipt.last_sequence,
          batch.first_sequence,
          batch.last_sequence
        )) {
          return {
            kind: "permanent",
            status: 409,
            error: "point_batch_range_conflict",
          };
        }
      }

      if (state.has_more) {
        const nextCursor = state.continuation_after_sequence;
        if (nextCursor === null || nextCursor <= (cursor ?? -1)) {
          return {
            kind: "permanent",
            status: 409,
            error: "point_batch_reconciliation_cursor_conflict",
          };
        }
        cursor = nextCursor;
        continue;
      }

      if (state.next_sequence > batch.first_sequence) {
        return {
          kind: "permanent",
          status: 409,
          error: "point_batch_server_proof_missing",
        };
      }
      if (state.next_sequence < batch.first_sequence) {
        return {
          kind: "permanent",
          status: 409,
          error: "point_batch_server_prefix_behind",
        };
      }
      if (["synced", "discarded", "deleted"].includes(state.lifecycle)) {
        return {
          kind: "permanent",
          status: 409,
          error: "point_batch_hike_terminal",
        };
      }

      const submitted = await transport.send({
        ownerId,
        method: "POST",
        endpoint: `${endpoint}/point-batches`,
        body: batch,
        expectJson: true,
      });
      if (submitted.kind !== "success") return statusFailure("submit", submitted);
      let proof;
      try {
        proof = parsePointBatchAck(submitted.data);
      } catch {
        // A 2xx with an unreadable acknowledgement may already be committed.
        // Preserve the stable batch and reconcile its receipt on the next run.
        return {
          kind: "retryable",
          status: submitted.status,
          error: "point_batch_ack_invalid",
        };
      }
      if (!pointBatchReceiptMatches(batch, proof)) {
        return {
          kind: "permanent",
          status: 409,
          error: "point_batch_ack_conflict",
        };
      }
      return { kind: "success", status: submitted.status, proof };
    }

    return {
      kind: "permanent",
      status: 409,
      error: "point_batch_reconciliation_page_limit",
    };
  };
}
