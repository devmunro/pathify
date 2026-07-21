import type { DeviceStorageAdapter } from "./deviceStorage";

export const deviceStorage: DeviceStorageAdapter = {
  getAvailableBytes(): number | null {
    return null;
  },
};
