import type { SQLiteDatabase } from "expo-sqlite";
import type { HikeSummary } from "@/types/domain";
import { APP_LIMITS } from "@/constants/appLimits";
import { initializeLocalDatabase } from "./database";
import { enqueueOutboxCommand } from "./database/outboxRepository";
import { assertValidAccountId } from "./accountNamespace";
import { canonicalPlannedRouteCreateJson, parsePlannedRouteCreateBody, type PlannedRouteCreateBodyV1 } from "./plannedRouteProtocol";

async function open(owner: string) {
  assertValidAccountId(owner);
  return await initializeLocalDatabase() as SQLiteDatabase | null;
}

export async function persistPlan(owner: string, plan: PlannedRouteCreateBodyV1, remote: HikeSummary[]) {
  const db = await open(owner);
  if (!db) return false;
  const payload = canonicalPlannedRouteCreateJson(plan);
  const now = new Date().toISOString();
  const key = plan.client_route_id;
  const id = "route:create:" + key;
  await db.withExclusiveTransactionAsync(async tx => {
    const active = await readPlans(tx, owner, remote);
    if (active.length >= APP_LIMITS.maxSavedRoutes) throw new Error("Remove a saved route before adding another.");
    await enqueueOutboxCommand(tx, {
      id, idempotencyKey: id, createdAt: now,
      command: {version: 1, kind: "planned_route_create", ownerId: owner, hikeId: null, body: JSON.parse(payload)},
    });
    await tx.runAsync(`INSERT INTO planned_routes (
      owner_id, route_key, client_route_id, route_version, geometry_source, routing_profile,
      title, description, difficulty, terrain_tags_json, estimated_duration_minutes, distance_km,
      elevation_gain_m, path_json, start_location_json, image_url, create_payload_json,
      create_outbox_id, local_created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      owner, key, key, plan.route_version, plan.geometry_source, plan.routing_profile, plan.title,
      plan.description, plan.difficulty, JSON.stringify(plan.terrain_tags), plan.estimated_duration_minutes,
      plan.distance_km, plan.elevation_gain_m, JSON.stringify(plan.path), JSON.stringify(plan.start_location),
      plan.image_url, payload, id, now, now);
  });
  return true;
}

export async function removePlan(owner: string, key: string) {
  const db = await open(owner);
  if (!db) return false;
  let handled = false;
  await db.withExclusiveTransactionAsync(async tx => {
    const row = await tx.getFirstAsync<{create_outbox_id: string; deleted_at: string | null}>(
      "SELECT create_outbox_id, deleted_at FROM planned_routes WHERE owner_id = ? AND client_route_id = ?", owner, key);
    if (!row) return;
    handled = true;
    if (row.deleted_at) return;
    const now = new Date().toISOString();
    const id = "route:delete:" + key;
    await enqueueOutboxCommand(tx, {
      id, idempotencyKey: id, createdAt: now, dependsOnId: row.create_outbox_id,
      command: {version: 1, kind: "planned_route_delete", ownerId: owner, hikeId: null, body: {client_route_id: key}},
    });
    await tx.runAsync(`UPDATE planned_routes SET deleted_at = ?, delete_outbox_id = ?, updated_at = ?
      WHERE owner_id = ? AND client_route_id = ?`, now, id, now, owner, key);
  });
  return handled;
}

async function readPlans(db: SQLiteDatabase, owner: string, remote: HikeSummary[]) {
  const rows = await db.getAllAsync<{
    create_payload_json: string; local_created_at: string; deleted_at: string | null; status: string;
  }>(`SELECT p.create_payload_json, p.local_created_at, p.deleted_at, o.status
    FROM planned_routes p JOIN sync_outbox o ON p.owner_id = o.owner_id AND p.create_outbox_id = o.id
    WHERE p.owner_id = ? ORDER BY p.local_created_at DESC`, owner);
  const byId = new Map(remote.map((route: HikeSummary & {client_route_id?: string}) => [
    route.client_route_id || route.id, route,
  ]));
  for (const row of rows) {
    const plan = parsePlannedRouteCreateBody(JSON.parse(row.create_payload_json));
    if (row.deleted_at) byId.delete(plan.client_route_id);
    else byId.set(plan.client_route_id, {
      ...plan, id: plan.client_route_id, path: [...plan.path], terrain_tags: [...plan.terrain_tags],
      image_url: plan.image_url ?? undefined, duration_minutes: plan.estimated_duration_minutes,
      created_at: row.local_created_at, is_pending: row.status !== "succeeded",
    });
  }
  return Array.from(byId.values());
}

export async function mergedPlans(owner: string, remote: HikeSummary[]) {
  const db = await open(owner);
  return db ? readPlans(db, owner, remote) : remote;
}
