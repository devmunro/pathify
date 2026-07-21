export type DeviceStorageAdapter = {
  /** Available device bytes, or null when this platform cannot report them. */
  getAvailableBytes(): number | null;
};

/** TypeScript fallback; Expo resolves the native/web implementation at runtime. */
export const deviceStorage: DeviceStorageAdapter = {
  getAvailableBytes(): number | null {
    return null;
  },
};
