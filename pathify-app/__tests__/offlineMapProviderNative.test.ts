jest.mock("@rnmapbox/maps", () => ({
  __esModule: true,
  default: {
    StyleURL: { Outdoors: "mapbox://styles/mapbox/outdoors-v11" },
    OfflinePackDownloadState: { Inactive: 0, Active: 1, Complete: 2, Unknown: 3 },
    offlineManager: {
      createPack: jest.fn(),
      getPack: jest.fn(),
      getPacks: jest.fn(),
      subscribe: jest.fn(),
      unsubscribe: jest.fn(),
      deletePack: jest.fn(),
    },
  },
}));

jest.mock("expo-crypto", () => ({
  randomUUID: jest.fn(() => "323e4567-e89b-42d3-a456-426614174000"),
}));

import Mapbox from "@rnmapbox/maps";
import {
  InvalidOfflineMapProviderRequestError,
  InvalidOfflineMapProviderResponseError,
  OfflineMapPackNotFoundError,
  OfflineMapProviderOperationError,
  createOpaqueOfflineMapProviderPackName,
  type CreateOfflineMapProviderPackInput,
} from "@/utils/offlineMapProvider.shared";
import { offlineMapProvider } from "@/utils/offlineMapProvider.native";

const PACK_NAME = "123e4567-e89b-42d3-a456-426614174000";
const OTHER_PACK_NAME = "223e4567-e89b-42d3-a456-426614174000";

const manager = Mapbox.offlineManager as unknown as {
  createPack: jest.Mock;
  getPack: jest.Mock;
  getPacks: jest.Mock;
  subscribe: jest.Mock;
  unsubscribe: jest.Mock;
  deletePack: jest.Mock;
};

function progress(
  providerPackName: string = PACK_NAME,
  overrides: Record<string, unknown> = {}
) {
  return {
    name: providerPackName,
    state: 1,
    percentage: 25,
    completedResourceSize: 12_345,
    completedTileSize: 10_000,
    completedTileCount: 20,
    completedResourceCount: 30,
    requiredResourceCount: 120,
    ...overrides,
  };
}

function nativePack(providerPackName: string = PACK_NAME) {
  return {
    name: providerPackName,
    status: jest.fn().mockResolvedValue(progress(providerPackName)),
    pause: jest.fn().mockResolvedValue(undefined),
    resume: jest.fn().mockResolvedValue(undefined),
  };
}

function createInput(
  overrides: Partial<CreateOfflineMapProviderPackInput> = {}
): CreateOfflineMapProviderPackInput {
  return {
    providerPackName: PACK_NAME,
    bounds: { southWest: [-0.01, -0.01], northEast: [0.01, 0.01] },
    minZoom: 10,
    maxZoom: 15,
    ...overrides,
  };
}

describe("native offline map provider", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    manager.getPack.mockResolvedValue(undefined);
    manager.getPacks.mockResolvedValue([]);
    manager.createPack.mockResolvedValue(undefined);
    manager.subscribe.mockResolvedValue(undefined);
    manager.deletePack.mockResolvedValue(undefined);
  });

  it("creates only a bounded Outdoors pack and emits normalized actual progress", async () => {
    const onProgress = jest.fn();
    const onError = jest.fn();
    await offlineMapProvider.create(createInput(), { onProgress, onError });

    expect(manager.createPack).toHaveBeenCalledTimes(1);
    expect(manager.createPack.mock.calls[0][0]).toEqual({
      name: PACK_NAME,
      styleURL: "mapbox://styles/mapbox/outdoors-v11",
      bounds: [[0.01, 0.01], [-0.01, -0.01]],
      minZoom: 10,
      maxZoom: 15,
      metadata: { pathifyOfflineSchemaVersion: 1 },
    });

    manager.createPack.mock.calls[0][1](nativePack(), progress());
    expect(onProgress).toHaveBeenCalledWith({
      providerPackName: PACK_NAME,
      state: "active",
      percentage: 25,
      completedResourceSizeBytes: 12_345,
      completedTileSizeBytes: 10_000,
      completedTileCount: 20,
      completedResourceCount: 30,
      requiredResourceCount: 120,
    });
    expect(onError).not.toHaveBeenCalled();
  });

  it("surfaces provider and malformed progress events as typed errors", async () => {
    const onProgress = jest.fn();
    const onError = jest.fn();
    await offlineMapProvider.create(createInput(), { onProgress, onError });

    manager.createPack.mock.calls[0][1](nativePack(), progress(OTHER_PACK_NAME));
    expect(onProgress).not.toHaveBeenCalled();
    expect(onError).toHaveBeenLastCalledWith(expect.any(InvalidOfflineMapProviderResponseError));

    manager.createPack.mock.calls[0][2](nativePack(), {
      name: PACK_NAME,
      message: "provider network failed",
    });
    expect(onError).toHaveBeenLastCalledWith(expect.any(OfflineMapProviderOperationError));
  });

  it("rejects identifying names, zoom changes, and oversized boxes before native calls", async () => {
    const handlers = { onProgress: jest.fn(), onError: jest.fn() };
    await expect(offlineMapProvider.create(
      createInput({ providerPackName: "owner-route-cairngorms" }),
      handlers
    )).rejects.toBeInstanceOf(InvalidOfflineMapProviderRequestError);
    await expect(offlineMapProvider.create(createInput({ maxZoom: 16 }), handlers))
      .rejects.toBeInstanceOf(InvalidOfflineMapProviderRequestError);
    await expect(offlineMapProvider.create(
      createInput({ bounds: { southWest: [-1, -1], northEast: [1, 1] } }),
      handlers
    )).rejects.toBeInstanceOf(InvalidOfflineMapProviderRequestError);
    expect(manager.createPack).not.toHaveBeenCalled();
  });

  it("lists and reads provider-reported status without inventing sizes", async () => {
    const firstPack = nativePack(PACK_NAME);
    const secondPack = nativePack(OTHER_PACK_NAME);
    secondPack.status.mockResolvedValue(progress(OTHER_PACK_NAME, { state: 2, percentage: 100 }));
    manager.getPacks.mockResolvedValue([firstPack, secondPack]);

    await expect(offlineMapProvider.list()).resolves.toEqual([
      expect.objectContaining({
        providerPackName: PACK_NAME,
        progress: expect.objectContaining({ completedResourceSizeBytes: 12_345 }),
      }),
      expect.objectContaining({
        providerPackName: OTHER_PACK_NAME,
        progress: expect.objectContaining({ state: "complete", percentage: 100 }),
      }),
    ]);

    manager.getPack.mockResolvedValue(firstPack);
    await expect(offlineMapProvider.status(PACK_NAME)).resolves.toMatchObject({
      providerPackName: PACK_NAME,
      completedResourceSizeBytes: 12_345,
    });
  });

  it("supports subscription cleanup, pause, resume, and delete with missing-pack truth", async () => {
    const pack = nativePack();
    manager.getPack.mockResolvedValue(pack);
    const unsubscribe = await offlineMapProvider.subscribe(PACK_NAME, {
      onProgress: jest.fn(),
      onError: jest.fn(),
    });
    unsubscribe();
    unsubscribe();
    expect(manager.unsubscribe).toHaveBeenCalledTimes(1);

    await offlineMapProvider.pause(PACK_NAME);
    await offlineMapProvider.resume(PACK_NAME);
    await offlineMapProvider.delete(PACK_NAME);
    expect(pack.pause).toHaveBeenCalledTimes(1);
    expect(pack.resume).toHaveBeenCalledTimes(1);
    expect(manager.deletePack).toHaveBeenCalledWith(PACK_NAME);

    manager.getPack.mockResolvedValue(undefined);
    await expect(offlineMapProvider.status(PACK_NAME)).rejects.toBeInstanceOf(
      OfflineMapPackNotFoundError
    );
  });

  it("generates provider identities with secure opaque UUIDs", () => {
    expect(createOpaqueOfflineMapProviderPackName()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );
  });
});
