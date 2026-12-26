import type { JsonObject } from "@/utils/database/outboxCodec";
import type { OutboxRecord } from "@/utils/database/outboxRepository";
import { createRecorderSyncRegistry } from "@/utils/recorderSyncRegistry";

const HIKE_ID = "b39ca3a8-29b8-4fcf-836a-eba8e4b213e0";

function record(kind: "recorder_hike_create" | "recorder_hike_update"): OutboxRecord {
  let body: JsonObject;
  if (kind === "recorder_hike_create") {
    body = {
      owner_id: "owner-a", client_hike_id: HIKE_ID, title: "Recorded hike", description: "",
      start_time: "2026-08-17T09:00:00.000Z", route_id: null, route_version: null,
    };
  } else {
    body = {
      owner_id: "owner-a", client_hike_id: HIKE_ID,
      finalization_id: "86bf938d-399d-4ea0-a574-c5a8077b5595",
      finalization_version: 1, expected_hike_version: 1,
      end_time: "2026-08-17T10:00:00.000Z", final_sequence: null,
      distance_km: 4.5, duration_minutes: 60, elevation_gain_m: 123,
    };
  }
  return {
    id: `${HIKE_ID}:${kind}`,
    ownerId: "owner-a",
    idempotencyKey: `${HIKE_ID}:${kind}`,
    hikeId: HIKE_ID,
    commandKind: kind,
    payloadVersion: 1,
    command: { version: 1, kind, ownerId: "owner-a", hikeId: HIKE_ID, body },
    status: "processing",
    attemptCount: 1,
    nextAttemptAt: null,
    leaseToken: "lease",
    leaseExpiresAt: "2026-08-17T09:01:00.000Z",
    lastError: null,
    dependsOnId: null,
    priority: 0,
    sequenceNumber: null,
    completedAt: null,
    createdAt: "2026-08-17T09:00:00.000Z",
    updatedAt: "2026-08-17T09:00:00.000Z",
  };
}

describe("PATH-029 recorder sync registry", () => {
  it("registers only create/finalise and strips local envelope fields", async () => {
    const send = jest.fn().mockResolvedValue({ kind: "success", status: 200 });
    const registry = createRecorderSyncRegistry({ send });
    expect(Object.keys(registry).sort()).toEqual(["recorder_hike_create", "recorder_hike_update"]);
    expect(registry.api_mutation).toBeUndefined();
    expect(registry.recorder_point_create).toBeUndefined();

    await registry.recorder_hike_create!(record("recorder_hike_create"));
    expect(send).toHaveBeenLastCalledWith({
      ownerId: "owner-a",
      method: "POST",
      endpoint: "/hike/hikes",
      body: {
        client_hike_id: HIKE_ID,
        title: "Recorded hike",
        description: "",
        start_time: "2026-08-17T09:00:00.000Z",
        route_id: null,
        route_version: null,
      },
    });

    await registry.recorder_hike_update!(record("recorder_hike_update"));
    expect(send).toHaveBeenLastCalledWith({
      ownerId: "owner-a",
      method: "POST",
      endpoint: `/hike/hikes/${HIKE_ID}/finalise`,
      body: {
        finalization_id: "86bf938d-399d-4ea0-a574-c5a8077b5595",
        finalization_version: 1,
        expected_hike_version: 1,
        end_time: "2026-08-17T10:00:00.000Z",
        final_sequence: null,
        distance_km: 4.5,
        duration_minutes: 60,
        elevation_gain_m: 123,
      },
    });
  });

  it("posts v2 publication bytes and returns a validated grouped acknowledgement", async () => {
    const v2Body: JsonObject = {
      owner_id: "owner-a",
      client_hike_id: HIKE_ID,
      finalization_id: "86bf938d-399d-4ea0-a574-c5a8077b5595",
      finalization_version: 2,
      expected_hike_version: 1,
      title: "Recorded hike",
      notes: null,
      end_time: "2026-08-17T10:00:00.000Z",
      final_sequence: null,
      route_id: null,
      route_version: null,
      events: [
        {
          event_id: "start-event", event_order: 0, segment_id: "segment-a",
          event_type: "recording_started", lifecycle_from: "preparing", lifecycle_to: "recording",
          occurred_at: "2026-08-17T09:00:00.000Z", recorded_at: "2026-08-17T09:00:00.000Z",
        },
        {
          event_id: "finish-event", event_order: 1, segment_id: "segment-a",
          event_type: "completed", lifecycle_from: "recording", lifecycle_to: "completed_local",
          occurred_at: "2026-08-17T10:00:00.000Z", recorded_at: "2026-08-17T10:00:00.000Z",
        },
      ],
      provisional_metrics: {
        schema_version: 1, state: "provisional", distance_m: 0,
        elapsed_time_s: 3600, moving_time_s: 3600, paused_time_s: 0,
        elevation_gain_m: 0, elevation_loss_m: 0,
        highest_altitude_m: null, lowest_altitude_m: null, point_count: 0,
        version: {
          distance_algorithm: "haversine-segments-v2",
          elevation_algorithm: "noise-gate-vertical-accuracy-v2",
          elevation_source: "device",
          moving_time_algorithm: "segment-events-v1",
          simplification_algorithm: "none-v1",
          calculated_at: "2026-08-17T10:00:00.000Z",
          point_sequence: null,
        },
      },
      component_fact_ids: [
        `${HIKE_ID}:segment-event:start-event`,
        `${HIKE_ID}:segment-event:finish-event`,
        `${HIKE_ID}:summary:final`,
      ],
    };
    const update = record("recorder_hike_update");
    update.command = { ...update.command, body: v2Body };
    const response = {
      schema_version: 1, id: "66c20f39d0f83ec6c8c927a1", client_hike_id: HIKE_ID,
      hike_version: 2, lifecycle: "synced",
      finalization_id: v2Body.finalization_id, finalization_version: 2,
      final_sequence: null, latest_sequence: null, route_id: null, route_version: null,
      title: "Recorded hike", notes: null,
      start_time: "2026-08-17T09:00:00.000Z", end_time: "2026-08-17T10:00:00.000Z",
      metrics: {
        ...(v2Body.provisional_metrics as JsonObject),
        state: "canonical",
      },
      current_metric_revision_id: "36bf938d-399d-4ea0-a574-c5a8077b5595",
      terrain_tags: [], created_at: "2026-08-17T09:00:00.000Z",
      updated_at: "2026-08-17T10:00:01.000Z",
    };
    const send = jest.fn().mockResolvedValue({ kind: "success", status: 200, data: response });
    const registry = createRecorderSyncRegistry({ send });

    const outcome = await registry.recorder_hike_update!(update);

    expect(send).toHaveBeenCalledWith(expect.objectContaining({
      ownerId: "owner-a",
      method: "POST",
      endpoint: `/hike/hikes/${HIKE_ID}/finalise-v2`,
      expectJson: true,
    }));
    const requestBody = send.mock.calls[0][0].body;
    expect(requestBody).not.toHaveProperty("owner_id");
    expect(requestBody).not.toHaveProperty("client_hike_id");
    expect(requestBody).not.toHaveProperty("component_fact_ids");
    expect(requestBody).not.toHaveProperty("path");
    expect(outcome).toMatchObject({
      kind: "success",
      acknowledgement: {
        kind: "recorder_finalization_v2",
        proof: { client_hike_id: HIKE_ID, lifecycle: "synced" },
      },
    });
  });

});
