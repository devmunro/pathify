import {
  handleHeadlessLocationBatch,
  IncompleteLocationBatchPersistenceError,
  type DeliveredLocation,
} from "@/platform/location/headlessLocationTask";
import {
  ActiveLocationBatchPersistenceError,
  MissingActiveRecordingSessionError,
  type PersistedObservedPoint,
} from "@/utils/database/recordingRepository";

const delivered = (timestamp: number, longitude: number): DeliveredLocation => ({
  coords: {
    latitude: 54,
    longitude,
    altitude: null,
    accuracy: 4,
    altitudeAccuracy: null,
    speed: 1.2,
    heading: 90,
  },
  timestamp,
});

describe("headless location task boundary", () => {
  it("forwards the complete callback batch once and emits only accepted observations", async () => {
    const persistedInputs: unknown[][] = [];
    const emitted: unknown[] = [];
    const emitOperational = jest.fn();
    const result = await handleHeadlessLocationBatch(
      [delivered(Date.UTC(2026, 6, 12, 9, 0, 0), -2), delivered(Date.UTC(2026, 6, 12, 9, 0, 5), -1.9999)],
      {
        receivedAt: () => "2026-07-12T09:00:06.000Z",
        persistBatch: async (points) => {
          persistedInputs.push([...points]);
          return points.map((point, index) => ({
            ...point,
            hikeId: "hike-1",
            deviceSessionId: "session-1",
            segmentId: "segment-1",
            sequence: index,
            accepted: index === 0,
            rejectionReason: index === 0 ? null : "speed_spike",
            processingVersion: "gps-filter-v1",
          })) as PersistedObservedPoint[];
        },
        emitAccepted: (coordinate) => emitted.push(coordinate),
        emitOperational,
      }
    );

    expect(persistedInputs).toHaveLength(1);
    expect(persistedInputs[0]).toHaveLength(2);
    expect(persistedInputs[0][0]).toMatchObject({
      altitudeM: null,
      observedAt: "2026-07-12T09:00:00.000Z",
      receivedAt: "2026-07-12T09:00:06.000Z",
      horizontalAccuracyM: 4,
    });
    expect(emitted).toHaveLength(1);
    expect(emitOperational).toHaveBeenCalledWith({
      type: "batch_persisted",
      hikeId: "hike-1",
      deviceSessionId: "session-1",
      acceptedCount: 1,
    });
    expect(result).toEqual({ deliveredCount: 2, persistedCount: 2, emittedCount: 1 });
  });

  it("does no persistence work for an empty callback", async () => {
    const persistBatch = jest.fn();
    await expect(handleHeadlessLocationBatch([], {
      receivedAt: () => "2026-07-12T09:00:00.000Z",
      persistBatch,
      emitAccepted: jest.fn(),
      emitOperational: jest.fn(),
    })).resolves.toEqual({ deliveredCount: 0, persistedCount: 0, emittedCount: 0 });
    expect(persistBatch).not.toHaveBeenCalled();
  });

  it("retains a malformed provider timestamp beside valid siblings without throwing", async () => {
    const inputs: unknown[] = [];
    const emitted: unknown[] = [];
    const result = await handleHeadlessLocationBatch(
      [delivered(Number.NaN, -2), delivered(Date.UTC(2026, 6, 12, 9, 0, 5), -1.9999)],
      {
        receivedAt: () => "2026-07-12T09:00:06.000Z",
        persistBatch: async (points) => {
          inputs.push(...points);
          return points.map((point, index) => ({
            ...point,
            hikeId: "hike-1",
            deviceSessionId: "session-1",
            segmentId: "segment-1",
            sequence: index,
            accepted: point.normalizationError === null,
            rejectionReason: point.normalizationError ?? null,
            processingVersion: "gps-filter-v1",
          })) as PersistedObservedPoint[];
        },
        emitAccepted: (coordinate) => emitted.push(coordinate),
        emitOperational: jest.fn(),
      }
    );

    expect(inputs).toHaveLength(2);
    expect(inputs[0]).toMatchObject({
      observedAt: "2026-07-12T09:00:06.000Z",
      providerTimestampRaw: "NaN",
      normalizationError: "invalid_timestamp",
    });
    expect(inputs[1]).toMatchObject({
      observedAt: "2026-07-12T09:00:05.000Z",
      normalizationError: null,
    });
    expect(emitted).toHaveLength(1);
    expect(result).toEqual({ deliveredCount: 2, persistedCount: 2, emittedCount: 1 });
  });

  it("rejects a partial persistence acknowledgement instead of silently dropping a sample", async () => {
    const emitOperational = jest.fn();
    await expect(handleHeadlessLocationBatch(
      [delivered(Date.UTC(2026, 6, 12, 9, 0, 0), -2), delivered(Date.UTC(2026, 6, 12, 9, 0, 5), -1.9999)],
      {
        receivedAt: () => "2026-07-12T09:00:06.000Z",
        persistBatch: async () => [],
        emitAccepted: jest.fn(),
        emitOperational,
      }
    )).rejects.toBeInstanceOf(IncompleteLocationBatchPersistenceError);
    expect(emitOperational).toHaveBeenCalledWith({
      type: "storage_write_failed",
      hikeId: null,
      deviceSessionId: null,
    });
  });

  it("emits a coordinate-free failure when SQLite rejects a delivered batch", async () => {
    const emitOperational = jest.fn();
    await expect(handleHeadlessLocationBatch(
      [delivered(Date.UTC(2026, 6, 12, 9, 0, 0), -2)],
      {
        receivedAt: () => "2026-07-12T09:00:06.000Z",
        persistBatch: async () => { throw new Error("disk full"); },
        emitAccepted: jest.fn(),
        emitOperational,
      }
    )).rejects.toThrow("disk full");
    expect(emitOperational).toHaveBeenCalledTimes(1);
    expect(emitOperational).toHaveBeenCalledWith({
      type: "storage_write_failed",
      hikeId: null,
      deviceSessionId: null,
    });
  });

  it("correlates an identified SQLite failure without exposing its details", async () => {
    const emitOperational = jest.fn();
    await expect(handleHeadlessLocationBatch(
      [delivered(Date.UTC(2026, 6, 12, 9, 0, 0), -2)],
      {
        receivedAt: () => "2026-07-12T09:00:06.000Z",
        persistBatch: async () => {
          throw new ActiveLocationBatchPersistenceError(
            "hike-1",
            "session-1",
            new Error("disk full")
          );
        },
        emitAccepted: jest.fn(),
        emitOperational,
      }
    )).rejects.toThrow("disk full");
    expect(emitOperational).toHaveBeenCalledWith({
      type: "storage_write_failed",
      hikeId: "hike-1",
      deviceSessionId: "session-1",
    });
    expect(JSON.stringify(emitOperational.mock.calls)).not.toContain("disk full");
  });

  it("does not report a late callback with no active session as storage failure", async () => {
    const emitOperational = jest.fn();
    await expect(handleHeadlessLocationBatch(
      [delivered(Date.UTC(2026, 6, 12, 9, 0, 0), -2)],
      {
        receivedAt: () => "2026-07-12T09:00:06.000Z",
        persistBatch: async () => { throw new MissingActiveRecordingSessionError(); },
        emitAccepted: jest.fn(),
        emitOperational,
      }
    )).rejects.toBeInstanceOf(MissingActiveRecordingSessionError);
    expect(emitOperational).not.toHaveBeenCalled();
  });
});
