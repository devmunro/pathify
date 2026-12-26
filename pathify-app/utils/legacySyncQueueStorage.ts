import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";

import {
  LEGACY_SYNC_QUEUE_KEY,
  SYNC_QUEUE_KEY_PREFIX,
  SYNC_QUEUE_QUARANTINE_KEY,
  isValidAccountId,
  syncQueueKey,
} from "./accountNamespace";
import { isSafeApiRelativeEndpoint } from "./apiEndpoint";
import { syncOutbox } from "./syncOutbox";
import type {
  LegacyImportEvidence,
  LegacyImportSource,
} from "./syncOutboxContract";
import type {
  EnqueueApiMutationInput,
  SyncRequestBody,
  SyncRequestMethod,
} from "./syncQueueTypes";

interface LegacyPendingRequest {
  id: string;
  ownerId: string;
  endpoint: string;
  method: SyncRequestMethod;
  body: SyncRequestBody;
  timestamp: number;
  lastError?: string;
  retryCount?: number;
  nextRetryAt?: number;
}

const METHODS = new Set<SyncRequestMethod>(["POST", "PATCH", "PUT", "DELETE"]);
let migrationInFlight: Promise<void> | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidLegacyRequestId(value: unknown): value is string {
  return typeof value === "string"
    && value.length > 0
    && value.length <= 500
    && value.trim() === value;
}

function isValidLegacyTimestamp(value: unknown): value is number {
  return typeof value === "number"
    && Number.isFinite(value)
    && Number.isFinite(new Date(value).getTime());
}

function isLegacyPendingRequest(value: unknown): value is LegacyPendingRequest {
  if (!isRecord(value) || !isValidAccountId(value.ownerId)) return false;
  return isValidLegacyRequestId(value.id)
    && isSafeApiRelativeEndpoint(value.endpoint)
    && METHODS.has(value.method as SyncRequestMethod)
    && isRecord(value.body)
    && isValidLegacyTimestamp(value.timestamp)
    && (value.lastError === undefined || typeof value.lastError === "string")
    && (value.retryCount === undefined
      || (typeof value.retryCount === "number"
        && Number.isInteger(value.retryCount)
        && value.retryCount >= 0))
    && (value.nextRetryAt === undefined || isValidLegacyTimestamp(value.nextRetryAt));
}

function parseQueue(raw: string): unknown[] | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function ownerFromScopedKey(key: string): string | null {
  if (!key.startsWith(SYNC_QUEUE_KEY_PREFIX)) return null;
  try {
    const ownerId = decodeURIComponent(key.slice(SYNC_QUEUE_KEY_PREFIX.length));
    return isValidAccountId(ownerId) && syncQueueKey(ownerId) === key ? ownerId : null;
  } catch {
    return null;
  }
}

function entryJson(entry: unknown): string {
  const encoded = JSON.stringify(entry);
  return encoded === undefined ? JSON.stringify(String(entry)) : encoded;
}

function evidence(
  entryIndex: number,
  reason: LegacyImportEvidence["reason"],
  entry: unknown
): LegacyImportEvidence {
  return { entryIndex, reason, rawEntry: entryJson(entry) };
}

function toOutboxInput(request: LegacyPendingRequest): EnqueueApiMutationInput {
  return {
    id: `legacy-api:${request.id}`,
    idempotencyKey: `legacy-api:${request.id}`,
    ownerId: request.ownerId,
    endpoint: request.endpoint,
    method: request.method,
    body: request.body,
    timestamp: request.timestamp,
  };
}

async function removeIfUnchanged(key: string, importedRaw: string): Promise<void> {
  const currentRaw = await AsyncStorage.getItem(key);
  if (currentRaw === importedRaw) {
    await AsyncStorage.removeItem(key);
  }
}

async function buildImportSource(key: string, raw: string): Promise<LegacyImportSource> {
  const sourceHash = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    raw
  );
  const importedAt = new Date().toISOString();

  if (key === SYNC_QUEUE_QUARANTINE_KEY) {
    return {
      sourceKey: key,
      sourceHash,
      sourceRaw: raw,
      ownerId: null,
      importedAt,
      mutations: [],
      mutationSources: [],
      evidence: [evidence(0, "legacy_quarantine", raw)],
    };
  }

  const entries = parseQueue(raw);
  if (entries === null) {
    return {
      sourceKey: key,
      sourceHash,
      sourceRaw: raw,
      ownerId: null,
      importedAt,
      mutations: [],
      mutationSources: [],
      evidence: [evidence(0, "malformed_queue", raw)],
    };
  }

  const scopedOwnerId = key === LEGACY_SYNC_QUEUE_KEY ? undefined : ownerFromScopedKey(key);
  if (key !== LEGACY_SYNC_QUEUE_KEY && !scopedOwnerId) {
    return {
      sourceKey: key,
      sourceHash,
      sourceRaw: raw,
      ownerId: null,
      importedAt,
      mutations: [],
      mutationSources: [],
      evidence: entries.length > 0
        ? entries.map((entry, index) => evidence(index, "invalid_owner_key", entry))
        : [evidence(0, "invalid_owner_key", raw)],
    };
  }

  const mutations: EnqueueApiMutationInput[] = [];
  const mutationSources: { entryIndex: number; rawEntry: string }[] = [];
  const rejected: LegacyImportEvidence[] = [];
  entries.forEach((entry, index) => {
    if (!isRecord(entry) || entry.ownerId === undefined) {
      rejected.push(evidence(index, "unowned_legacy_entry", entry));
    } else if (!isValidAccountId(entry.ownerId)) {
      rejected.push(evidence(index, "invalid_owner", entry));
    } else if (!isLegacyPendingRequest(entry)) {
      rejected.push(evidence(index, "malformed_entry", entry));
    } else if (scopedOwnerId && entry.ownerId !== scopedOwnerId) {
      rejected.push(evidence(index, "owner_key_mismatch", entry));
    } else {
      mutations.push(toOutboxInput(entry));
      mutationSources.push({ entryIndex: index, rawEntry: entryJson(entry) });
    }
  });

  return {
    sourceKey: key,
    sourceHash,
    sourceRaw: raw,
    ownerId: scopedOwnerId ?? null,
    importedAt,
    mutations,
    mutationSources,
    evidence: rejected,
  };
}

async function migrateSource(key: string): Promise<void> {
  const raw = await AsyncStorage.getItem(key);
  if (raw === null) return;
  const source = await buildImportSource(key, raw);

  // The native adapter commits commands, evidence, and the source receipt in
  // one SQLite transaction. Only a durable receipt authorizes JSON deletion.
  await syncOutbox.importLegacySource(source);
  await removeIfUnchanged(key, raw);
}

async function runMigration(): Promise<void> {
  const keys = await AsyncStorage.getAllKeys();
  const sources = new Set<string>();
  for (const singleton of [LEGACY_SYNC_QUEUE_KEY, SYNC_QUEUE_QUARANTINE_KEY]) {
    if (keys.includes(singleton)) sources.add(singleton);
  }
  keys
    .filter((key) => key.startsWith(SYNC_QUEUE_KEY_PREFIX))
    .sort()
    .forEach((key) => sources.add(key));

  for (const key of sources) {
    await migrateSource(key);
  }
}

/** Imports every legacy account queue into SQLite before deleting source JSON. */
export async function migrateLegacySyncQueues(): Promise<void> {
  if (!migrationInFlight) {
    migrationInFlight = runMigration().finally(() => {
      migrationInFlight = null;
    });
  }
  await migrationInFlight;
}
