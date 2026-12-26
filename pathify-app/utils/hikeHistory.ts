import type { SQLiteDatabase } from "expo-sqlite";
import type { ActivityFeed, ActivityItem } from "@/types/domain";
import { APP_LIMITS } from "@/constants/appLimits";
import { initializeLocalDatabase } from "./database";

type Metrics = {
  distance_m: number;
  elapsed_time_s: number;
  elevation_gain_m: number;
  highest_altitude_m: number | null;
};
export type HistoryEntry = {
  client_hike_id: string;
  title: string;
  start_time: string;
  metrics: Metrics;
  terrain_tags: string[];
  notes?: string | null;
};
export type HistoryPage = { items: HistoryEntry[]; next_cursor: string | null; has_more: boolean };

export function historyItem(entry: HistoryEntry): ActivityItem {
  return {
    id: entry.client_hike_id, title: entry.title.trim() || "Recorded hike",
    start_time: entry.start_time, description: entry.notes ?? undefined, type: "recorded",
    distance_km: entry.metrics.distance_m / 1000, duration_minutes: entry.metrics.elapsed_time_s / 60,
    elevation_gain_m: entry.metrics.elevation_gain_m, highest_altitude_m: entry.metrics.highest_altitude_m,
    difficulty: null, terrain_tags: entry.terrain_tags, path: [],
  };
}

export async function deviceHistory(owner: string, id?: string): Promise<ActivityItem[]> {
  const db = await initializeLocalDatabase() as SQLiteDatabase | null;
  if (!db) return [];
  const rows = await db.getAllAsync<Metrics & {
    client_hike_id: string; title: string; notes: string | null; started_at: string; lifecycle: string;
  }>(`SELECT h.client_hike_id, h.title, h.notes, h.started_at, h.lifecycle,
      s.distance_m, s.elapsed_time_s, s.elevation_gain_m, s.highest_altitude_m
      FROM hikes h JOIN hike_summaries s ON s.owner_id = h.owner_id AND s.hike_id = h.client_hike_id
      WHERE h.owner_id = ? AND h.lifecycle IN ('completed_local','sync_pending','synced')
      AND (? IS NULL OR h.client_hike_id = ?) ORDER BY h.started_at DESC LIMIT ?`,
    owner, id ?? null, id ?? null, APP_LIMITS.maxRecentActivityItems);
  return rows.map(row => ({
    ...historyItem({...row, start_time: row.started_at, metrics: row, terrain_tags: []}),
    is_pending: row.lifecycle !== "synced",
  }));
}

export function combineHistory(feed: ActivityFeed | null, local: ActivityItem[]): ActivityFeed {
  const items = new Map(local.map(item => [item.id, item]));
  for (const item of feed?.items ?? []) items.set(item.id, item);
  const sorted = [...items.values()].sort((a,b) => Date.parse(b.start_time) - Date.parse(a.start_time));
  const added = local.filter(row => !feed || (row.is_pending && !feed.items.some(item => item.id === row.id)));
  return {
    items: sorted,
    total_hikes: (feed?.total_hikes ?? 0) + added.length,
    total_miles: (feed?.total_miles ?? 0) + added.reduce((sum, row) => sum + row.distance_km / 1.609344, 0),
    total_elevation: (feed?.total_elevation ?? 0) + added.reduce((sum, row) => sum + row.elevation_gain_m, 0),
  };
}

/** Only purge a synced recording after the server acknowledges the owner's deletion. */
export async function eraseSyncedRecording(owner: string, id: string) {
  const db = await initializeLocalDatabase() as SQLiteDatabase | null;
  if (!db) return;
  await db.withExclusiveTransactionAsync(async tx => {
    const hike = await tx.getFirstAsync<{lifecycle: string}>(
      "SELECT lifecycle FROM hikes WHERE owner_id = ? AND client_hike_id = ?", owner, id);
    if (!hike) return;
    if (hike.lifecycle !== "synced") throw new Error("The local recording has not finished syncing.");
    await tx.runAsync(`DELETE FROM sync_point_batch_members WHERE owner_id = ? AND batch_id IN
      (SELECT batch_id FROM sync_point_batches WHERE owner_id = ? AND hike_id = ?)`, owner, owner, id);
    await tx.runAsync("DELETE FROM sync_point_batches WHERE owner_id = ? AND hike_id = ?", owner, id);
    await tx.runAsync("DELETE FROM sync_outbox WHERE owner_id = ? AND hike_id = ?", owner, id);
    await tx.runAsync("DELETE FROM hikes WHERE owner_id = ? AND client_hike_id = ?", owner, id);
    await tx.runAsync(`DELETE FROM local_database_metadata WHERE key = ?
      AND json_extract(value, '$.hikeId') = ?`, "pending_completion_review:" + owner, id);
  });
}
