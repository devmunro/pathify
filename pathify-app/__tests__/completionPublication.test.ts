import {
  finalizationV2RequestBody,
  InvalidCompletionPublicationError,
  parseCompletedHikeSyncProof,
  parseRecorderFinalizationV2Body,
  type RecorderFinalizationV2Body,
} from "@/utils/completionPublication";

const OWNER_ID = "account-completion-test";
const HIKE_ID = "11111111-1111-4111-8111-111111111111";
const FINALIZATION_ID = "22222222-2222-4222-8222-222222222222";

function body(): RecorderFinalizationV2Body {
  return {
    owner_id: OWNER_ID,
    client_hike_id: HIKE_ID,
    finalization_id: FINALIZATION_ID,
    finalization_version: 2,
    expected_hike_version: 1,
    title: "Recorded hike",
    notes: "",
    end_time: "2026-08-17T11:00:00.000Z",
    final_sequence: 2,
    route_id: null,
    route_version: null,
    events: [
      {
        event_id: "event-start",
        event_order: 0,
        segment_id: "segment-one",
        event_type: "recording_started",
        lifecycle_from: "preparing",
        lifecycle_to: "recording",
        occurred_at: "2026-08-17T10:00:00.000Z",
        recorded_at: "2026-08-17T10:00:00.100Z",
      },
      {
        event_id: "event-pause",
        event_order: 1,
        segment_id: "segment-one",
        event_type: "paused",
        lifecycle_from: "recording",
        lifecycle_to: "paused",
        occurred_at: "2026-08-17T10:30:00.000Z",
        recorded_at: "2026-08-17T10:30:00.100Z",
      },
      {
        event_id: "event-resume",
        event_order: 2,
        segment_id: "segment-two",
        event_type: "resumed",
        lifecycle_from: "paused",
        lifecycle_to: "recording",
        occurred_at: "2026-08-17T10:35:00.000Z",
        recorded_at: "2026-08-17T10:35:00.100Z",
      },
      {
        event_id: "event-complete",
        event_order: 3,
        segment_id: "segment-two",
        event_type: "completed",
        lifecycle_from: "recording",
        lifecycle_to: "completed_local",
        occurred_at: "2026-08-17T11:00:00.000Z",
        recorded_at: "2026-08-17T11:00:00.100Z",
      },
    ],
    provisional_metrics: {
      schema_version: 1,
      state: "provisional",
      distance_m: 3_250.5,
      elapsed_time_s: 3_600,
      moving_time_s: 3_300,
      paused_time_s: 300,
      elevation_gain_m: 210,
      elevation_loss_m: 180,
      highest_altitude_m: 650,
      lowest_altitude_m: 350,
      point_count: 2,
      version: {
        distance_algorithm: "haversine-segments-v2",
        elevation_algorithm: "noise-gate-vertical-accuracy-v2",
        elevation_source: "device",
        moving_time_algorithm: "segment-events-v1",
        simplification_algorithm: "none-v1",
        calculated_at: "2026-08-17T11:00:00.100Z",
        point_sequence: 2,
      },
    },
    component_fact_ids: [
      `${HIKE_ID}:segment-event:event-start`,
      `${HIKE_ID}:segment-event:event-pause`,
      `${HIKE_ID}:segment-event:event-resume`,
      `${HIKE_ID}:segment-event:event-complete`,
      `${HIKE_ID}:summary:final`,
    ],
  };
}

function proof(command = body()) {
  return {
    schema_version: 1,
    id: "66c20f39d0f83ec6c8c927a1",
    client_hike_id: command.client_hike_id,
    hike_version: 2,
    lifecycle: "synced",
    finalization_id: command.finalization_id,
    finalization_version: 2,
    final_sequence: command.final_sequence,
    latest_sequence: command.final_sequence,
    route_id: command.route_id,
    route_version: command.route_version,
    title: command.title,
    notes: command.notes,
    start_time: command.events[0].occurred_at,
    end_time: command.end_time,
    metrics: {
      ...command.provisional_metrics,
      state: "canonical",
      distance_m: 3_240.25,
      version: {
        ...command.provisional_metrics.version,
        calculated_at: "2026-08-17T11:00:01.000Z",
      },
    },
    current_metric_revision_id: "33333333-3333-4333-8333-333333333333",
    terrain_tags: ["ridge"],
    created_at: "2026-08-17T10:00:00.000Z",
    updated_at: "2026-08-17T11:00:01.000Z",
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe("completion publication v2", () => {
  it("validates the durable envelope and strips local-only identities from the HTTP body", () => {
    const command = parseRecorderFinalizationV2Body(body(), OWNER_ID, HIKE_ID);
    const request = finalizationV2RequestBody(command);

    expect(request).toEqual(expect.objectContaining({
      finalization_id: FINALIZATION_ID,
      finalization_version: 2,
      title: "Recorded hike",
      final_sequence: 2,
    }));
    expect(request).not.toHaveProperty("owner_id");
    expect(request).not.toHaveProperty("client_hike_id");
    expect(request).not.toHaveProperty("component_fact_ids");
    expect(request).not.toHaveProperty("path");
    expect(request.events).toHaveLength(4);
  });

  it("accepts an exact bounded canonical response as the SQLite acknowledgement proof", () => {
    const command = body();
    const parsed = parseCompletedHikeSyncProof(proof(command), command);

    expect(parsed.client_hike_id).toBe(HIKE_ID);
    expect(parsed.lifecycle).toBe("synced");
    expect(parsed.metrics.state).toBe("canonical");
    expect(parsed.metrics.distance_m).toBe(3_240.25);
  });

  it.each([
    ["wrong finalization", (value: any) => { value.finalization_id = "44444444-4444-4444-8444-444444444444"; }],
    ["wrong final sequence", (value: any) => { value.latest_sequence = 1; }],
    ["changed title", (value: any) => { value.title = "Different hike"; }],
    ["raw path field", (value: any) => { value.path = []; }],
    ["invalid metric relation", (value: any) => { value.metrics.elapsed_time_s = 3_601; }],
  ])("rejects a %s response", (_label, mutate) => {
    const command = body();
    const response = clone(proof(command));
    mutate(response);
    expect(() => parseCompletedHikeSyncProof(response, command)).toThrow(
      InvalidCompletionPublicationError
    );
  });

  it.each([
    ["missing summary fact", (value: any) => { value.component_fact_ids.pop(); }],
    ["duplicate fact", (value: any) => { value.component_fact_ids[1] = value.component_fact_ids[0]; }],
    ["non-contiguous order", (value: any) => { value.events[1].event_order = 7; }],
    ["invalid lifecycle", (value: any) => { value.events[1].lifecycle_from = "paused"; }],
    ["end mismatch", (value: any) => { value.events.at(-1).occurred_at = "2026-08-17T10:59:59.000Z"; }],
    ["point high-water mismatch", (value: any) => { value.provisional_metrics.version.point_sequence = 3; }],
    ["embedded points", (value: any) => { value.points = []; }],
  ])("rejects a durable command with %s", (_label, mutate) => {
    const command = clone(body());
    mutate(command);
    expect(() => parseRecorderFinalizationV2Body(command, OWNER_ID, HIKE_ID)).toThrow(
      InvalidCompletionPublicationError
    );
  });
});
