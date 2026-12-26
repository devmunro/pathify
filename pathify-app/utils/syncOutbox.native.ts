import { initializeLocalDatabase } from "./database/index.native";
import {
  OUTBOX_PAYLOAD_VERSION,
  assertOutboxCommand,
  type ApiMutationOutboxCommandV1,
  type JsonObject,
} from "./database/outboxCodec";
import {
  OutboxRepository,
  type OutboxRecord,
} from "./database/outboxRepository";
import {
  OutboxUnavailableError,
  type SyncOutboxAdapter,
} from "./syncOutboxContract";
import type {
  EnqueueApiMutationInput,
  PendingRequest,
} from "./syncQueueTypes";

async function getRepository(): Promise<OutboxRepository> {
  try {
    return new OutboxRepository(await initializeLocalDatabase());
  } catch (error) {
    throw new OutboxUnavailableError(
      `Durable offline storage could not be opened: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

function commandFromInput(input: EnqueueApiMutationInput): ApiMutationOutboxCommandV1 {
  const command: ApiMutationOutboxCommandV1 = {
    version: OUTBOX_PAYLOAD_VERSION,
    kind: "api_mutation",
    ownerId: input.ownerId,
    hikeId: null,
    method: input.method,
    endpoint: input.endpoint,
    body: input.body as JsonObject,
  };
  assertOutboxCommand(command);
  return command;
}

function enqueueInput(input: EnqueueApiMutationInput) {
  if (!Number.isFinite(input.timestamp)) {
    throw new Error("Outbox timestamps must be finite epoch milliseconds.");
  }
  return {
    id: input.id,
    idempotencyKey: input.idempotencyKey,
    command: commandFromInput(input),
    createdAt: new Date(input.timestamp).toISOString(),
  };
}

function toPendingRequest(record: OutboxRecord): PendingRequest {
  if (record.command.kind !== "api_mutation") {
    throw new Error(`Outbox row ${record.id} is not an API mutation.`);
  }
  return {
    id: record.id,
    ownerId: record.ownerId,
    endpoint: record.command.endpoint,
    method: record.command.method,
    body: record.command.body,
    timestamp: Date.parse(record.createdAt),
    state: record.status === "processing"
      ? "in_flight"
      : record.status === "failed"
        ? "failed"
        : "blocked",
    lastError: record.lastError ?? undefined,
    retryCount: record.attemptCount,
    nextRetryAt: record.nextAttemptAt === null ? undefined : Date.parse(record.nextAttemptAt),
  };
}

export { OutboxUnavailableError } from "./syncOutboxContract";
export type { SyncOutboxAdapter } from "./syncOutboxContract";

export const syncOutbox: SyncOutboxAdapter = {
  enqueueApiMutation: async (input) => {
    const repository = await getRepository();
    await repository.enqueue(enqueueInput(input));
    return {
      id: input.id,
      ownerId: input.ownerId,
      endpoint: input.endpoint,
      method: input.method,
      body: input.body,
      timestamp: input.timestamp,
      state: "blocked",
    };
  },

  importLegacySource: async (source) => {
    const repository = await getRepository();
    return repository.importLegacySyncQueue({
      sourceKey: source.sourceKey,
      sourceHash: source.sourceHash,
      sourceRaw: source.sourceRaw,
      ownerId: source.ownerId,
      commands: source.mutations.map(enqueueInput),
      commandSources: source.mutationSources,
      rejected: source.evidence.map((entry) => ({
        entryIndex: entry.entryIndex,
        reason: entry.reason,
        rawEntry: entry.rawEntry,
      })),
      importedAt: source.importedAt,
    });
  },

  listApiMutations: async (ownerId) => {
    const repository = await getRepository();
    const rows = await repository.list(ownerId, ["pending", "processing", "failed"], 5000);
    return rows
      .filter((row) => row.command.kind === "api_mutation")
      .map(toPendingRequest);
  },

  countOutstanding: async (ownerId) => {
    const repository = await getRepository();
    return repository.count(ownerId, ["pending", "processing", "failed"]);
  },

  getStatusBreakdown: async (ownerId) => {
    const repository = await getRepository();
    return repository.getStatusBreakdown(ownerId);
  },

  listFailed: async (ownerId, limit) => {
    const repository = await getRepository();
    return repository.listFailed(ownerId, limit);
  },

  retryFailed: async (ownerId, id, now) => {
    const repository = await getRepository();
    return repository.retryFailed(ownerId, id, now);
  },

  recoverExpiredClaims: async (input) => {
    const repository = await getRepository();
    return repository.recoverExpiredClaims(input);
  },

  reactivateSupportedCommands: async (input) => {
    const repository = await getRepository();
    return repository.reactivateSupportedCommands(input);
  },

  claimNext: async (input) => {
    const repository = await getRepository();
    return repository.claimNext(input);
  },

  claimPointBatch: async (input) => {
    const repository = await getRepository();
    return repository.claimPointBatch(input);
  },

  acknowledge: async (fence) => {
    const repository = await getRepository();
    await repository.acknowledge(fence);
  },

  acknowledgeRecorderFinalizationGroup: async (fence, proof) => {
    const repository = await getRepository();
    await repository.acknowledgeRecorderFinalizationGroup(fence, proof);
  },

  acknowledgePointBatch: async (fence, proof) => {
    const repository = await getRepository();
    await repository.acknowledgePointBatch(fence, proof);
  },

  reschedule: async (fence, nextAttemptAt, error) => {
    const repository = await getRepository();
    await repository.reschedule(fence, nextAttemptAt, error);
  },

  reschedulePointBatch: async (fence, nextAttemptAt, error, proofPending) => {
    const repository = await getRepository();
    await repository.reschedulePointBatch(fence, nextAttemptAt, error, proofPending);
  },

  fail: async (fence, error) => {
    const repository = await getRepository();
    await repository.fail(fence, error);
  },

  failPointBatch: async (fence, error) => {
    const repository = await getRepository();
    await repository.failPointBatch(fence, error);
  },
};
