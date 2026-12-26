import {
  OfflineMapProviderUnavailableError,
  type OfflineMapProviderEventHandlers,
} from "@/utils/offlineMapProvider.shared";
import { offlineMapProvider } from "@/utils/offlineMapProvider.web";

const handlers: OfflineMapProviderEventHandlers = {
  onProgress: jest.fn(),
  onError: jest.fn(),
};

describe("web offline map provider", () => {
  it("fails every operation truthfully as unavailable", async () => {
    expect(offlineMapProvider.available).toBe(false);
    expect(offlineMapProvider.provider).toBe("unavailable");
    const createInput = {
      providerPackName: "123e4567-e89b-42d3-a456-426614174000",
      bounds: { southWest: [-0.01, -0.01] as const, northEast: [0.01, 0.01] as const },
      minZoom: 10,
      maxZoom: 15,
    };

    await expect(offlineMapProvider.create(createInput, handlers))
      .rejects.toBeInstanceOf(OfflineMapProviderUnavailableError);
    await expect(offlineMapProvider.subscribe(createInput.providerPackName, handlers))
      .rejects.toBeInstanceOf(OfflineMapProviderUnavailableError);
    await expect(offlineMapProvider.list())
      .rejects.toBeInstanceOf(OfflineMapProviderUnavailableError);
    await expect(offlineMapProvider.status(createInput.providerPackName))
      .rejects.toBeInstanceOf(OfflineMapProviderUnavailableError);
    await expect(offlineMapProvider.pause(createInput.providerPackName))
      .rejects.toBeInstanceOf(OfflineMapProviderUnavailableError);
    await expect(offlineMapProvider.resume(createInput.providerPackName))
      .rejects.toBeInstanceOf(OfflineMapProviderUnavailableError);
    await expect(offlineMapProvider.delete(createInput.providerPackName))
      .rejects.toBeInstanceOf(OfflineMapProviderUnavailableError);
  });
});
