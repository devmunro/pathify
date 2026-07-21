import { Paths } from "expo-file-system";

import type { DeviceStorageAdapter } from "./deviceStorage";

export const deviceStorage: DeviceStorageAdapter = {
  getAvailableBytes(): number | null {
    try {
      const availableBytes = Paths.availableDiskSpace;
      return Number.isFinite(availableBytes) && availableBytes >= 0 ? availableBytes : null;
    } catch {
      return null;
    }
  },
};
