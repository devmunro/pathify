import {
  decodeOutboxCommand,
  encodeOutboxCommand,
  InvalidOutboxCommandError,
  OUTBOX_PAYLOAD_VERSION,
  type ApiMutationOutboxCommandV1,
  type OutboxCommandV1,
  type RecorderOutboxCommandV1,
} from "@/utils/database/outboxCodec";

const HIKE_ID = "b39ca3a8-29b8-4fcf-836a-eba8e4b213e0";
const FINALIZATION_ID = "86bf938d-399d-4ea0-a574-c5a8077b5595";

function createCommand(): RecorderOutboxCommandV1 {
  return {
    version: OUTBOX_PAYLOAD_VERSION,
    kind: "recorder_hike_create",
    ownerId: "owner-a",
    hikeId: HIKE_ID,
    body: {
      owner_id: "owner-a",
      client_hike_id: HIKE_ID,
      title: "Morning circuit",
      description: "Windy summit",
      start_time: "2026-07-12T09:00:00.000Z",
      route_id: null,
      route_version: null,
    },
  };
}

function finalizationCommand(): RecorderOutboxCommandV1 {
  return {
    version: OUTBOX_PAYLOAD_VERSION,
    kind: "recorder_hike_update",
    ownerId: "owner-a",
    hikeId: HIKE_ID,
    body: {
      owner_id: "owner-a",
      client_hike_id: HIKE_ID,
      finalization_id: FINALIZATION_ID,
      finalization_version: 1,
      expected_hike_version: 1,
      end_time: "2026-07-12T10:00:00.000Z",
      final_sequence: 12,
      distance_km: 8.25,
      duration_minutes: 60,
      elevation_gain_m: 420,
    },
  };
}

function finalizationV2Command(): RecorderOutboxCommandV1 {
  return {
    version: OUTBOX_PAYLOAD_VERSION,
    kind: "recorder_hike_update",
    ownerId: "owner-a",
    hikeId: HIKE_ID,
    body: {
      owner_id: "owner-a", client_hike_id: HIKE_ID, finalization_id: FINALIZATION_ID,
      finalization_version: 2, expected_hike_version: 1, title: "Morning circuit", notes: null,
      end_time: "2026-07-12T10:00:00.000Z", final_sequence: null,
      route_id: null, route_version: null,
      events: [
        {
          event_id: "event-start", event_order: 0, segment_id: "segment-a",
          event_type: "recording_started", lifecycle_from: "preparing", lifecycle_to: "recording",
          occurred_at: "2026-07-12T09:00:00.000Z", recorded_at: "2026-07-12T09:00:00.000Z",
        },
        {
          event_id: "event-finish", event_order: 1, segment_id: "segment-a",
          event_type: "completed", lifecycle_from: "recording", lifecycle_to: "completed_local",
          occurred_at: "2026-07-12T10:00:00.000Z", recorded_at: "2026-07-12T10:00:00.000Z",
        },
      ],
      provisional_metrics: {
        schema_version: 1, state: "provisional", distance_m: 0,
        elapsed_time_s: 3_600, moving_time_s: 3_600, paused_time_s: 0,
        elevation_gain_m: 0, elevation_loss_m: 0,
        highest_altitude_m: null, lowest_altitude_m: null, point_count: 0,
        version: {
          distance_algorithm: "haversine-segments-v2",
          elevation_algorithm: "noise-gate-vertical-accuracy-v2",
          elevation_source: "device", moving_time_algorithm: "segment-events-v1",
          simplification_algorithm: "none-v1", calculated_at: "2026-07-12T10:00:00.000Z",
          point_sequence: null,
        },
      },
      component_fact_ids: [
        `${HIKE_ID}:segment-event:event-start`, `${HIKE_ID}:segment-event:event-finish`,
        `${HIKE_ID}:summary:final`,
      ],
    },
  };
}

function apiCommand(endpoint = "/hike/hikes"): ApiMutationOutboxCommandV1 {
  return {
    version: OUTBOX_PAYLOAD_VERSION,
    kind: "api_mutation",
    ownerId: "owner-a",
    hikeId: null,
    method: "POST",
    endpoint,
    body: { title: "Morning" },
  };
}

describe("PATH-028 typed outbox codec", () => {
  it("round-trips canonical recorder and API commands with stable key ordering", () => {
    for (const command of [createCommand(), finalizationCommand(), finalizationV2Command(), apiCommand()]) {
      const encoded = encodeOutboxCommand(command);
      expect(decodeOutboxCommand(encoded)).toEqual(command);
      expect(encodeOutboxCommand(decodeOutboxCommand(encoded))).toBe(encoded);
    }

    const reordered = createCommand();
    reordered.body = {
      route_version: null,
      title: "Morning circuit",
      owner_id: "owner-a",
      start_time: "2026-07-12T09:00:00.000Z",
      route_id: null,
      description: "Windy summit",
      client_hike_id: HIKE_ID,
    };
    expect(encodeOutboxCommand(reordered)).toBe(encodeOutboxCommand(createCommand()));
  });

  it("fails closed on envelope/body owner and kind-specific hike disagreements", () => {
    const wrongOwner = createCommand();
    wrongOwner.body.owner_id = "owner-b";
    expect(() => encodeOutboxCommand(wrongOwner)).toThrow(/owner_id/);

    const wrongOptionalAlias = createCommand();
    wrongOptionalAlias.body.hikeId = "other-hike";
    expect(() => encodeOutboxCommand(wrongOptionalAlias)).toThrow(/hikeId/);

    const wrongKindAlias: OutboxCommandV1 = {
      version: 1,
      kind: "recorder_summary_update",
      ownerId: "owner-a",
      hikeId: HIKE_ID,
      body: { owner_id: "owner-a", hikeId: HIKE_ID },
    };
    expect(() => encodeOutboxCommand(wrongKindAlias)).toThrow(/hike_id/);
  });

  it.each([
    "//evil.example/hike",
    "/hike//hikes",
    "/hike/../admin",
    "/hike/%2fadmin",
    "/hike/%5cadmin",
    "/hike/hikes?owner=b",
    "/hike/hikes#fragment",
    "/hike\\hikes",
    "/hike/ hikes",
    "/hike/%zz",
    "https://evil.example/hike",
  ])("rejects unsafe API endpoint %s", (endpoint) => {
    expect(() => encodeOutboxCommand(apiCommand(endpoint))).toThrow(InvalidOutboxCommandError);
  });

  it("enforces the bounded server-ready hike create contract", () => {
    const nonUuid = createCommand();
    nonUuid.hikeId = "hike-local";
    nonUuid.body.client_hike_id = "hike-local";
    expect(() => encodeOutboxCommand(nonUuid)).toThrow(/UUID/);

    const pathSnapshot = createCommand();
    pathSnapshot.body.path = [];
    expect(() => encodeOutboxCommand(pathSnapshot)).toThrow(/unsupported field path/);

    const blankTitle = createCommand();
    blankTitle.body.title = "\u00a0";
    expect(() => encodeOutboxCommand(blankTitle)).toThrow(/title/);

    const paddedRoute = createCommand();
    paddedRoute.body.route_id = "\u00a0route";
    expect(() => encodeOutboxCommand(paddedRoute)).toThrow(/route_id/);
  });

  it("requires stable finalization identity, version fencing, and a truthful sequence", () => {
    const invalidId = finalizationCommand();
    invalidId.body.finalization_id = "operation-final";
    expect(() => encodeOutboxCommand(invalidId)).toThrow(/UUID/);

    const invalidVersion = finalizationCommand();
    invalidVersion.body.expected_hike_version = 0;
    expect(() => encodeOutboxCommand(invalidVersion)).toThrow(/expected_hike_version/);

    const invalidSequence = finalizationCommand();
    invalidSequence.body.final_sequence = -1;
    expect(() => encodeOutboxCommand(invalidSequence)).toThrow(/final_sequence/);

    const emptySequence = finalizationCommand();
    emptySequence.body.final_sequence = null;
    expect(decodeOutboxCommand(encodeOutboxCommand(emptySequence))).toEqual(emptySequence);

    const invalidMetric = finalizationCommand();
    invalidMetric.body.distance_km = -1;
    expect(() => encodeOutboxCommand(invalidMetric)).toThrow(/distance_km/);
  });

  it("freezes a bounded v2 publication envelope without raw coordinate fields", () => {
    const command = finalizationV2Command();
    expect(decodeOutboxCommand(encodeOutboxCommand(command))).toEqual(command);

    command.body.points = [];
    expect(() => encodeOutboxCommand(command)).toThrow(/unsupported field points/);
  });

  it("rejects malformed JSON, non-finite values, and circular bodies", () => {
    expect(() => decodeOutboxCommand("{")).toThrow(InvalidOutboxCommandError);

    const nonFinite = apiCommand();
    nonFinite.body.distance = Number.POSITIVE_INFINITY;
    expect(() => encodeOutboxCommand(nonFinite)).toThrow(/non-finite/);

    const circular = apiCommand() as ApiMutationOutboxCommandV1 & { body: Record<string, unknown> };
    circular.body.self = circular.body;
    expect(() => encodeOutboxCommand(circular as ApiMutationOutboxCommandV1)).toThrow(/circular/);
  });

  it("rejects JSON shapes that would silently change during serialization", () => {
    const withSymbol = apiCommand() as ApiMutationOutboxCommandV1 & { body: Record<PropertyKey, unknown> };
    withSymbol.body[Symbol("hidden")] = "lost";
    expect(() => encodeOutboxCommand(withSymbol as ApiMutationOutboxCommandV1)).toThrow(/symbol-keyed/);

    const withAccessor = apiCommand();
    Object.defineProperty(withAccessor.body, "secret", {
      enumerable: true,
      get: () => "invoked",
    });
    expect(() => encodeOutboxCommand(withAccessor)).toThrow(/data property/);

    const withNonEnumerable = apiCommand();
    Object.defineProperty(withNonEnumerable.body, "hidden", {
      enumerable: false,
      value: "lost",
    });
    expect(() => encodeOutboxCommand(withNonEnumerable)).toThrow(/enumerable data property/);

    const sparse = apiCommand();
    sparse.body.items = new Array(2) as never;
    expect(() => encodeOutboxCommand(sparse)).toThrow(/dense JSON array/);

    const withArrayExtra = apiCommand();
    const items = ["one"] as string[] & { extra?: string };
    items.extra = "lost";
    withArrayExtra.body.items = items;
    expect(() => encodeOutboxCommand(withArrayExtra)).toThrow(/non-index array property/);
  });

  it("preserves an own __proto__ JSON key in canonical bytes", () => {
    const command = apiCommand();
    command.body = JSON.parse('{"__proto__":{"polluted":true},"title":"Morning"}') as ApiMutationOutboxCommandV1["body"];

    const encoded = encodeOutboxCommand(command);
    const decoded = decodeOutboxCommand(encoded);

    expect(encoded).toContain('"__proto__":{"polluted":true}');
    expect(Object.prototype.hasOwnProperty.call(decoded.body, "__proto__")).toBe(true);
    expect((decoded.body.__proto__ as { polluted: boolean }).polluted).toBe(true);
  });
});
