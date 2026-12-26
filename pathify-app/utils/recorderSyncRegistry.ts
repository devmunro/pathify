import type { JsonObject, RecorderOutboxCommandV1 } from "./database/outboxCodec";
import type { AuthenticatedSyncTransport } from "./authenticatedSyncTransport";
import type { SyncCommandRegistry } from "./syncWorker";
import {
  finalizationV2RequestBody,
  parseCompletedHikeSyncProof,
  parseRecorderFinalizationV2Body,
} from "./completionPublication";

function requireRecorderKind(
  command: RecorderOutboxCommandV1,
  kind: "recorder_hike_create" | "recorder_hike_update"
): void {
  if (command.kind !== kind) {
    throw new Error(`Recorder sync handler expected ${kind}, received ${command.kind}.`);
  }
}

export function createRecorderSyncRegistry(
  transport: AuthenticatedSyncTransport
): SyncCommandRegistry {
  return {
    recorder_hike_create: async (record) => {
      if (record.command.hikeId === null) {
        throw new Error("Recorder create handler cannot dispatch a generic API mutation.");
      }
      requireRecorderKind(record.command, "recorder_hike_create");
      const body: JsonObject = {
        client_hike_id: record.command.body.client_hike_id,
        title: record.command.body.title,
        description: record.command.body.description,
        start_time: record.command.body.start_time,
        route_id: record.command.body.route_id,
        route_version: record.command.body.route_version,
      };
      return transport.send({
        ownerId: record.ownerId,
        method: "POST",
        endpoint: "/hike/hikes",
        body,
      });
    },
    recorder_hike_update: async (record) => {
      if (record.command.hikeId === null) {
        throw new Error("Recorder finalise handler cannot dispatch a generic API mutation.");
      }
      requireRecorderKind(record.command, "recorder_hike_update");
      if (record.command.body.finalization_version === 2) {
        const commandBody = parseRecorderFinalizationV2Body(
          record.command.body,
          record.ownerId,
          record.command.hikeId
        );
        const outcome = await transport.send({
          ownerId: record.ownerId,
          method: "POST",
          endpoint: `/hike/hikes/${record.command.hikeId}/finalise-v2`,
          body: finalizationV2RequestBody(commandBody),
          expectJson: true,
        });
        if (outcome.kind !== "success") return outcome;
        try {
          return {
            ...outcome,
            acknowledgement: {
              kind: "recorder_finalization_v2",
              proof: parseCompletedHikeSyncProof(outcome.data, commandBody),
            },
          };
        } catch {
          return {
            kind: "permanent",
            status: 502,
            error: "completion_response_invalid",
          };
        }
      }
      const body: JsonObject = {
        finalization_id: record.command.body.finalization_id,
        finalization_version: record.command.body.finalization_version,
        expected_hike_version: record.command.body.expected_hike_version,
        end_time: record.command.body.end_time,
        final_sequence: record.command.body.final_sequence,
      };
      for (const metric of ["distance_km", "duration_minutes", "elevation_gain_m"] as const) {
        if (Object.prototype.hasOwnProperty.call(record.command.body, metric)) {
          body[metric] = record.command.body[metric];
        }
      }
      return transport.send({
        ownerId: record.ownerId,
        method: "POST",
        endpoint: `/hike/hikes/${record.command.hikeId}/finalise`,
        body,
      });
    },
  };
}
