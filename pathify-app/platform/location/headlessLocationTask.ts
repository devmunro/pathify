import type { ObservedPointInput, PersistedObservedPoint } from "@/utils/database/recordingRepository";

import type { TrackingCoordinate } from "./backgroundLocation";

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
  receivedAt(): string;
};

export type HeadlessLocationTaskResult = {
  deliveredCount: number;
  persistedCount: number;
  emittedCount: number;
};

export function toTrackingCoordinate(
  location: DeliveredLocation,
  receivedAt: string
): TrackingCoordinate {
  return {
    latitude: location.coords.latitude,
    longitude: location.coords.longitude,
    altitude: location.coords.altitude,
    observedAt: new Date(location.timestamp).toISOString(),
    receivedAt,
    horizontalAccuracyM: location.coords.accuracy,
    verticalAccuracyM: location.coords.altitudeAccuracy,
    speedMps: location.coords.speed,
    headingDegrees: location.coords.heading,
  };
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
  const coordinates = locations.map((location) => toTrackingCoordinate(location, receivedAt));
  const persisted = await dependencies.persistBatch(coordinates.map((coordinate) => ({
    latitude: coordinate.latitude,
    longitude: coordinate.longitude,
    altitudeM: coordinate.altitude,
    observedAt: coordinate.observedAt,
    receivedAt: coordinate.receivedAt,
    horizontalAccuracyM: coordinate.horizontalAccuracyM,
    verticalAccuracyM: coordinate.verticalAccuracyM,
    speedMps: coordinate.speedMps,
    headingDegrees: coordinate.headingDegrees,
  })));

  let emittedCount = 0;
  for (const [index, coordinate] of coordinates.entries()) {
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
