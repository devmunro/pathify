import { createMapLibrary, type Download, type MapStore } from "@/utils/offlineLibrary";
import { OfflineMapPackNotFoundError, type OfflineMapProvider } from "@/utils/offlineMaps";
import type { SavedHike } from "@/types/domain";

let mockSequence = 0;
jest.mock("expo-crypto", () => ({
  randomUUID: () => `12345678-1234-4234-8234-${String(++mockSequence).padStart(12, "0")}`,
}));
jest.mock("@/utils/database", () => ({}));
jest.mock("@/utils/offlineMapProvider", () => ({ offlineMapProvider: {} }));

const route: SavedHike = {
  id: "test-route", title: "Ridge", savedType: "planned", created_at: "2026-01-01",
  path: Array.from({length: 21}, (_, i) => ({lat: 51 + i * 0.006, lng: -1})),
  distance_km: 13.3, duration_minutes: 180, elevation_gain_m: 120, difficulty: 2, terrain_tags: [],
};

function fixture() {
  const rows = new Map<string, string>();
  const store: MapStore = {
    async list(owner) { return rows.has(owner) ? [JSON.parse(rows.get(owner)!) as Download] : []; },
    async save(owner, entry) { rows.set(owner, JSON.stringify(entry)); },
    async remove(owner) { rows.delete(owner); },
  };
  const packs = new Map<string, string>();
  const provider = {
    available: true,
    create: jest.fn(async ({providerPackName}) => { packs.set(providerPackName, "active"); }),
    status: async (name: string) => {
      const state = packs.get(name);
      if (!state) throw new OfflineMapPackNotFoundError("status", name);
      return { state, completedResourceSizeBytes: 512, percentage: state === "complete" ? 100 : 30 };
    },
    pause: async (name: string) => packs.set(name, "inactive"),
    resume: async (name: string) => packs.set(name, "active"),
    delete: async (name: string) => {
      if (!packs.delete(name)) throw new OfflineMapPackNotFoundError("delete", name);
    },
  } as unknown as OfflineMapProvider;
  return { packs, provider, restart: () => createMapLibrary(store, provider) };
}

it("reopens the route without the API and requires all native sections after restart", async () => {
  const { restart, packs, provider } = fixture();
  const run = restart();
  const [[first]] = await Promise.all([run("a", "download", route), run("a", "download", route)]);
  expect(first.names.length).toBeGreaterThan(1);
  expect(provider.create).toHaveBeenCalledTimes(1);
  expect(await run("b", "refresh")).toEqual([]);
  expect((await run("a", "pause", route))[0].state).toBe("paused");
  expect((await restart()("a", "resume", route))[0].state).toBe("downloading");
  for (const name of first.names) {
    expect(packs.get(name)).toBe("active");
    packs.set(name, "complete");
    await run("a", "refresh");
  }
  expect((await restart()("a", "refresh"))[0]).toMatchObject({
    state: "ready", percent: 100, bytes: first.names.length * 512, route,
  });
  packs.delete(first.names[0]);
  expect((await restart()("a", "refresh"))[0].state).toBe("failed");
  expect(await run("a", "delete", route)).toEqual([]);
  expect(packs.size).toBe(0);
});

it("rejects invalid paths before allocating a pack", async () => {
  const {restart, provider} = fixture();
  await expect(restart()("a", "download", {...route, path: []})).rejects.toThrow();
  expect(provider.create).not.toHaveBeenCalled();
});
