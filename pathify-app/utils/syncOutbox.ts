import { OutboxUnavailableError } from "./syncOutboxContract";
import type { SyncOutboxAdapter } from "./syncOutboxContract";

export { OutboxUnavailableError } from "./syncOutboxContract";
export type { SyncOutboxAdapter } from "./syncOutboxContract";

const unavailable = async (): Promise<never> => {
  throw new OutboxUnavailableError();
};

/**
 * Web/shared builds deliberately fail closed. Native builds replace this module
 * with the SQLite-backed implementation in syncOutbox.native.ts.
 */
export const syncOutbox: SyncOutboxAdapter = {
  enqueueApiMutation: unavailable,
  importLegacySource: unavailable,
  listApiMutations: unavailable,
  countOutstanding: unavailable,
  getStatusBreakdown: unavailable,
  listFailed: unavailable,
  retryFailed: unavailable,
  recoverExpiredClaims: unavailable,
  reactivateSupportedCommands: unavailable,
  claimNext: unavailable,
  claimPointBatch: unavailable,
  acknowledge: unavailable,
  acknowledgeRecorderFinalizationGroup: unavailable,
  acknowledgePointBatch: unavailable,
  reschedule: unavailable,
  reschedulePointBatch: unavailable,
  fail: unavailable,
  failPointBatch: unavailable,
};
