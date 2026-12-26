import Mapbox from "@rnmapbox/maps";
import {
  InvalidOfflineMapProviderResponseError,
  OfflineMapPackAlreadyExistsError,
  OfflineMapPackNotFoundError,
  OfflineMapProviderError,
  OfflineMapProviderOperationError,
  assertOfflineMapProviderCreateInput,
  assertOfflineMapProviderHandlers,
  assertOfflineMapProviderPackName,
  isOpaqueOfflineMapProviderPackName,
  type CreateOfflineMapProviderPackInput,
  type OfflineMapProvider,
  type OfflineMapProviderEventHandlers,
  type OfflineMapProviderOperation,
  type OfflineMapProviderPack,
  type OfflineMapProviderPackState,
  type OfflineMapProviderProgress,
} from "./offlineMapProvider.shared";

type NativeProgress = {
  name: unknown;
  state: unknown;
  percentage: unknown;
  completedResourceSize: unknown;
  completedTileSize: unknown;
  completedTileCount: unknown;
  completedResourceCount: unknown;
  requiredResourceCount: unknown;
};

type NativePackError = { name?: unknown; message?: unknown };

type NativeOfflinePack = {
  name: unknown;
  status: () => Promise<NativeProgress>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
};

function sameNativeState(value: unknown, expected: unknown): boolean {
  return value === expected || (
    value !== null
    && value !== undefined
    && expected !== null
    && expected !== undefined
    && String(value) === String(expected)
  );
}

function normalizeState(value: unknown): OfflineMapProviderPackState {
  const states = Mapbox.OfflinePackDownloadState;
  if (sameNativeState(value, states.Inactive)) return "inactive";
  if (sameNativeState(value, states.Active)) return "active";
  if (sameNativeState(value, states.Complete)) return "complete";
  return "unknown";
}

function finiteNonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function normalizeProgress(
  raw: NativeProgress,
  providerPackName: string,
  operation: OfflineMapProviderOperation
): OfflineMapProviderProgress {
  if (!raw || typeof raw !== "object" || raw.name !== providerPackName) {
    throw new InvalidOfflineMapProviderResponseError(
      operation,
      providerPackName,
      "The native provider returned progress for a different or invalid pack."
    );
  }
  if (
    !finiteNonNegative(raw.percentage)
    || raw.percentage > 100
    || !finiteNonNegative(raw.completedResourceSize)
    || !finiteNonNegative(raw.completedTileSize)
    || !finiteNonNegative(raw.completedTileCount)
    || !finiteNonNegative(raw.completedResourceCount)
    || !finiteNonNegative(raw.requiredResourceCount)
  ) {
    throw new InvalidOfflineMapProviderResponseError(
      operation,
      providerPackName,
      "The native provider returned malformed offline map progress."
    );
  }
  return {
    providerPackName,
    state: normalizeState(raw.state),
    percentage: raw.percentage,
    completedResourceSizeBytes: raw.completedResourceSize,
    completedTileSizeBytes: raw.completedTileSize,
    completedTileCount: raw.completedTileCount,
    completedResourceCount: raw.completedResourceCount,
    requiredResourceCount: raw.requiredResourceCount,
  };
}

function eventHandlers(
  providerPackName: string,
  handlers: OfflineMapProviderEventHandlers,
  operation: "create" | "subscribe"
) {
  return {
    onProgress: (_pack: NativeOfflinePack, raw: NativeProgress) => {
      try {
        handlers.onProgress(normalizeProgress(raw, providerPackName, operation));
      } catch (error) {
        handlers.onError(
          error instanceof OfflineMapProviderError
            ? error
            : new InvalidOfflineMapProviderResponseError(
              operation,
              providerPackName,
              "The native provider returned malformed offline map progress."
            )
        );
      }
    },
    onError: (_pack: NativeOfflinePack, raw: NativePackError) => {
      const matchesPack = raw?.name === undefined || raw.name === providerPackName;
      const message = typeof raw?.message === "string" && raw.message.trim()
        ? raw.message.trim()
        : "The native provider reported an offline map download failure.";
      handlers.onError(
        matchesPack
          ? new OfflineMapProviderOperationError(operation, providerPackName, new Error(message))
          : new InvalidOfflineMapProviderResponseError(
            operation,
            providerPackName,
            "The native provider returned an error for a different pack."
          )
      );
    },
  };
}

async function wrapOperation<T>(
  operation: OfflineMapProviderOperation,
  providerPackName: string | null,
  execute: () => Promise<T>
): Promise<T> {
  try {
    return await execute();
  } catch (error) {
    if (error instanceof OfflineMapProviderError) throw error;
    throw new OfflineMapProviderOperationError(operation, providerPackName, error);
  }
}

async function getPack(
  providerPackName: string,
  operation: Exclude<OfflineMapProviderOperation, "create" | "list">
): Promise<NativeOfflinePack> {
  assertOfflineMapProviderPackName(providerPackName, operation);
  const pack = await wrapOperation(operation, providerPackName, async () => (
    await Mapbox.offlineManager.getPack(providerPackName) as NativeOfflinePack | undefined
  ));
  if (!pack) throw new OfflineMapPackNotFoundError(operation, providerPackName);
  if (!isOpaqueOfflineMapProviderPackName(pack.name) || pack.name !== providerPackName) {
    throw new InvalidOfflineMapProviderResponseError(
      operation,
      providerPackName,
      "The native provider returned an invalid offline map pack identity."
    );
  }
  return pack;
}

async function create(
  input: CreateOfflineMapProviderPackInput,
  handlers: OfflineMapProviderEventHandlers
): Promise<void> {
  assertOfflineMapProviderCreateInput(input);
  assertOfflineMapProviderHandlers(handlers, "create", input.providerPackName);
  const existing = await wrapOperation("create", input.providerPackName, async () => (
    await Mapbox.offlineManager.getPack(input.providerPackName)
  ));
  if (existing) throw new OfflineMapPackAlreadyExistsError(input.providerPackName);
  const callbacks = eventHandlers(input.providerPackName, handlers, "create");
  await wrapOperation("create", input.providerPackName, async () => {
    await Mapbox.offlineManager.createPack(
      {
        name: input.providerPackName,
        styleURL: Mapbox.StyleURL.Outdoors,
        bounds: [
          [input.bounds.northEast[0], input.bounds.northEast[1]],
          [input.bounds.southWest[0], input.bounds.southWest[1]],
        ],
        minZoom: input.minZoom,
        maxZoom: input.maxZoom,
        metadata: { pathifyOfflineSchemaVersion: 1 },
      },
      callbacks.onProgress,
      callbacks.onError
    );
  });
}

async function subscribe(
  providerPackName: string,
  handlers: OfflineMapProviderEventHandlers
): Promise<() => void> {
  await getPack(providerPackName, "subscribe");
  assertOfflineMapProviderHandlers(handlers, "subscribe", providerPackName);
  const callbacks = eventHandlers(providerPackName, handlers, "subscribe");
  await wrapOperation("subscribe", providerPackName, async () => {
    await Mapbox.offlineManager.subscribe(
      providerPackName,
      callbacks.onProgress,
      callbacks.onError
    );
  });
  let subscribed = true;
  return () => {
    if (!subscribed) return;
    subscribed = false;
    Mapbox.offlineManager.unsubscribe(providerPackName);
  };
}

async function status(providerPackName: string): Promise<OfflineMapProviderProgress> {
  const pack = await getPack(providerPackName, "status");
  return wrapOperation("status", providerPackName, async () => (
    normalizeProgress(await pack.status(), providerPackName, "status")
  ));
}

async function list(): Promise<readonly OfflineMapProviderPack[]> {
  return wrapOperation("list", null, async () => {
    const packs = await Mapbox.offlineManager.getPacks() as NativeOfflinePack[];
    if (!Array.isArray(packs)) {
      throw new InvalidOfflineMapProviderResponseError(
        "list",
        null,
        "The native provider returned an invalid offline map pack list."
      );
    }
    const results: OfflineMapProviderPack[] = [];
    for (const pack of packs) {
      if (!isOpaqueOfflineMapProviderPackName(pack?.name)) {
        throw new InvalidOfflineMapProviderResponseError(
          "list",
          null,
          "The native provider returned a non-opaque offline map pack identity."
        );
      }
      results.push({
        providerPackName: pack.name,
        progress: normalizeProgress(await pack.status(), pack.name, "list"),
      });
    }
    return results;
  });
}

async function deletePack(providerPackName: string): Promise<void> {
  await getPack(providerPackName, "delete");
  await wrapOperation("delete", providerPackName, async () => {
    await Mapbox.offlineManager.deletePack(providerPackName);
  });
}

async function pause(providerPackName: string): Promise<void> {
  const pack = await getPack(providerPackName, "pause");
  await wrapOperation("pause", providerPackName, () => pack.pause());
}

async function resume(providerPackName: string): Promise<void> {
  const pack = await getPack(providerPackName, "resume");
  await wrapOperation("resume", providerPackName, () => pack.resume());
}

export * from "./offlineMapProvider.shared";

export const offlineMapProvider: OfflineMapProvider = {
  provider: "mapbox_native",
  available: true,
  create,
  subscribe,
  list,
  status,
  delete: deletePack,
  pause,
  resume,
};
