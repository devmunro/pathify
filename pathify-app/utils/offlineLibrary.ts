import type { SavedHike } from "@/types/domain";
import type { SQLiteDatabase } from "expo-sqlite";
import { initializeLocalDatabase } from "./database";
import { assertValidAccountId } from "./accountNamespace";
import { planOfflineRouteCorridor } from "./offlineCorridor";
import {
  createOpaqueOfflineMapProviderPackName, offlineMapProvider,
  OfflineMapPackNotFoundError, type OfflineMapProvider,
} from "./offlineMaps";

export type Download = {
  route: SavedHike;
  names: string[];
  state: "queued" | "downloading" | "paused" | "failed" | "ready" | "deleting";
  bytes: number;
  percent: number;
};

export interface MapStore {
  list(owner: string): Promise<Download[]>;
  save(owner: string, entry: Download): Promise<void>;
  remove(owner: string, id: string): Promise<void>;
}

async function database() {
  const db = await initializeLocalDatabase() as SQLiteDatabase | null;
  if (!db) throw new Error("Device storage unavailable");
  await db.execAsync(`CREATE TABLE IF NOT EXISTS offline_library_v1 (
    owner TEXT NOT NULL, route TEXT NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY (owner, route))`);
  return db;
}

const storage: MapStore = {
  async list(owner) {
    const rows = await (await database()).getAllAsync<{data: string}>(
      "SELECT data FROM offline_library_v1 WHERE owner = ?", owner);
    return rows.map(row => JSON.parse(row.data) as Download);
  },
  async save(owner, entry) {
    await (await database()).runAsync(
      "INSERT OR REPLACE INTO offline_library_v1 VALUES (?, ?, ?)",
      owner, entry.route.id, JSON.stringify(entry));
  },
  async remove(owner, id) {
    await (await database()).runAsync(
      "DELETE FROM offline_library_v1 WHERE owner = ? AND route = ?", owner, id);
  },
};

function corridor(route: SavedHike) {
  const result = planOfflineRouteCorridor(route.path.map(p => [p.lng, p.lat]));
  if (!result.valid) throw new Error(result.message);
  return result.plan.segments;
}

export type MapAction = "download" | "pause" | "resume" | "delete" | "refresh";

export function createMapLibrary(store: MapStore, provider: OfflineMapProvider) {
  let tail = Promise.resolve();
  const failures = new Set<string>();

  async function run(owner: string, action: MapAction, route?: SavedHike) {
    assertValidAccountId(owner);
    if (!provider.available) throw new Error("Offline maps unavailable");
    const items = await store.list(owner);
    if (route && action === "download" && !items.some(x => x.route.id === route.id)) {
      const entry: Download = {
        route, names: corridor(route).map(() => createOpaqueOfflineMapProviderPackName()),
        state: "queued", percent: 0, bytes: 0,
      };
      await store.save(owner, entry);
      items.push(entry);
    }
    for (const item of items) {
      const selected = item.route.id === route?.id;
      if (selected && action === "delete") {
        item.state = "deleting";
        await store.save(owner, item);
      }
      if (item.state === "deleting") {
        for (const name of item.names) {
          try { await provider.delete(name); }
          catch (error) { if (!(error instanceof OfflineMapPackNotFoundError)) throw error; }
          failures.delete(name);
        }
        await store.remove(owner, item.route.id);
        continue;
      }

      const previous = JSON.stringify(item);
      try {
        const segments = corridor(item.route);
        if (segments.length !== item.names.length) throw new Error("Invalid map");
        if (selected && action === "pause") item.state = "paused";
        if (selected && action === "resume") {
          item.state = "queued";
          item.names.forEach(name => failures.delete(name));
        }
        let percent = 0;
        let bytes = 0;
        let complete = 0;
        let started = false;
        for (const [i, name] of item.names.entries()) {
          if (failures.has(name)) item.state = "failed";
          const status = await provider.status(name).catch(error => {
            if (error instanceof OfflineMapPackNotFoundError) return null;
            throw error;
          });
          if (status) {
            bytes += status.completedResourceSizeBytes;
            percent += status.percentage;
            if (status.state === "complete") {
              complete++;
              continue;
            }
          }
          if (item.state === "ready") item.state = "failed";
          if (item.state === "paused" || item.state === "failed") {
            if (status?.state === "active") await provider.pause(name);
            continue;
          }
          if (started) continue;
          started = true;
          if (!status) {
            const { bounds, minZoom, maxZoom } = segments[i];
            await provider.create({ providerPackName: name, bounds, minZoom, maxZoom }, {
              onProgress: () => {}, onError: () => failures.add(name),
            });
          } else if (status.state !== "active") {
            if (item.state === "downloading") item.state = "failed";
            else await provider.resume(name);
          }
        }
        item.bytes = bytes;
        if (complete === segments.length) item.state = "ready";
        else if (item.state === "queued") item.state = "downloading";
        item.percent = item.state === "ready" ? 100 : Math.min(99, Math.floor(percent / segments.length));
      } catch {
        item.state = "failed";
      }
      if (JSON.stringify(item) !== previous) await store.save(owner, item);
    }
    return items.filter(item => item.state !== "deleting");
  }

  return (...args: Parameters<typeof run>) => {
    const result = tail.then(() => run(...args));
    tail = result.then(() => {}, () => {});
    return result;
  };
}

export const manageMaps = createMapLibrary(storage, offlineMapProvider);
