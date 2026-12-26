import type {
  EnqueueApiMutationInput,
  PendingRequest,
} from "./syncQueueTypes";
import type {
  ClaimNextOutboxInput,
  ClaimPointBatchInput,
  OutboxLeaseFence,
  OutboxRecord,
  OutboxStatusBreakdown,
  PointBatchClaim,
  PointBatchLeaseFence,
  ReactivateSupportedOutboxCommandsInput,
  RecoverExpiredOutboxClaimsInput,
  RetryFailedOutboxResult,
} from "./database/outboxRepository";
import type { PointBatchReceiptV1 } from "./pointBatchProtocol";
import type { CompletedHikeSyncProof } from "./completionPublication";

export class OutboxUnavailableError extends Error {
  constructor(message = "Durable offline storage is unavailable on this platform.") {
    super(message);
    this.name = "OutboxUnavailableError";
  }
}

export type LegacyImportEvidence = Readonly<{
  entryIndex: number;
  reason:
    | "legacy_quarantine"
    | "unowned_legacy_entry"
    | "invalid_owner"
    | "invalid_owner_key"
    | "owner_key_mismatch"
    | "malformed_entry"
    | "malformed_queue"
    | "identity_conflict";
  rawEntry: string;
}>;

export type LegacyImportSource = Readonly<{
  sourceKey: string;
  sourceHash: string;
  sourceRaw: string;
  ownerId: string | null;
  importedAt: string;
  mutations: readonly EnqueueApiMutationInput[];
  mutationSources: readonly { entryIndex: number; rawEntry: string }[];
  evidence: readonly LegacyImportEvidence[];
}>;

export interface SyncOutboxAdapter {
  enqueueApiMutation(input: EnqueueApiMutationInput): Promise<PendingRequest>;
  importLegacySource(source: LegacyImportSource): Promise<"imported" | "already_imported">;
  listApiMutations(ownerId: string): Promise<PendingRequest[]>;
  countOutstanding(ownerId: string): Promise<number>;
  getStatusBreakdown(ownerId: string): Promise<OutboxStatusBreakdown>;
  listFailed(ownerId: string, limit?: number): Promise<OutboxRecord[]>;
  retryFailed(ownerId: string, id: string, now: string): Promise<RetryFailedOutboxResult>;
  recoverExpiredClaims(input: RecoverExpiredOutboxClaimsInput): Promise<number>;
  reactivateSupportedCommands(input: ReactivateSupportedOutboxCommandsInput): Promise<number>;
  claimNext(input: ClaimNextOutboxInput): Promise<OutboxRecord | null>;
  claimPointBatch(input: ClaimPointBatchInput): Promise<PointBatchClaim | null>;
  acknowledge(fence: OutboxLeaseFence): Promise<void>;
  acknowledgeRecorderFinalizationGroup(
    fence: OutboxLeaseFence,
    proof: CompletedHikeSyncProof
  ): Promise<void>;
  acknowledgePointBatch(fence: PointBatchLeaseFence, proof: PointBatchReceiptV1): Promise<void>;
  reschedule(fence: OutboxLeaseFence, nextAttemptAt: string, error: string): Promise<void>;
  reschedulePointBatch(
    fence: PointBatchLeaseFence,
    nextAttemptAt: string,
    error: string,
    proofPending: boolean
  ): Promise<void>;
  fail(fence: OutboxLeaseFence, error: string): Promise<void>;
  failPointBatch(fence: PointBatchLeaseFence, error: string): Promise<void>;
}
