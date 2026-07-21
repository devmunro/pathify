import { deviceStorage as nativeDeviceStorage } from "@/platform/storage/deviceStorage.native";
import { deviceStorage as webDeviceStorage } from "@/platform/storage/deviceStorage.web";

let mockAvailableDiskSpace: number | Error = 0;

jest.mock("expo-file-system", () => ({
  Paths: {
    get availableDiskSpace(): number {
      if (mockAvailableDiskSpace instanceof Error) throw mockAvailableDiskSpace;
      return mockAvailableDiskSpace;
    },
  },
}));

describe("device storage platform boundary", () => {
  it("preserves zero as valid native capacity evidence", () => {
    mockAvailableDiskSpace = 0;
    expect(nativeDeviceStorage.getAvailableBytes()).toBe(0);
  });

  it("normalizes invalid or failed native probes to unknown", () => {
    mockAvailableDiskSpace = Number.NaN;
    expect(nativeDeviceStorage.getAvailableBytes()).toBeNull();
    mockAvailableDiskSpace = -1;
    expect(nativeDeviceStorage.getAvailableBytes()).toBeNull();
    mockAvailableDiskSpace = new Error("probe unavailable");
    expect(nativeDeviceStorage.getAvailableBytes()).toBeNull();
  });

  it("does not manufacture web capacity evidence", () => {
    expect(webDeviceStorage.getAvailableBytes()).toBeNull();
  });
});
