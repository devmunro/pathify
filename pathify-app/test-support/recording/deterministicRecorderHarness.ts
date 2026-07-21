import type { BackgroundLocationOperationalEvent, TrackingCoordinate } from "@/platform/location/backgroundLocation";
import {
  handleHeadlessLocationBatch,
  type DeliveredLocation,
  type HeadlessLocationTaskResult,
} from "@/platform/location/headlessLocationTask";
import {
  RecordingRepository,
  type ActiveRecordingSession,
  type LocalHikeSnapshot,
  type ObservedPointInput,
  type RecordingDatabase,
  type RecordingTransaction,
  type SqlResult,
} from "@/utils/database/recordingRepository";
import {
  finishDurableRecording,
  startDurableRecording,
  type StartRecordingRequest,
} from "@/utils/recording/recordingLifecycleCoordinator";
import {
  pauseDurableRecording,
  resumeDurableRecording,
} from "@/utils/recording/pauseResumeCoordinator";
import {
  recoverDurableRecording,
  type RecordingRecoveryResult,
} from "@/utils/recording/recordingRecoveryCoordinator";

type HikeRow = {
  client_hike_id: string;
  server_hike_id: string | null;
  owner_id: string | null;
  route_id: string | null;
  lifecycle: string;
  title: string;
  notes: string | null;
  started_at: string;
  finished_at: string | null;
  latest_sequence: number;
  created_at: string;
  updated_at: string;
};

type PointRow = {
  id: number;
  hike_id: string;
  device_session_id: string;
  sequence: number;
  segment_id: string;
  latitude: number;
  longitude: number;
  altitude_m: number | null;
  observed_at: string;
  received_at: string;
  horizontal_accuracy_m: number | null;
  vertical_accuracy_m: number | null;
  speed_m_s: number | null;
  heading_degrees: number | null;
  accepted: number;
  rejection_reason: string | null;
  processing_version: string;
  metadata_json: string;
};

type EventRow = {
  event_order: number;
  id: string;
  hike_id: string;
  segment_id: string;
  event_type: string;
  lifecycle_from: string | null;
  lifecycle_to: string;
  occurred_at: string;
  recorded_at: string;
  metadata_json: string;
};

type SummaryRow = {
  hike_id: string;
  distance_m: number;
  elapsed_time_s: number;
  moving_time_s: number;
  paused_time_s: number;
  elevation_gain_m: number;
  elevation_loss_m: number;
  highest_altitude_m: number | null;
  lowest_altitude_m: number | null;
  point_count: number;
  metric_state: "provisional" | "canonical";
  metric_version_json: string | null;
  updated_at: string;
};

type OutboxRow = {
  id: string;
  hike_id: string;
  status: "pending";
};

type MetadataRow = { value: string; updated_at: string };

type RecorderDiskState = {
  hikes: HikeRow[];
  points: PointRow[];
  events: EventRow[];
  summaries: SummaryRow[];
  outbox: OutboxRow[];
  metadata: Record<string, MetadataRow>;
  nextPointId: number;
  nextEventOrder: number;
};

type RecorderFaultPlan = {
  pointWriteAttempts: number;
  failPointWriteAt: number | null;
};

const ACTIVE_SESSION_KEY = "active_recording_session";
const ACTIVE_LIFECYCLES = new Set(["preparing", "recording", "paused", "interrupted"]);
const success = (changes = 1, lastInsertRowId = 0): SqlResult => ({ changes, lastInsertRowId });

function emptyDiskState(): RecorderDiskState {
  return {
    hikes: [],
    points: [],
    events: [],
    summaries: [],
    outbox: [],
    metadata: {},
    nextPointId: 1,
    nextEventOrder: 1,
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function normalizedSql(sql: string): string {
  return sql.replace(/\s+/g, " ").trim();
}

/**
 * Minimal transactional SQLite contract used only by the recorder integration
 * harness. It deliberately persists rows, constraints, metadata, and rollback
 * state across fresh repository instances instead of mocking repository calls.
 */
class DeterministicRecordingDatabase implements RecordingDatabase {
  constructor(
    private readonly stateRef: { current: RecorderDiskState },
    private readonly faultPlan: RecorderFaultPlan
  ) {}

  async runAsync(sql: string, ...params: unknown[]): Promise<SqlResult> {
    const statement = normalizedSql(sql);
    const state = this.stateRef.current;

    if (statement.startsWith("INSERT INTO hikes")) {
      const preparing = statement.includes("VALUES (?, ?, ?, 'preparing'");
      const [id, ownerId, routeId] = params;
      if (state.hikes.some((row) => row.client_hike_id === String(id))) {
        throw new Error(`Duplicate hike ${String(id)}.`);
      }
      const offset = preparing ? 0 : 1;
      state.hikes.push({
        client_hike_id: String(id),
        server_hike_id: null,
        owner_id: ownerId === null ? null : String(ownerId),
        route_id: routeId === null ? null : String(routeId),
        lifecycle: preparing ? "preparing" : String(params[3]),
        title: String(params[3 + offset] ?? ""),
        notes: params[4 + offset] === null ? null : String(params[4 + offset]),
        started_at: String(params[5 + offset]),
        finished_at: null,
        latest_sequence: -1,
        created_at: String(params[7 + offset]),
        updated_at: String(params[8 + offset]),
      });
      return success();
    }

    if (statement.startsWith("INSERT INTO hike_summaries")) {
      const hikeId = String(params[0]);
      if (state.summaries.some((row) => row.hike_id === hikeId)) {
        throw new Error(`Duplicate summary ${hikeId}.`);
      }
      state.summaries.push({
        hike_id: hikeId,
        distance_m: 0,
        elapsed_time_s: 0,
        moving_time_s: 0,
        paused_time_s: 0,
        elevation_gain_m: 0,
        elevation_loss_m: 0,
        highest_altitude_m: null,
        lowest_altitude_m: null,
        point_count: 0,
        metric_state: "provisional",
        metric_version_json: null,
        updated_at: String(params[1]),
      });
      return success();
    }

    if (statement.startsWith("INSERT INTO observed_points")) {
      this.faultPlan.pointWriteAttempts += 1;
      if (this.faultPlan.pointWriteAttempts === this.faultPlan.failPointWriteAt) {
        this.faultPlan.failPointWriteAt = null;
        throw new Error("Injected deterministic point-write failure.");
      }
      const [
        hikeId, deviceSessionId, sequence, segmentId, latitude, longitude, altitudeM,
        observedAt, receivedAt, horizontalAccuracyM, verticalAccuracyM, speedMps,
        headingDegrees, accepted, rejectionReason, processingVersion, metadataJson,
      ] = params;
      const duplicate = state.points.some((row) => (
        row.hike_id === String(hikeId)
        && row.device_session_id === String(deviceSessionId)
        && row.sequence === Number(sequence)
      ));
      if (duplicate) throw new Error("Duplicate durable point sequence.");
      const id = state.nextPointId++;
      state.points.push({
        id,
        hike_id: String(hikeId),
        device_session_id: String(deviceSessionId),
        sequence: Number(sequence),
        segment_id: String(segmentId),
        latitude: Number(latitude),
        longitude: Number(longitude),
        altitude_m: altitudeM === null ? null : Number(altitudeM),
        observed_at: String(observedAt),
        received_at: String(receivedAt),
        horizontal_accuracy_m: horizontalAccuracyM === null ? null : Number(horizontalAccuracyM),
        vertical_accuracy_m: verticalAccuracyM === null ? null : Number(verticalAccuracyM),
        speed_m_s: speedMps === null ? null : Number(speedMps),
        heading_degrees: headingDegrees === null ? null : Number(headingDegrees),
        accepted: Number(accepted),
        rejection_reason: rejectionReason === null ? null : String(rejectionReason),
        processing_version: String(processingVersion),
        metadata_json: String(metadataJson),
      });
      return success(1, id);
    }

    if (statement.startsWith("INSERT INTO segment_events")) {
      const [
        id, hikeId, segmentId, eventType, lifecycleFrom, lifecycleTo,
        occurredAt, recordedAt, metadataJson,
      ] = params;
      if (state.events.some((row) => row.id === String(id))) {
        throw new Error(`Duplicate segment event ${String(id)}.`);
      }
      state.events.push({
        event_order: state.nextEventOrder++,
        id: String(id),
        hike_id: String(hikeId),
        segment_id: String(segmentId),
        event_type: String(eventType),
        lifecycle_from: lifecycleFrom === null ? null : String(lifecycleFrom),
        lifecycle_to: String(lifecycleTo),
        occurred_at: String(occurredAt),
        recorded_at: String(recordedAt),
        metadata_json: String(metadataJson),
      });
      return success();
    }

    if (statement.startsWith("INSERT INTO sync_outbox")) {
      const id = String(params[0]);
      if (state.outbox.some((row) => row.id === id)) throw new Error(`Duplicate outbox fact ${id}.`);
      state.outbox.push({ id, hike_id: String(params[1]), status: "pending" });
      return success();
    }

    if (statement.startsWith("INSERT INTO local_database_metadata")) {
      const [key, value, updatedAt] = params.map(String);
      state.metadata[key] = { value, updated_at: updatedAt };
      return success();
    }

    if (statement.startsWith("UPDATE local_database_metadata")) {
      const [value, updatedAt, key] = params.map(String);
      if (!state.metadata[key]) return success(0);
      state.metadata[key] = { value, updated_at: updatedAt };
      return success();
    }

    if (statement.startsWith("DELETE FROM local_database_metadata")) {
      const key = String(params[0]);
      const existing = state.metadata[key];
      if (!existing || (statement.includes("AND value = ?") && existing.value !== String(params[1]))) {
        return success(0);
      }
      delete state.metadata[key];
      return success();
    }

    if (statement.startsWith("DELETE FROM sync_outbox")) {
      const hikeId = String(params[0]);
      const before = state.outbox.length;
      state.outbox = state.outbox.filter((row) => row.hike_id !== hikeId);
      return success(before - state.outbox.length);
    }

    if (statement.startsWith("UPDATE hikes SET latest_sequence")) {
      const [latestSequence, updatedAt, hikeId] = params;
      const hike = state.hikes.find((row) => row.client_hike_id === String(hikeId));
      if (!hike) return success(0);
      hike.latest_sequence = Number(latestSequence);
      hike.updated_at = String(updatedAt);
      return success();
    }

    if (statement.startsWith("UPDATE hikes SET lifecycle = 'start_failed'")) {
      const [updatedAt, hikeId] = params;
      const hike = state.hikes.find((row) => row.client_hike_id === String(hikeId));
      if (!hike || hike.lifecycle !== "preparing") return success(0);
      hike.lifecycle = "start_failed";
      hike.updated_at = String(updatedAt);
      return success();
    }

    if (statement.startsWith("UPDATE hikes SET lifecycle = ?") || statement.startsWith("UPDATE hikes SET lifecycle")) {
      const [lifecycle, completedLifecycle, occurredAt, updatedAt, hikeId, expectedLifecycle] = params;
      const hike = state.hikes.find((row) => row.client_hike_id === String(hikeId));
      if (!hike || (statement.includes("AND lifecycle = ?") && hike.lifecycle !== String(expectedLifecycle))) {
        return success(0);
      }
      hike.lifecycle = String(lifecycle);
      if (String(completedLifecycle) === "completed_local") hike.finished_at = String(occurredAt);
      hike.updated_at = String(updatedAt);
      return success();
    }

    if (statement.startsWith("UPDATE hike_summaries")) {
      const hikeId = String(params.at(-1));
      const summary = state.summaries.find((row) => row.hike_id === hikeId);
      if (!summary) return success(0);

      if (statement.includes("distance_m = ?") && statement.includes("elapsed_time_s = ?")) {
        [
          summary.distance_m,
          summary.elapsed_time_s,
          summary.moving_time_s,
          summary.paused_time_s,
          summary.elevation_gain_m,
          summary.elevation_loss_m,
          summary.highest_altitude_m,
          summary.lowest_altitude_m,
          summary.point_count,
        ] = params.slice(0, 9) as [number, number, number, number, number, number, number | null, number | null, number];
        summary.metric_state = "provisional";
        summary.metric_version_json = String(params[9]);
        summary.updated_at = String(params[10]);
        return success();
      }

      if (statement.includes("SET elapsed_time_s = ?")) {
        summary.elapsed_time_s = Number(params[0]);
        summary.moving_time_s = Number(params[1]);
        summary.paused_time_s = Number(params[2]);
        summary.updated_at = String(params[3]);
        return success();
      }

      if (statement.includes("distance_m = ?")) {
        summary.distance_m = Number(params[0]);
        summary.elevation_gain_m = Number(params[1]);
        summary.elevation_loss_m = Number(params[2]);
        summary.highest_altitude_m = params[3] === null ? null : Number(params[3]);
        summary.lowest_altitude_m = params[4] === null ? null : Number(params[4]);
        summary.point_count = Number(params[5]);
        summary.metric_state = "provisional";
        summary.metric_version_json = String(params[6]);
        summary.updated_at = String(params[7]);
        return success();
      }
    }

    throw new Error(`Deterministic recorder database does not implement SQL: ${statement}`);
  }

  async getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null> {
    const statement = normalizedSql(sql);
    const state = this.stateRef.current;

    if (statement.includes("FROM local_database_metadata")) {
      const row = state.metadata[String(params[0])];
      return (row ? { value: row.value } : null) as T | null;
    }
    if (statement.includes("COUNT(*) AS count") && statement.includes("FROM sync_outbox")) {
      return { count: state.outbox.filter((row) => row.status === "pending").length } as T;
    }
    if (statement.includes("FROM hike_summaries")) {
      return (state.summaries.find((row) => row.hike_id === String(params[0])) ?? null) as T | null;
    }
    if (statement.includes("FROM hikes") && statement.includes("WHERE lifecycle IN")) {
      const hike = state.hikes
        .filter((row) => ACTIVE_LIFECYCLES.has(row.lifecycle))
        .sort((left, right) => right.started_at.localeCompare(left.started_at))[0];
      return (hike ? { client_hike_id: hike.client_hike_id } : null) as T | null;
    }
    if (statement.includes("FROM hikes") && statement.includes("client_hike_id = ?")) {
      const hike = state.hikes.find((row) => row.client_hike_id === String(params[0]));
      if (!hike) return null;
      if (statement.includes("AND owner_id = ?") && hike.owner_id !== String(params[1])) return null;
      return hike as T;
    }

    throw new Error(`Deterministic recorder database does not implement read: ${statement}`);
  }

  async getAllAsync<T>(sql: string, ...params: unknown[]): Promise<T[]> {
    const statement = normalizedSql(sql);
    const state = this.stateRef.current;

    if (statement.includes("FROM observed_points")) {
      return state.points
        .filter((row) => row.hike_id === String(params[0]))
        .sort((left, right) => left.sequence - right.sequence) as T[];
    }
    if (statement.includes("FROM segment_events")) {
      const rows = state.events.filter((row) => row.hike_id === String(params[0]));
      return (statement.includes("event_order")
        ? rows.sort((left, right) => left.event_order - right.event_order)
        : rows.sort((left, right) => left.occurred_at.localeCompare(right.occurred_at))) as T[];
    }
    if (statement.includes("FROM hikes") && statement.includes("WHERE lifecycle IN")) {
      const ownerScoped = statement.includes("AND owner_id = ?");
      return state.hikes
        .filter((row) => ACTIVE_LIFECYCLES.has(row.lifecycle))
        .filter((row) => !ownerScoped || row.owner_id === String(params[0]))
        .sort((left, right) => right.started_at.localeCompare(left.started_at))
        .slice(0, 2) as T[];
    }

    throw new Error(`Deterministic recorder database does not implement list read: ${statement}`);
  }

  async withExclusiveTransactionAsync(
    task: (transaction: RecordingTransaction) => Promise<void>
  ): Promise<void> {
    const before = clone(this.stateRef.current);
    try {
      await task(this);
    } catch (error) {
      this.stateRef.current = before;
      throw error;
    }
  }
}

export class DeterministicClock {
  private currentMs: number;

  constructor(initialTime: string) {
    const parsed = Date.parse(initialTime);
    if (!Number.isFinite(parsed)) throw new Error("Deterministic clock requires a valid ISO timestamp.");
    this.currentMs = parsed;
  }

  now = (): string => new Date(this.currentMs).toISOString();

  set(time: string): void {
    const parsed = Date.parse(time);
    if (!Number.isFinite(parsed)) throw new Error("Deterministic clock requires a valid ISO timestamp.");
    this.currentMs = parsed;
  }

  advance(milliseconds: number): void {
    if (!Number.isFinite(milliseconds)) throw new Error("Clock advance must be finite.");
    this.currentMs += milliseconds;
  }
}

class DeterministicNativeTask {
  running = false;

  async isBackgroundUpdatesRunning(): Promise<boolean> {
    return this.running;
  }

  async startBackgroundUpdates(): Promise<void> {
    this.running = true;
  }

  async stopBackgroundUpdates(): Promise<void> {
    this.running = false;
  }
}

export type SyntheticTrailOptions = {
  startAt: string;
  count: number;
  intervalMs: number;
  latitude?: number;
  longitude?: number;
  longitudeStep?: number;
  altitudeStartM?: number;
  altitudeStepM?: number;
  horizontalAccuracyM?: number;
  verticalAccuracyM?: number;
  speedMps?: number;
  headingDegrees?: number;
};

/** Creates repeatable Expo-shaped samples; no wall clock or randomness is read. */
export function createSyntheticTrail(options: SyntheticTrailOptions): DeliveredLocation[] {
  if (!Number.isInteger(options.count) || options.count < 1) {
    throw new Error("Synthetic trail count must be a positive integer.");
  }
  if (!Number.isFinite(options.intervalMs) || options.intervalMs <= 0) {
    throw new Error("Synthetic trail interval must be positive.");
  }
  const startMs = Date.parse(options.startAt);
  if (!Number.isFinite(startMs)) throw new Error("Synthetic trail requires a valid start time.");

  const latitude = options.latitude ?? 0;
  const longitude = options.longitude ?? 0;
  const longitudeStep = options.longitudeStep ?? 0.0001;
  const altitudeStartM = options.altitudeStartM ?? 100;
  const altitudeStepM = options.altitudeStepM ?? 1;
  return Array.from({ length: options.count }, (_, index) => ({
    coords: {
      latitude,
      longitude: longitude + (longitudeStep * index),
      altitude: altitudeStartM + (altitudeStepM * index),
      accuracy: options.horizontalAccuracyM ?? 4,
      altitudeAccuracy: options.verticalAccuracyM ?? 5,
      speed: options.speedMps ?? 0.4,
      heading: options.headingDegrees ?? 90,
    },
    timestamp: startMs + (options.intervalMs * index),
  }));
}

export function deliveredLocationToSeed(
  location: DeliveredLocation,
  receivedAt: string
): ObservedPointInput {
  return {
    latitude: location.coords.latitude,
    longitude: location.coords.longitude,
    altitudeM: location.coords.altitude,
    observedAt: new Date(location.timestamp).toISOString(),
    receivedAt,
    horizontalAccuracyM: location.coords.accuracy,
    verticalAccuracyM: location.coords.altitudeAccuracy,
    speedMps: location.coords.speed,
    headingDegrees: location.coords.heading,
    providerTimestampRaw: String(location.timestamp),
    normalizationError: null,
  };
}

export function chunkLocations(
  locations: readonly DeliveredLocation[],
  batchSize: number
): DeliveredLocation[][] {
  if (!Number.isInteger(batchSize) || batchSize < 1) {
    throw new Error("Location batch size must be a positive integer.");
  }
  const batches: DeliveredLocation[][] = [];
  for (let index = 0; index < locations.length; index += batchSize) {
    batches.push(locations.slice(index, index + batchSize));
  }
  return batches;
}

export type DurableRecorderFacts = {
  hikes: ReadonlyArray<{
    hikeId: string;
    ownerId: string | null;
    routeId: string | null;
    lifecycle: string;
    latestSequence: number;
  }>;
  points: ReadonlyArray<{
    hikeId: string;
    deviceSessionId: string;
    sequence: number;
    segmentId: string;
    accepted: boolean;
    rejectionReason: string | null;
  }>;
  events: ReadonlyArray<{
    id: string;
    hikeId: string;
    segmentId: string;
    eventType: string;
    occurredAt: string;
  }>;
  activeSession: ActiveRecordingSession | null;
  pendingOutboxCount: number;
};

type Runtime = {
  repository: RecordingRepository;
  accepted: TrackingCoordinate[];
  operational: BackgroundLocationOperationalEvent[];
};

/**
 * Deterministic ordinary-process-recreation harness. `killProcess` serializes
 * only SQLite-modeled state, drops every runtime listener/reference, and then
 * reopens fresh production repository/coordinator objects. Native task state is
 * modeled independently because it may survive a JS/React process death.
 * This does not model Android force-stop or iOS force-quit delivery guarantees.
 */
export class DeterministicRecorderHarness {
  readonly clock: DeterministicClock;
  private readonly nativeTask = new DeterministicNativeTask();
  private stateRef = { current: emptyDiskState() };
  private runtime: Runtime | null = null;
  private processGeneration = 0;
  private idCounters = new Map<string, number>();
  private readonly faultPlan: RecorderFaultPlan = {
    pointWriteAttempts: 0,
    failPointWriteAt: null,
  };

  constructor(
    initialTime: string,
    readonly ownerId = "owner-simulation"
  ) {
    this.clock = new DeterministicClock(initialTime);
    this.openRuntime();
  }

  private createId = (prefix: string): string => {
    const key = `${this.processGeneration}:${prefix}`;
    const next = (this.idCounters.get(key) ?? 0) + 1;
    this.idCounters.set(key, next);
    return `${prefix}-p${this.processGeneration}-${next}`;
  };

  private createRepository(): RecordingRepository {
    return new RecordingRepository(new DeterministicRecordingDatabase(this.stateRef, this.faultPlan));
  }

  private openRuntime(): Runtime {
    const runtime: Runtime = { repository: this.createRepository(), accepted: [], operational: [] };
    this.runtime = runtime;
    return runtime;
  }

  private requireRuntime(): Runtime {
    if (!this.runtime) throw new Error("Recorder process is not running.");
    return this.runtime;
  }

  async start(request: Omit<StartRecordingRequest, "ownerId">): Promise<string> {
    const result = await startDurableRecording({
      repository: this.requireRuntime().repository,
      location: this.nativeTask,
      createId: this.createId,
      now: this.clock.now,
    }, { ...request, ownerId: this.ownerId });
    return result.hikeId;
  }

  async prepareStart(seed: ObservedPointInput, routeId: string | null = null): Promise<string> {
    const hikeId = this.createId("hike");
    const at = this.clock.now();
    await this.requireRuntime().repository.prepareRecordingStart({
      operationId: this.createId("operation"),
      startEventId: this.createId("event"),
      hike: {
        clientHikeId: hikeId,
        ownerId: this.ownerId,
        routeId,
        startedAt: at,
        createdAt: at,
      },
      deviceSessionId: this.createId("session"),
      segmentId: this.createId("segment"),
      seed,
    });
    return hikeId;
  }

  async beginFinish(): Promise<void> {
    await this.requireRuntime().repository.beginRecordingFinish({
      operationId: this.createId("operation"),
      finishEventId: this.createId("event"),
      requestedAt: this.clock.now(),
    });
  }

  async finish(): Promise<string> {
    const result = await finishDurableRecording({
      repository: this.requireRuntime().repository,
      location: this.nativeTask,
      createId: this.createId,
      now: this.clock.now,
    });
    return result.hikeId;
  }

  async pause(): Promise<void> {
    await pauseDurableRecording({
      repository: this.requireRuntime().repository,
      location: this.nativeTask,
      createId: this.createId,
      now: this.clock.now,
    });
  }

  async resume(lifecycleFrom: "paused" | "interrupted" = "paused"): Promise<void> {
    await resumeDurableRecording({
      repository: this.requireRuntime().repository,
      location: this.nativeTask,
      createId: this.createId,
      now: this.clock.now,
    }, lifecycleFrom);
  }

  async deliver(
    locations: readonly DeliveredLocation[],
    options: { headless?: boolean } = {}
  ): Promise<HeadlessLocationTaskResult> {
    const runtime = options.headless ? null : this.requireRuntime();
    const repository = runtime?.repository ?? this.createRepository();
    return handleHeadlessLocationBatch(locations, {
      persistBatch: (points) => repository.persistActiveLocationBatch(points),
      receivedAt: this.clock.now,
      emitAccepted: (coordinate) => runtime?.accepted.push(coordinate),
      emitOperational: (event) => runtime?.operational.push(event),
    });
  }

  async deliverBatches(
    locations: readonly DeliveredLocation[],
    batchSize: number,
    options: { headless?: boolean; receiptDelayMs?: number } = {}
  ): Promise<HeadlessLocationTaskResult[]> {
    const results: HeadlessLocationTaskResult[] = [];
    for (const batch of chunkLocations(locations, batchSize)) {
      const latestTimestamp = Math.max(...batch.map((point) => point.timestamp));
      this.clock.set(new Date(latestTimestamp + (options.receiptDelayMs ?? 100)).toISOString());
      results.push(await this.deliver(batch, options));
    }
    return results;
  }

  failPointWriteWithinNextBatch(pointNumber: number): void {
    if (!Number.isInteger(pointNumber) || pointNumber < 1) {
      throw new Error("Injected point-write position must be a positive integer.");
    }
    this.faultPlan.failPointWriteAt = this.faultPlan.pointWriteAttempts + pointNumber;
  }

  setNativeTaskRunning(running: boolean): void {
    this.nativeTask.running = running;
  }

  isNativeTaskRunning(): boolean {
    return this.nativeTask.running;
  }

  /** Drops volatile runtime objects and reopens the durable state by value. */
  killProcess(): void {
    this.stateRef = { current: clone(this.stateRef.current) };
    this.runtime = null;
    this.processGeneration += 1;
  }

  async relaunch(ownerId = this.ownerId): Promise<RecordingRecoveryResult> {
    if (this.runtime) throw new Error("Recorder process is already running.");
    const runtime = this.openRuntime();
    return recoverDurableRecording({
      repository: runtime.repository,
      location: this.nativeTask,
      ownerId,
      createId: this.createId,
      now: this.clock.now,
    });
  }

  async snapshot(hikeId: string, ownerId = this.ownerId): Promise<LocalHikeSnapshot | null> {
    return this.createRepository().getOwnedHikeSnapshot(hikeId, ownerId, this.clock.now());
  }

  async pendingCompletionReview(): Promise<string | null> {
    return this.createRepository().getPendingCompletionReview(this.ownerId);
  }

  facts(): DurableRecorderFacts {
    const state = clone(this.stateRef.current);
    const serializedSession = state.metadata[ACTIVE_SESSION_KEY]?.value;
    return {
      hikes: state.hikes.map((row) => ({
        hikeId: row.client_hike_id,
        ownerId: row.owner_id,
        routeId: row.route_id,
        lifecycle: row.lifecycle,
        latestSequence: row.latest_sequence,
      })),
      points: state.points.map((row) => ({
        hikeId: row.hike_id,
        deviceSessionId: row.device_session_id,
        sequence: row.sequence,
        segmentId: row.segment_id,
        accepted: row.accepted === 1,
        rejectionReason: row.rejection_reason,
      })),
      events: state.events.map((row) => ({
        id: row.id,
        hikeId: row.hike_id,
        segmentId: row.segment_id,
        eventType: row.event_type,
        occurredAt: row.occurred_at,
      })),
      activeSession: serializedSession
        ? JSON.parse(serializedSession) as ActiveRecordingSession
        : null,
      pendingOutboxCount: state.outbox.length,
    };
  }
}
