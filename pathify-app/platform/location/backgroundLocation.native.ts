import { DeviceEventEmitter } from "react-native";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";

import { logger } from "@/utils/logger";
import { initializeLocalDatabase } from "@/utils/database/index.native";
import { RecordingRepository, type ObservedPointInput } from "@/utils/database/recordingRepository";

import type {
  BackgroundLocationAdapter,
  LocationUpdateSubscription,
  TrackingCoordinate,
  TrackingPermission,
} from "./backgroundLocation";

export const BACKGROUND_LOCATION_TASK = "pathify-background-location-v1";
const LOCATION_UPDATE_EVENT = "pathify-background-location-update-v1";

function toTrackingCoordinate(location: Location.LocationObject): TrackingCoordinate {
  const receivedAt = new Date().toISOString();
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

function toObservedPoint(location: Location.LocationObject, receivedAt: string): ObservedPointInput {
  return {
    latitude: location.coords.latitude,
    longitude: location.coords.longitude,
    altitudeM: location.coords.altitude,
    observedAt: new Date(location.timestamp).toISOString(),
    receivedAt,
    horizontalAccuracyM: location.coords.accuracy,
    verticalAccuracyM: location.coords.altitudeAccuracy,
    speedMps: location.coords.speed,
    headingDegrees: location.coords.heading,
  };
}

// This module is imported by the app root, not by a component lifecycle. Expo
// may launch the JS bundle solely to execute this task while no view is mounted.
if (!TaskManager.isTaskDefined(BACKGROUND_LOCATION_TASK)) {
  TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async ({ data, error }) => {
    if (error) {
      logger.error("Background location task failed");
      return;
    }

    const locations = (data as { locations?: Location.LocationObject[] } | undefined)?.locations ?? [];
    if (locations.length === 0) return;

    try {
      const database = await initializeLocalDatabase();
      const persisted = await new RecordingRepository(database).persistActiveLocationBatch(
        locations.map((location) => toObservedPoint(location, new Date().toISOString()))
      );
      for (const [index, location] of locations.entries()) {
        if (persisted[index]?.accepted) {
          DeviceEventEmitter.emit(LOCATION_UPDATE_EVENT, toTrackingCoordinate(location));
        }
      }
    } catch (persistenceError) {
      logger.error("Unable to persist background location batch", persistenceError);
      return;
    }

  });
}

export const backgroundLocation: BackgroundLocationAdapter = {
  async requestTrackingPermission(): Promise<TrackingPermission> {
    const foreground = await Location.requestForegroundPermissionsAsync();
    if (foreground.status !== "granted") {
      return { foregroundGranted: false, backgroundGranted: false, servicesEnabled: false };
    }

    const servicesEnabled = await Location.hasServicesEnabledAsync();
    const backgroundAvailable = await Location.isBackgroundLocationAvailableAsync();
    const background = backgroundAvailable
      ? await Location.requestBackgroundPermissionsAsync()
      : { status: "denied" as const };

    return {
      foregroundGranted: true,
      backgroundGranted: background.status === "granted",
      servicesEnabled,
    };
  },

  async getCurrentCoordinate(): Promise<TrackingCoordinate> {
    const location = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.BestForNavigation });
    return toTrackingCoordinate(location);
  },

  async startBackgroundUpdates(): Promise<void> {
    if (await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK)) return;

    await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
      accuracy: Location.Accuracy.BestForNavigation,
      timeInterval: 5000,
      distanceInterval: 2,
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: "Pathify: Recording Hike",
        notificationBody: "Tracking your journey...",
        notificationColor: "#17340e",
      },
    });
  },

  async stopBackgroundUpdates(): Promise<void> {
    if (!(await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK))) return;
    await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
  },

  subscribe(listener: (coordinate: TrackingCoordinate) => void): LocationUpdateSubscription {
    return DeviceEventEmitter.addListener(LOCATION_UPDATE_EVENT, listener);
  },
};
