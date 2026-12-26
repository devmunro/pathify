import { createUnavailableOfflineMapProvider } from "./offlineMapProvider.unavailable";

export * from "./offlineMapProvider.shared";

/** Web is intentionally online-only for the initial offline-map milestone. */
export const offlineMapProvider = createUnavailableOfflineMapProvider();
