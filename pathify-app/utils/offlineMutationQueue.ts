import * as Crypto from "expo-crypto";

import { assertValidAccountId } from "./accountNamespace";
import { assertSafeApiRelativeEndpoint } from "./apiEndpoint";
import { readStoredSession } from "./authStorage";
import { migrateLegacySyncQueues } from "./legacySyncQueueStorage";
import { syncOutbox } from "./syncOutbox";
import { publishSyncQueueNotification } from "./syncOutboxEvents";
import type {
  PendingRequest,
  SyncRequestBody,
  SyncRequestMethod,
} from "./syncQueueTypes";

export class AccountQueueOwnershipError extends Error {
  constructor(message = "The offline request does not belong to the authenticated account.") {
    super(message);
    this.name = "AccountQueueOwnershipError";
  }
}

function createRequestId(): string {
  return `api-${Crypto.randomUUID()}`;
}

function assertRequest(endpoint: string, body: SyncRequestBody): void {
  assertSafeApiRelativeEndpoint(endpoint);
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new Error("Offline mutation bodies must be plain JSON objects.");
  }
}

export async function getCurrentStoredAccountId(): Promise<string | null> {
  const session = await readStoredSession();
  return session.token && session.user ? session.user.id : null;
}

export async function isStoredAccountCurrent(ownerId: string): Promise<boolean> {
  assertValidAccountId(ownerId);
  return (await getCurrentStoredAccountId()) === ownerId;
}

export async function queueOfflineMutation(input: {
  endpoint: string;
  method: SyncRequestMethod;
  body: SyncRequestBody;
  expectedOwnerId?: string | null;
  disposition: "blocked_until_endpoint_protocol";
}): Promise<PendingRequest> {
  if (input.disposition !== "blocked_until_endpoint_protocol") {
    throw new Error("Offline API mutations require an explicit blocked protocol disposition.");
  }
  assertRequest(input.endpoint, input.body);
  const ownerId = await getCurrentStoredAccountId();
  if (!ownerId || (input.expectedOwnerId !== undefined && input.expectedOwnerId !== ownerId)) {
    throw new AccountQueueOwnershipError();
  }
  assertValidAccountId(ownerId);

  await migrateLegacySyncQueues();
  if (!(await isStoredAccountCurrent(ownerId))) {
    throw new AccountQueueOwnershipError(
      "The authenticated account changed before the request was durably queued."
    );
  }

  const id = createRequestId();
  const request = await syncOutbox.enqueueApiMutation({
    id,
    idempotencyKey: `api-mutation:${id}`,
    ownerId,
    endpoint: input.endpoint,
    method: input.method,
    body: input.body,
    timestamp: Date.now(),
  });
  const count = await syncOutbox.countOutstanding(ownerId);
  publishSyncQueueNotification({ ownerId, count });
  return request;
}

export async function listOfflineApiMutations(ownerId: string): Promise<PendingRequest[]> {
  assertValidAccountId(ownerId);
  await migrateLegacySyncQueues();
  if (!(await isStoredAccountCurrent(ownerId))) {
    throw new AccountQueueOwnershipError();
  }
  const requests = await syncOutbox.listApiMutations(ownerId);
  if (!(await isStoredAccountCurrent(ownerId))) {
    throw new AccountQueueOwnershipError();
  }
  return requests;
}
