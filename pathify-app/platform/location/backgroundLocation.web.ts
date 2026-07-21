import type {
  BackgroundLocationAdapter,
  LocationUpdateSubscription,
  TrackingCoordinate,
  TrackingPermission,
} from "./backgroundLocation";

const unsupported = (): never => {
  throw new Error("Background location recording is only available in the native app.");
};

export const backgroundLocation: BackgroundLocationAdapter = {
  async requestTrackingPermission(): Promise<TrackingPermission> {
    return { foregroundGranted: false, backgroundGranted: false, servicesEnabled: false };
  },
  async getCurrentCoordinate(): Promise<TrackingCoordinate> {
    return unsupported();
  },
  async isBackgroundUpdatesRunning(): Promise<boolean> {
    return false;
  },
  async startBackgroundUpdates(): Promise<void> {
    return unsupported();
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
