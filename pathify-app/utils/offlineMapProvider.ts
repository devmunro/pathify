import { createUnavailableOfflineMapProvider } from "./offlineMapProvider.unavailable";

export { createUnavailableOfflineMapProvider } from "./offlineMapProvider.unavailable";
export * from "./offlineMapProvider.shared";

/** Non-native fallback. Metro selects the native or web implementation first. */
export const offlineMapProvider = createUnavailableOfflineMapProvider();
