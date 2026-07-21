export type TrackingCoordinate = {
  latitude: number;
  longitude: number;
  altitude: number | null;
  observedAt: string;
  receivedAt: string;
  horizontalAccuracyM: number | null;
  verticalAccuracyM: number | null;
  speedMps: number | null;
  headingDegrees: number | null;
  providerTimestampRaw: string | null;
  normalizationError: "invalid_timestamp" | null;
};

export type TrackingPermission = {
  foregroundGranted: boolean;
  backgroundGranted: boolean;
  servicesEnabled: boolean;
};

export type LocationUpdateSubscription = {
  remove(): void;
};

export type BackgroundLocationOperationalEvent =
  | {
      type: "location_task_failed";
    }
  | {
      type: "batch_persisted";
      hikeId: string;
      deviceSessionId: string;
      acceptedCount: number;
    }
  | {
      type: "storage_write_failed";
      hikeId: string | null;
      deviceSessionId: string | null;
    };

export type BackgroundLocationAdapter = {
  requestTrackingPermission(): Promise<TrackingPermission>;
  getCurrentCoordinate(): Promise<TrackingCoordinate>;
  isBackgroundUpdatesRunning(): Promise<boolean>;
  startBackgroundUpdates(): Promise<void>;
  stopBackgroundUpdates(): Promise<void>;
  subscribe(listener: (coordinate: TrackingCoordinate) => void): LocationUpdateSubscription;
  /** Coordinate-free health signals; safe to surface without leaking location data. */
  subscribeOperational(
    listener: (event: BackgroundLocationOperationalEvent) => void
  ): LocationUpdateSubscription;
};

/** TypeScript fallback; Expo resolves the native/web implementation at runtime. */
export const backgroundLocation: BackgroundLocationAdapter = {
  async requestTrackingPermission(): Promise<TrackingPermission> {
    return { foregroundGranted: false, backgroundGranted: false, servicesEnabled: false };
  },
  async getCurrentCoordinate(): Promise<TrackingCoordinate> {
    throw new Error("Background location recording is only available in the native app.");
  },
  async isBackgroundUpdatesRunning(): Promise<boolean> {
    return false;
  },
  async startBackgroundUpdates(): Promise<void> {
    throw new Error("Background location recording is only available in the native app.");
  },
  async stopBackgroundUpdates(): Promise<void> {
    return undefined;
  },
  subscribe(): LocationUpdateSubscription {
    return { remove: () => undefined };
  },
  subscribeOperational(): LocationUpdateSubscription {
    return { remove: () => undefined };
  },
};
