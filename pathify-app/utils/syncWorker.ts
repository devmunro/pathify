import type {
  ClaimNextOutboxInput,
  ClaimPointBatchInput,
  OutboxLeaseFence,
  OutboxRecord,
  PointBatchClaim,
  PointBatchLeaseFence,
  ReactivateSupportedOutboxCommandsInput,
  RecoverExpiredOutboxClaimsInput,
} from "./database/outboxRepository";
import type { OutboxCommandKind } from "./database/outboxCodec";
import type { PointBatchReceiptV1 } from "./pointBatchProtocol";
import type { SyncPointBatchHandler } from "./pointBatchSync";
import type { SyncProcessResult, SyncQueueNotification } from "./syncManagerTypes";
import type { CompletedHikeSyncProof } from "./completionPublication";

export type SyncDispatchOutcome =
  | Readonly<{
      kind: "success";
      status: number;
      data?: unknown;
      acknowledgement?: Readonly<{
        kind: "recorder_finalization_v2";
        proof: CompletedHikeSyncProof;
      }>;
    }>
  | Readonly<{ kind: "retryable"; error: string; status?: number }>
  | Readonly<{ kind: "permanent"; error: string; status: number }>
  | Readonly<{ kind: "owner_changed"; error: string }>;

export type SyncCommandHandler = (record: OutboxRecord) => Promise<SyncDispatchOutcome>;
export type SyncCommandRegistry = Partial<Record<OutboxCommandKind, SyncCommandHandler>>;

export interface SyncWorkerOutbox {
  recoverExpiredClaims(input: RecoverExpiredOutboxClaimsInput): Promise<number>;
  reactivateSupportedCommands(input: ReactivateSupportedOutboxCommandsInput): Promise<number>;
  claimNext(input: ClaimNextOutboxInput): Promise<OutboxRecord | null>;
  claimPointBatch(input: ClaimPointBatchInput): Promise<PointBatchClaim | null>;
  acknowledge(fence: OutboxLeaseFence): Promise<void>;
  acknowledgeRecorderFinalizationGroup?(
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
  countOutstanding(ownerId: string): Promise<number>;
}

export type SyncWorkerMutex = {
  active: { ownerId: string; result: Promise<SyncProcessResult> } | null;
};

const GLOBAL_MUTEX_KEY = "__pathify_sync_worker_mutex_v1__";

export function getGlobalSyncWorkerMutex(): SyncWorkerMutex {
  const globalRecord = globalThis as typeof globalThis & {
    [GLOBAL_MUTEX_KEY]?: SyncWorkerMutex;
  };
  globalRecord[GLOBAL_MUTEX_KEY] ??= { active: null };
  return globalRecord[GLOBAL_MUTEX_KEY];
}

export type SerialSyncWorkerDependencies = Readonly<{
  outbox: SyncWorkerOutbox;
  registry: SyncCommandRegistry;
  pointBatchHandler?: SyncPointBatchHandler;
  isOwnerCurrent(ownerId: string): Promise<boolean>;
  isAppActive(): boolean;
  isNetworkReachable(): Promise<boolean>;
  now(): number;
  random(): number;
  createLeaseToken(): string;
  createBatchId?(): string;
  publish?(notification: SyncQueueNotification): void;
  mutex?: SyncWorkerMutex;
  leaseDurationMs?: number;
  retryBaseMs?: number;
  retryCapMs?: number;
  maxCommandsPerRun?: number;
}>;

const DEFAULT_LEASE_DURATION_MS = 30_000;
const DEFAULT_RETRY_BASE_MS = 1_000;
const DEFAULT_RETRY_CAP_MS = 5 * 60_000;
const DEFAULT_MAX_COMMANDS_PER_RUN = 100;

function safeMachineError(value: string, fallback: string): string {
  return /^[a-z0-9][a-z0-9_:-]{0,255}$/.test(value) ? value : fallback;
}

function canonicalTime(timestamp: number): string {
  if (!Number.isFinite(timestamp)) throw new Error("Sync worker clock returned a non-finite timestamp.");
  return new Date(timestamp).toISOString();
}

export function calculateFullJitterDelay(
  attemptCount: number,
  baseMs: number,
  capMs: number,
  randomValue: number
): number {
  if (!Number.isSafeInteger(attemptCount) || attemptCount < 1) {
    throw new Error("Sync retry attempts must be positive integers.");
  }
  if (!Number.isFinite(baseMs) || baseMs < 1 || !Number.isFinite(capMs) || capMs < baseMs) {
    throw new Error("Sync retry bounds are invalid.");
  }
  if (!Number.isFinite(randomValue) || randomValue < 0 || randomValue >= 1) {
    throw new Error("Sync retry randomness must be in the range [0, 1).");
  }
  const exponent = Math.min(attemptCount - 1, 30);
  const ceiling = Math.min(capMs, baseMs * 2 ** exponent);
  return Math.floor(randomValue * ceiling);
}

function leaseFence(record: OutboxRecord, updatedAt: string): OutboxLeaseFence {
  if (!record.leaseToken || record.status !== "processing") {
    throw new Error(`Claimed outbox command ${record.id} has no active lease.`);
  }
  return {
    ownerId: record.ownerId,
    id: record.id,
    leaseToken: record.leaseToken,
    attemptCount: record.attemptCount,
    updatedAt,
  };
}

function pointBatchFence(
  claim: PointBatchClaim,
  leaseToken: string,
  updatedAt: string
): PointBatchLeaseFence {
  if (
    claim.records.length < 1
    || claim.records.some((record) => (
      record.status !== "processing"
      || record.leaseToken !== leaseToken
      || record.ownerId !== claim.ownerId
    ))
  ) {
    throw new Error(`Claimed point batch ${claim.batch.batch_id} has an invalid active lease.`);
  }
  return {
    ownerId: claim.ownerId,
    batchId: claim.batch.batch_id,
    leaseToken,
    members: claim.records.map((record) => ({
      id: record.id,
      attemptCount: record.attemptCount,
    })),
    updatedAt,
  };
}

function pointBatchAttemptCount(claim: PointBatchClaim): number {
  return Math.max(...claim.records.map((record) => record.attemptCount));
}

export class SerialSyncWorker {
  private readonly mutex: SyncWorkerMutex;
  private readonly leaseDurationMs: number;
  private readonly retryBaseMs: number;
  private readonly retryCapMs: number;
  private readonly maxCommandsPerRun: number;

  constructor(private readonly dependencies: SerialSyncWorkerDependencies) {
    this.mutex = dependencies.mutex ?? getGlobalSyncWorkerMutex();
    this.leaseDurationMs = dependencies.leaseDurationMs ?? DEFAULT_LEASE_DURATION_MS;
    this.retryBaseMs = dependencies.retryBaseMs ?? DEFAULT_RETRY_BASE_MS;
    this.retryCapMs = dependencies.retryCapMs ?? DEFAULT_RETRY_CAP_MS;
    this.maxCommandsPerRun = dependencies.maxCommandsPerRun ?? DEFAULT_MAX_COMMANDS_PER_RUN;
    if (!Number.isFinite(this.leaseDurationMs) || this.leaseDurationMs < 1) {
      throw new Error("Sync lease duration must be positive.");
    }
    if (!Number.isSafeInteger(this.maxCommandsPerRun) || this.maxCommandsPerRun < 1) {
      throw new Error("Sync run limit must be a positive integer.");
    }
  }

  async processQueue(ownerId: string): Promise<SyncProcessResult> {
    const active = this.mutex.active;
    if (active) {
      if (active.ownerId === ownerId) return active.result;
      const ownerCurrent = await this.dependencies.isOwnerCurrent(ownerId);
      const remaining = ownerCurrent ? await this.dependencies.outbox.countOutstanding(ownerId) : 0;
      return {
        attempted: 0,
        synced: 0,
        remaining,
        recovered: 0,
        status: "busy",
        reason: "worker_busy",
      };
    }

    const result = this.run(ownerId).then((outcome) => {
      this.publish(ownerId, outcome);
      return outcome;
    });
    this.mutex.active = { ownerId, result };
    try {
      return await result;
    } finally {
      if (this.mutex.active?.result === result) this.mutex.active = null;
    }
  }

  private async run(ownerId: string): Promise<SyncProcessResult> {
    let attempted = 0;
    let synced = 0;
    let recovered = 0;
    let lastKnownRemaining = 0;
    let lastError: string | undefined;
    let permanentFailure = false;
    let unsupportedFailure = false;

    if (!(await this.dependencies.isOwnerCurrent(ownerId))) {
      return {
        attempted, synced, remaining: 0, recovered,
        status: "owner_changed", reason: "owner_changed",
      };
    }
    lastKnownRemaining = await this.dependencies.outbox.countOutstanding(ownerId);
    if (!this.dependencies.isAppActive()) {
      return {
        attempted, synced, remaining: lastKnownRemaining, recovered,
        status: "paused", reason: "inactive",
      };
    }
    let reachable = false;
    try {
      reachable = await this.dependencies.isNetworkReachable();
    } catch {
      lastError = "sync_reachability_check_failed";
    }
    if (!reachable) {
      return {
        attempted, synced, remaining: lastKnownRemaining, recovered,
        status: "paused", reason: "offline", ...(lastError ? { lastError } : {}),
      };
    }

    // Reachability checks may take seconds. Revalidate again before mutating
    // any owner-scoped lease state.
    if (!(await this.dependencies.isOwnerCurrent(ownerId))) {
      return {
        attempted, synced, remaining: lastKnownRemaining, recovered,
        status: "owner_changed", reason: "owner_changed",
      };
    }

    const recoveryNow = this.dependencies.now();
    const recoveryIso = canonicalTime(recoveryNow);
    recovered = await this.dependencies.outbox.recoverExpiredClaims({ ownerId, now: recoveryIso });
    if (!(await this.dependencies.isOwnerCurrent(ownerId))) {
      return {
        attempted, synced, remaining: lastKnownRemaining, recovered,
        status: "owner_changed", reason: "owner_changed",
      };
    }
    await this.dependencies.outbox.reactivateSupportedCommands({
      ownerId,
      commandKinds: [
        ...Object.keys(this.dependencies.registry) as OutboxCommandKind[],
        ...(this.dependencies.pointBatchHandler
          ? ["recorder_point_create" as const]
          : []),
      ],
      now: recoveryIso,
    });

    for (let index = 0; index < this.maxCommandsPerRun; index += 1) {
      if (!this.dependencies.isAppActive()) {
        return {
          attempted, synced, remaining: lastKnownRemaining, recovered,
          status: "paused", reason: "inactive",
        };
      }
      // This check is deliberately immediately adjacent to the claim boundary.
      if (!(await this.dependencies.isOwnerCurrent(ownerId))) {
        return {
          attempted, synced, remaining: lastKnownRemaining, recovered,
          status: "owner_changed", reason: "owner_changed",
        };
      }

      const claimNow = this.dependencies.now();
      const claimNowIso = canonicalTime(claimNow);
      const leaseToken = this.dependencies.createLeaseToken();
      const pointBatchHandler = this.dependencies.pointBatchHandler;
      if (pointBatchHandler) {
        if (!this.dependencies.createBatchId) {
          throw new Error("Point batch sync requires a stable UUID factory.");
        }
        const pointClaim = await this.dependencies.outbox.claimPointBatch({
          ownerId,
          batchId: this.dependencies.createBatchId(),
          leaseToken,
          now: claimNowIso,
          leaseExpiresAt: canonicalTime(claimNow + this.leaseDurationMs),
        });
        if (pointClaim) {
          attempted += pointClaim.records.length;
          lastKnownRemaining = Math.max(pointClaim.records.length, lastKnownRemaining);
          const claimFence = (updatedAt: string) => pointBatchFence(
            pointClaim,
            leaseToken,
            updatedAt
          );

          if (!(await this.dependencies.isOwnerCurrent(ownerId))) {
            const error = "sync_owner_changed_before_point_batch_transport";
            await this.dependencies.outbox.reschedulePointBatch(
              claimFence(claimNowIso),
              claimNowIso,
              error,
              pointClaim.requiresProof
            );
            return {
              attempted, synced, remaining: lastKnownRemaining, recovered,
              status: "owner_changed", reason: "owner_changed", lastError: error,
            };
          }
          if (!this.dependencies.isAppActive()) {
            const error = "sync_inactive_before_point_batch_transport";
            await this.dependencies.outbox.reschedulePointBatch(
              claimFence(claimNowIso),
              claimNowIso,
              error,
              pointClaim.requiresProof
            );
            return {
              attempted, synced, remaining: lastKnownRemaining, recovered,
              status: "paused", reason: "inactive", lastError: error,
            };
          }

          let pointOutcome;
          try {
            pointOutcome = await pointBatchHandler(pointClaim);
          } catch {
            pointOutcome = {
              kind: "retryable" as const,
              error: "sync_point_batch_handler_exception",
            };
          }

          if (pointOutcome.kind === "success") {
            if (!(await this.dependencies.isOwnerCurrent(ownerId))) {
              const error = "sync_owner_changed_after_point_batch_proof";
              const retry = this.retryTime(pointBatchAttemptCount(pointClaim));
              await this.dependencies.outbox.reschedulePointBatch(
                claimFence(retry.nowIso),
                retry.nextIso,
                error,
                true
              );
              return {
                attempted, synced, remaining: lastKnownRemaining, recovered,
                status: "owner_changed", reason: "owner_changed", lastError: error,
                nextRetryAt: retry.nextAt,
              };
            }
            await this.dependencies.outbox.acknowledgePointBatch(
              claimFence(canonicalTime(this.dependencies.now())),
              pointOutcome.proof
            );
            synced += pointClaim.records.length;
            lastKnownRemaining = await this.dependencies.outbox.countOutstanding(ownerId);
            continue;
          }

          if (pointOutcome.kind === "owner_changed") {
            lastError = safeMachineError(pointOutcome.error, "sync_point_batch_owner_changed");
            const nowIso = canonicalTime(this.dependencies.now());
            await this.dependencies.outbox.reschedulePointBatch(
              claimFence(nowIso), nowIso, lastError, true
            );
            return {
              attempted, synced, remaining: lastKnownRemaining, recovered,
              status: "owner_changed", reason: "owner_changed", lastError,
            };
          }

          if (pointOutcome.kind === "retryable") {
            lastError = safeMachineError(pointOutcome.error, "sync_point_batch_retryable_failure");
            const retry = this.retryTime(pointBatchAttemptCount(pointClaim));
            await this.dependencies.outbox.reschedulePointBatch(
              claimFence(retry.nowIso), retry.nextIso, lastError, true
            );
            lastKnownRemaining = await this.dependencies.outbox.countOutstanding(ownerId);
            return {
              attempted, synced, remaining: lastKnownRemaining, recovered,
              status: "retry_scheduled", reason: "retryable_error", lastError,
              nextRetryAt: retry.nextAt,
            };
          }

          lastError = safeMachineError(
            pointOutcome.error,
            `sync_point_batch_permanent_http:${pointOutcome.status}`
          );
          await this.dependencies.outbox.failPointBatch(
            claimFence(canonicalTime(this.dependencies.now())),
            lastError
          );
          permanentFailure = true;
          continue;
        }
      }
      const record = await this.dependencies.outbox.claimNext({
        ownerId,
        leaseToken,
        now: claimNowIso,
        leaseExpiresAt: canonicalTime(claimNow + this.leaseDurationMs),
        skipPointCommands: pointBatchHandler !== undefined,
      });
      if (!record) {
        lastKnownRemaining = await this.dependencies.outbox.countOutstanding(ownerId);
        const result: SyncProcessResult = lastKnownRemaining === 0
          ? {
            attempted, synced, remaining: 0, recovered,
            status: synced > 0 ? "completed" : "idle",
            reason: synced > 0 ? "drained" : "empty",
          }
          : {
            attempted, synced, remaining: lastKnownRemaining, recovered,
            status: "blocked",
            reason: unsupportedFailure
              ? "unsupported_command"
              : permanentFailure
                ? "permanent_error"
                : "no_claimable_commands",
            ...(lastError ? { lastError } : {}),
          };
        return result;
      }
      attempted += 1;
      lastKnownRemaining = Math.max(1, lastKnownRemaining);

      // A claim is local-only. Revalidate again before any authenticated bytes leave the device.
      if (!(await this.dependencies.isOwnerCurrent(ownerId))) {
        const error = "Authenticated account changed before outbox transport.";
        await this.dependencies.outbox.reschedule(
          leaseFence(record, claimNowIso),
          claimNowIso,
          error
        );
        return {
          attempted, synced, remaining: lastKnownRemaining, recovered,
          status: "owner_changed", reason: "owner_changed", lastError: error,
        };
      }
      if (!this.dependencies.isAppActive()) {
        const error = "App became inactive before outbox transport.";
        await this.dependencies.outbox.reschedule(
          leaseFence(record, claimNowIso),
          claimNowIso,
          error
        );
        return {
          attempted, synced, remaining: lastKnownRemaining, recovered,
          status: "paused", reason: "inactive", lastError: error,
        };
      }

      const handler = this.dependencies.registry[record.command.kind];
      if (!handler) {
        const blockedCode = `unsupported_command_kind:${record.command.kind}`;
        lastError = `Outbox command ${record.command.kind} is blocked until its protocol is registered.`;
        await this.dependencies.outbox.fail(
          leaseFence(record, canonicalTime(this.dependencies.now())),
          blockedCode
        );
        unsupportedFailure = true;
        continue;
      }

      let outcome: SyncDispatchOutcome;
      try {
        outcome = await handler(record);
      } catch {
        outcome = {
          kind: "retryable",
          error: "sync_command_handler_exception",
        };
      }

      if (outcome.kind === "success") {
        // This is the critical lost-response/account-switch boundary. Never ack
        // a successful-looking response after its authenticated owner changed.
        if (!(await this.dependencies.isOwnerCurrent(ownerId))) {
          const error = "Authenticated account changed after transport; remote commit is unknown.";
          const retry = this.retryTime(record.attemptCount);
          await this.dependencies.outbox.reschedule(
            leaseFence(record, retry.nowIso),
            retry.nextIso,
            error
          );
          return {
            attempted, synced, remaining: lastKnownRemaining, recovered,
            status: "owner_changed", reason: "owner_changed", lastError: error,
            nextRetryAt: retry.nextAt,
          };
        }
        const acknowledgedAt = canonicalTime(this.dependencies.now());
        if (outcome.acknowledgement?.kind === "recorder_finalization_v2") {
          const acknowledgeGroup = this.dependencies.outbox.acknowledgeRecorderFinalizationGroup;
          if (!acknowledgeGroup) {
            lastError = "completion_group_ack_unavailable";
            const retry = this.retryTime(record.attemptCount);
            await this.dependencies.outbox.reschedule(
              leaseFence(record, retry.nowIso),
              retry.nextIso,
              lastError
            );
            return {
              attempted, synced, remaining: lastKnownRemaining, recovered,
              status: "retry_scheduled", reason: "retryable_error", lastError,
              nextRetryAt: retry.nextAt,
            };
          }
          await acknowledgeGroup.call(this.dependencies.outbox,
            leaseFence(record, acknowledgedAt),
            outcome.acknowledgement.proof
          );
        } else {
          await this.dependencies.outbox.acknowledge(leaseFence(record, acknowledgedAt));
        }
        synced += 1;
        lastKnownRemaining = await this.dependencies.outbox.countOutstanding(ownerId);
        continue;
      }

      if (outcome.kind === "owner_changed") {
        const nowIso = canonicalTime(this.dependencies.now());
        lastError = safeMachineError(outcome.error, "sync_transport_owner_changed");
        await this.dependencies.outbox.reschedule(leaseFence(record, nowIso), nowIso, lastError);
        return {
          attempted, synced, remaining: lastKnownRemaining, recovered,
          status: "owner_changed", reason: "owner_changed", lastError,
        };
      }

      if (outcome.kind === "retryable") {
        lastError = safeMachineError(outcome.error, "sync_transport_retryable_failure");
        const retry = this.retryTime(record.attemptCount);
        await this.dependencies.outbox.reschedule(
          leaseFence(record, retry.nowIso),
          retry.nextIso,
          lastError
        );
        lastKnownRemaining = await this.dependencies.outbox.countOutstanding(ownerId);
        const result: SyncProcessResult = {
          attempted, synced, remaining: lastKnownRemaining, recovered,
          status: "retry_scheduled", reason: "retryable_error", lastError,
          nextRetryAt: retry.nextAt,
        };
        return result;
      }

      lastError = safeMachineError(outcome.error, `sync_transport_permanent_http:${outcome.status}`);
      await this.dependencies.outbox.fail(
        leaseFence(record, canonicalTime(this.dependencies.now())),
        lastError
      );
      permanentFailure = true;
    }

    lastKnownRemaining = await this.dependencies.outbox.countOutstanding(ownerId);
    const result: SyncProcessResult = {
      attempted, synced, remaining: lastKnownRemaining, recovered,
      status: "blocked", reason: "run_limit",
      lastError: "Sync run command limit reached.",
    };
    return result;
  }

  private retryTime(attemptCount: number): { nowIso: string; nextIso: string; nextAt: number } {
    const now = this.dependencies.now();
    const delay = calculateFullJitterDelay(
      attemptCount,
      this.retryBaseMs,
      this.retryCapMs,
      this.dependencies.random()
    );
    const nextAt = now + delay;
    return { nowIso: canonicalTime(now), nextIso: canonicalTime(nextAt), nextAt };
  }

  private publish(ownerId: string, result: SyncProcessResult): void {
    this.dependencies.publish?.({
      ownerId,
      count: result.remaining,
      state: result.status === "completed" || result.status === "idle"
        ? result.remaining === 0 ? "synced" : "idle"
        : result.status === "retry_scheduled"
          ? "retry_scheduled"
          : result.status === "paused"
            ? "paused"
            : result.status === "owner_changed"
              ? "owner_changed"
              : "blocked",
      ...(result.lastError ? { lastError: result.lastError } : {}),
      ...(result.nextRetryAt !== undefined ? { nextRetryAt: result.nextRetryAt } : {}),
    });
  }
}
