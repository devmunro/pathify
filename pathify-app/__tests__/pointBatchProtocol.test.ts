import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

const mockCreateHash = createHash;
jest.mock("expo-crypto", () => ({
  CryptoDigestAlgorithm: { SHA256: "SHA-256" },
  digestStringAsync: async (_algorithm: string, value: string) =>
    mockCreateHash("sha256").update(value, "utf8").digest("hex"),
}));

import type { RecorderOutboxCommandV1 } from "@/utils/database/outboxCodec";
import {
  buildPointBatchRequest,
  canonicalPointBatchChecksumString,
  parseHikeSyncState,
  parsePointBatchAck,
  pointBatchReceiptMatches,
} from "@/utils/pointBatchProtocol";

const HIKE_ID = "b39ca3a8-29b8-4fcf-836a-eba8e4b213e0";
const BATCH_ID = "ed6e8b7d-ea98-4fe9-9480-fbc73ea5904f";
const DEVICE_ID = "3ab763ef-9e4b-4e39-899f-63dd813a1037";
const SEGMENT_ID = "3a56a109-fca7-4e92-9066-86ad91209e31";
const GOLDEN = "edb797286860d134d268ff48fd253f6ded49786ef56a5cf7aae7328fbf582e46";

function command(sequence: number, overrides: Record<string, unknown> = {}): RecorderOutboxCommandV1 {
  return {
    version: 1,
    kind: "recorder_point_create",
    ownerId: "owner-a",
    hikeId: HIKE_ID,
    body: {
      owner_id: "owner-a",
      ownerId: "owner-a",
      hikeId: HIKE_ID,
      deviceSessionId: DEVICE_ID,
      segmentId: SEGMENT_ID,
      sequence,
      latitude: 51.5074 + sequence * 0.0001,
      longitude: -0.1278,
      altitudeM: 45.2,
      observedAt: `2026-08-17T09:00:0${sequence}Z`,
      receivedAt: `2026-08-17T09:00:0${sequence}Z`,
      horizontalAccuracyM: 8,
      verticalAccuracyM: 12,
      speedMps: 1.2,
      headingDegrees: 90,
      accepted: true,
      rejectionReason: null,
      processingVersion: "point-validation-v2",
      providerTimestampRaw: "1786957200000",
      normalizationError: null,
      ...overrides,
    },
  };
}

describe("PATH-033 point batch protocol", () => {
  it("matches the language-neutral canonical bytes and SHA-256 golden fixture", async () => {
    const batch = await buildPointBatchRequest(HIKE_ID, BATCH_ID, [
      command(0),
      command(1, {
        segmentId: `${DEVICE_ID}:gap:1`,
        latitude: 91,
        accepted: false,
        rejectionReason: "invalid_coordinate",
      }),
      command(2, {
        altitudeM: -999,
        horizontalAccuracyM: -1,
        verticalAccuracyM: -1,
        speedMps: -1,
        headingDegrees: 361,
        accepted: false,
        rejectionReason: "invalid_sensor_metadata",
      }),
    ]);
    const fixture = fs.readFileSync(
      path.resolve(__dirname, "../../server/tests/fixtures/point_batch_checksum_v1.canonical.json"),
      "utf8"
    ).trimEnd();

    expect(canonicalPointBatchChecksumString(HIKE_ID, batch)).toBe(fixture);
    expect(batch.checksum).toBe(GOLDEN);
  });

  it("normalizes timestamps and rejects gaps, device changes, and invalid evidence", async () => {
    const normalized = await buildPointBatchRequest(HIKE_ID, BATCH_ID, [
      command(0, { observedAt: "2026-08-17T10:00:00+01:00" }),
    ]);
    expect(normalized.points[0].observed_at).toBe("2026-08-17T09:00:00.000Z");

    await expect(buildPointBatchRequest(HIKE_ID, BATCH_ID, [command(0), command(2)]))
      .rejects.toThrow(/contiguous/);
    await expect(buildPointBatchRequest(HIKE_ID, BATCH_ID, [
      command(0), command(1, { deviceSessionId: "other-device" }),
    ])).rejects.toThrow(/device session/);
    await expect(buildPointBatchRequest(HIKE_ID, BATCH_ID, [
      command(0, { accepted: false, rejectionReason: null }),
    ])).rejects.toThrow(/rejection reason/);
  });

  it("strictly validates acknowledgements, receipt proof, and paginated sync-state cursors", async () => {
    const batch = await buildPointBatchRequest(HIKE_ID, BATCH_ID, [command(0)]);
    const ack = parsePointBatchAck({
      batch_id: BATCH_ID,
      device_session_id: DEVICE_ID,
      first_sequence: 0,
      last_sequence: 0,
      point_count: 1,
      accepted_count: 1,
      rejected_count: 0,
      latest_sequence: 0,
      next_sequence: 1,
      checksum: batch.checksum,
    });
    expect(pointBatchReceiptMatches(batch, ack)).toBe(true);

    const state = parseHikeSyncState({
      client_hike_id: HIKE_ID,
      hike_version: 1,
      lifecycle: "recording",
      latest_sequence: 0,
      next_sequence: 1,
      final_sequence: null,
      batch_count: 1,
      point_count: 1,
      accepted_count: 1,
      rejected_count: 0,
      receipts: [{
        batch_id: BATCH_ID,
        device_session_id: DEVICE_ID,
        first_sequence: 0,
        last_sequence: 0,
        point_count: 1,
        accepted_count: 1,
        rejected_count: 0,
        checksum: batch.checksum,
      }],
      has_more: true,
      continuation_after_sequence: 0,
    });
    expect(state.continuation_after_sequence).toBe(0);

    expect(() => parsePointBatchAck({ ...ack, checksum: "f".repeat(64) }))
      .not.toThrow();
    expect(pointBatchReceiptMatches(batch, { ...ack, checksum: "f".repeat(64) })).toBe(false);
    expect(() => parseHikeSyncState({
      ...state,
      continuation_after_sequence: null,
    })).toThrow(/cursor/);
  });
});
