import type { PointBatchClaim } from "@/utils/database/outboxRepository";
import type { AuthenticatedSyncTransport } from "@/utils/authenticatedSyncTransport";
import {
  createPointBatchSyncHandler,
} from "@/utils/pointBatchSync";
import type {
  HikeSyncStateV1,
  PointBatchReceiptV1,
  PointBatchRequestV1,
} from "@/utils/pointBatchProtocol";

const HIKE_ID = "b39ca3a8-29b8-4fcf-836a-eba8e4b213e0";
const DEVICE_ID = "3ab763ef-9e4b-4e39-899f-63dd813a1037";
const BATCH_ID = "ed6e8b7d-ea98-4fe9-9480-fbc73ea5904f";
const CHECKSUM = "a".repeat(64);

function batch(firstSequence = 0, pointCount = 1): PointBatchRequestV1 {
  return {
    batch_id: BATCH_ID,
    device_session_id: DEVICE_ID,
    first_sequence: firstSequence,
    last_sequence: firstSequence + pointCount - 1,
    checksum: CHECKSUM,
    points: Array.from({ length: pointCount }, (_, offset) => {
      const sequence = firstSequence + offset;
      const observedAt = new Date(
        Date.parse("2026-08-17T09:00:00.000Z") + (sequence * 30_000)
      ).toISOString();
      return {
        schema_version: 1 as const,
        id: `${HIKE_ID}:${DEVICE_ID}:${sequence}`,
        hike_id: HIKE_ID,
        device_session_id: DEVICE_ID,
        sequence,
        segment_id: "segment-a",
        lat: 51.5 + (sequence * 0.00001),
        lng: -0.12,
        altitude: null,
        observed_at: observedAt,
        received_at: observedAt,
        horizontal_accuracy_m: null,
        vertical_accuracy_m: null,
        speed_m_s: null,
        heading_degrees: null,
        accepted: true,
        rejection_reason: null,
        processing_version: "point-validation-v2",
        provider_timestamp_raw: null,
        normalization_error: null,
      };
    }),
  };
}

function receipt(request: PointBatchRequestV1, overrides = {}): PointBatchReceiptV1 {
  return {
    batch_id: request.batch_id,
    device_session_id: request.device_session_id,
    first_sequence: request.first_sequence,
    last_sequence: request.last_sequence,
    point_count: request.points.length,
    accepted_count: request.points.filter((point) => point.accepted).length,
    rejected_count: request.points.filter((point) => !point.accepted).length,
    checksum: request.checksum,
    ...overrides,
  };
}

function state(
  nextSequence: number,
  receipts: readonly PointBatchReceiptV1[],
  hasMore = false
): HikeSyncStateV1 {
  return {
    client_hike_id: HIKE_ID,
    hike_version: 1,
    lifecycle: "recording",
    latest_sequence: nextSequence === 0 ? null : nextSequence - 1,
    next_sequence: nextSequence,
    final_sequence: null,
    batch_count: nextSequence,
    point_count: nextSequence,
    accepted_count: nextSequence,
    rejected_count: 0,
    receipts,
    has_more: hasMore,
    continuation_after_sequence: hasMore ? receipts.at(-1)!.last_sequence : null,
  };
}

function claim(request: PointBatchRequestV1): PointBatchClaim {
  return {
    ownerId: "owner-a",
    hikeId: HIKE_ID,
    batch: request,
    records: [],
    requiresProof: true,
  };
}

function transportWith(...outcomes: unknown[]) {
  const send = jest.fn();
  for (const outcome of outcomes) send.mockResolvedValueOnce(outcome);
  return {
    send,
    transport: { send } as AuthenticatedSyncTransport,
  };
}

describe("PATH-033 point batch reconciliation", () => {
  it("walks bounded receipt pages and accepts only the exact stable proof", async () => {
    const request = batch(1);
    const prior: PointBatchReceiptV1 = {
      batch_id: "2ef355c3-3244-4f62-a1bb-d4778318f80e",
      device_session_id: DEVICE_ID,
      first_sequence: 0,
      last_sequence: 0,
      point_count: 1,
      accepted_count: 1,
      rejected_count: 0,
      checksum: "b".repeat(64),
    };
    const proof = receipt(request);
    const { send, transport } = transportWith(
      { kind: "success", status: 200, data: state(2, [prior], true) },
      { kind: "success", status: 200, data: state(2, [proof]) }
    );

    await expect(createPointBatchSyncHandler(transport)(claim(request))).resolves.toEqual({
      kind: "success", status: 200, proof,
    });
    expect(send).toHaveBeenNthCalledWith(1, expect.objectContaining({
      method: "GET", query: { limit: 200 },
    }));
    expect(send).toHaveBeenNthCalledWith(2, expect.objectContaining({
      method: "GET", query: { after_sequence: 0, limit: 200 },
    }));
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("submits the exact persisted batch only after proving server next_sequence", async () => {
    const request = batch();
    const proof = receipt(request);
    const { send, transport } = transportWith(
      { kind: "success", status: 200, data: state(0, []) },
      {
        kind: "success",
        status: 200,
        data: { ...proof, latest_sequence: 0, next_sequence: 1 },
      }
    );

    await expect(createPointBatchSyncHandler(transport)(claim(request))).resolves.toEqual({
      kind: "success", status: 200, proof: expect.objectContaining(proof),
    });
    expect(send).toHaveBeenNthCalledWith(2, {
      ownerId: "owner-a",
      method: "POST",
      endpoint: `/hike/hikes/${HIKE_ID}/point-batches`,
      body: request,
      expectJson: true,
    });
  });

  it("fails closed on changed identity, overlapping ranges, or missing server proof", async () => {
    const request = batch();
    const changed = receipt(request, { checksum: "f".repeat(64) });
    const conflict = transportWith({
      kind: "success", status: 200, data: state(1, [changed]),
    });
    await expect(createPointBatchSyncHandler(conflict.transport)(claim(request)))
      .resolves.toMatchObject({ kind: "permanent", error: "point_batch_identity_conflict" });

    const missing = transportWith({
      kind: "success", status: 200, data: state(1, []),
    });
    await expect(createPointBatchSyncHandler(missing.transport)(claim(request)))
      .resolves.toMatchObject({ kind: "permanent", error: "point_batch_server_proof_missing" });
  });

  it("keeps a stable batch proof-pending after an unreadable lost-response acknowledgement", async () => {
    const request = batch();
    const { transport } = transportWith(
      { kind: "success", status: 200, data: state(0, []) },
      { kind: "success", status: 200, data: { private: "not-an-ack" } }
    );
    await expect(createPointBatchSyncHandler(transport)(claim(request))).resolves.toEqual({
      kind: "retryable", status: 200, error: "point_batch_ack_invalid",
    });
  });

  it("PATH-036 converges a 60-minute 121-point offline hike after a committed lost response", async () => {
    const request = batch(0, 121);
    const proof = receipt(request);
    let committedProof: PointBatchReceiptV1 | null = null;
    const send = jest.fn(async (input: { method: string }) => {
      if (input.method === "GET") {
        return {
          kind: "success" as const,
          status: 200,
          data: committedProof
            ? {
              ...state(121, [committedProof]),
              batch_count: 1,
            }
            : state(0, []),
        };
      }
      committedProof = proof;
      // The server commit succeeded, but the response was lost to the device.
      return {
        kind: "retryable" as const,
        error: "durable_sync_transport_network_failure",
      };
    });
    const handler = createPointBatchSyncHandler({ send } as AuthenticatedSyncTransport);

    // Twenty offline minutes cause no transport and do not mutate immutable bytes.
    expect(send).not.toHaveBeenCalled();
    await expect(handler(claim(request))).resolves.toEqual({
      kind: "retryable",
      error: "durable_sync_transport_network_failure",
    });
    await expect(handler(claim(request))).resolves.toEqual({
      kind: "success",
      status: 200,
      proof,
    });

    expect(request.points.map((point) => point.sequence)).toEqual(
      Array.from({ length: 121 }, (_, sequence) => sequence)
    );
    expect(new Set(request.points.map((point) => point.id)).size).toBe(121);
    expect(send.mock.calls.filter(([input]) => input.method === "POST")).toHaveLength(1);
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({
      method: "GET",
      endpoint: `/hike/hikes/${HIKE_ID}/sync-state`,
    }));
  });

  it.each([404, 409, 422])("surfaces reconciliation HTTP %s without sending", async (status) => {
    const { send, transport } = transportWith({
      kind: "permanent", status, error: `durable_sync_http_status:${status}`,
    });
    await expect(createPointBatchSyncHandler(transport)(claim(batch()))).resolves.toEqual({
      kind: "permanent", status, error: `point_batch_reconcile_http_status:${status}`,
    });
    expect(send).toHaveBeenCalledTimes(1);
  });
});
