import {
  ActiveLocationBatchPersistenceError,
  MissingActiveRecordingSessionError,
  type ObservedPointInput,
  type PersistedObservedPoint,
} from "@/utils/database/recordingRepository";

import type { BackgroundLocationOperationalEvent, TrackingCoordinate } from "./backgroundLocation";

export type DeliveredLocation = {
  coords: {
    latitude: number;
    longitude: number;
    altitude: number | null;
    accuracy: number | null;
    altitudeAccuracy: number | null;
    speed: number | null;
    heading: number | null;
  };
  timestamp: number;
};

export type HeadlessLocationTaskDependencies = {
  persistBatch(points: readonly ObservedPointInput[]): Promise<readonly PersistedObservedPoint[]>;
  emitAccepted(coordinate: TrackingCoordinate): void;
  emitOperational(event: BackgroundLocationOperationalEvent): void;
  receivedAt(): string;
};

export type HeadlessLocationTaskResult = {
  deliveredCount: number;
  persistedCount: number;
  emittedCount: number;
};

export class IncompleteLocationBatchPersistenceError extends Error {
  constructor(deliveredCount: number, persistedCount: number) {
    super(`Location batch delivered ${deliveredCount} points but persisted ${persistedCount}.`);
    this.name = "IncompleteLocationBatchPersistenceError";
  }
}

export function normalizeDeliveredLocation(
  location: DeliveredLocation,
  receivedAt: string
): { coordinate: TrackingCoordinate; point: ObservedPointInput } {
  let observedAt = receivedAt;
  let normalizationError: ObservedPointInput["normalizationError"] = "invalid_timestamp";
  try {
    if (Number.isFinite(location.timestamp)) {
      observedAt = new Date(location.timestamp).toISOString();
      normalizationError = null;
    }
  } catch {
    normalizationError = "invalid_timestamp";
  }

  const coordinate: TrackingCoordinate = {
    latitude: location.coords.latitude,
    longitude: location.coords.longitude,
    altitude: location.coords.altitude,
    observedAt,
    receivedAt,
    horizontalAccuracyM: location.coords.accuracy,
    verticalAccuracyM: location.coords.altitudeAccuracy,
    speedMps: location.coords.speed,
    headingDegrees: location.coords.heading,
    providerTimestampRaw: String(location.timestamp),
    normalizationError,
  };
  return {
    coordinate,
    point: {
      latitude: coordinate.latitude,
      longitude: coordinate.longitude,
      altitudeM: coordinate.altitude,
      observedAt: coordinate.observedAt,
      receivedAt: coordinate.receivedAt,
      horizontalAccuracyM: coordinate.horizontalAccuracyM,
      verticalAccuracyM: coordinate.verticalAccuracyM,
      speedMps: coordinate.speedMps,
      headingDegrees: coordinate.headingDegrees,
      providerTimestampRaw: coordinate.providerTimestampRaw,
      normalizationError: coordinate.normalizationError,
    },
  };
}

export function toTrackingCoordinate(
  location: DeliveredLocation,
  receivedAt: string
): TrackingCoordinate {
  return normalizeDeliveredLocation(location, receivedAt).coordinate;
}

/**
 * Platform-neutral TaskManager callback core. Expo registration is bundle
 * scoped, while persistence and foreground notification are injected here so
 * callback behaviour is deterministic without a mounted React tree.
 */
export async function handleHeadlessLocationBatch(
  locations: readonly DeliveredLocation[],
  dependencies: HeadlessLocationTaskDependencies
): Promise<HeadlessLocationTaskResult> {
  if (locations.length === 0) {
    return { deliveredCount: 0, persistedCount: 0, emittedCount: 0 };
  }

  const receivedAt = dependencies.receivedAt();
  const normalized = locations.map((location) => normalizeDeliveredLocation(location, receivedAt));
  let persisted: readonly PersistedObservedPoint[] = [];
  try {
    persisted = await dependencies.persistBatch(normalized.map(({ point }) => point));
    if (persisted.length !== locations.length) {
      throw new IncompleteLocationBatchPersistenceError(locations.length, persisted.length);
    }
  } catch (error) {
    // A late callback after durable completion has no active session and is not
    // evidence that storage itself failed.
    if (error instanceof MissingActiveRecordingSessionError) throw error;
    const attempted = persisted.at(0);
    dependencies.emitOperational({
      type: "storage_write_failed",
      hikeId: error instanceof ActiveLocationBatchPersistenceError
        ? error.hikeId
        : attempted?.hikeId ?? null,
      deviceSessionId: error instanceof ActiveLocationBatchPersistenceError
        ? error.deviceSessionId
        : attempted?.deviceSessionId ?? null,
    });
    throw error;
  }
  const firstPersisted = persisted[0];
  dependencies.emitOperational({
    type: "batch_persisted",
    hikeId: firstPersisted.hikeId,
    deviceSessionId: firstPersisted.deviceSessionId,
    acceptedCount: persisted.filter((point) => point.accepted).length,
  });

  let emittedCount = 0;
  for (const [index, { coordinate }] of normalized.entries()) {
    if (persisted[index]?.accepted) {
      dependencies.emitAccepted(coordinate);
      emittedCount += 1;
    }
  }

  return {
    deliveredCount: locations.length,
    persistedCount: persisted.length,
    emittedCount,
  };
}
