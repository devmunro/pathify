import type { AuthenticatedSyncTransport } from "./authenticatedSyncTransport";
import type { SyncCommandRegistry } from "./syncWorker";
import {
  assertPlannedRouteUuid, canonicalPlannedRouteCreateJson, parseRemotePlannedRoute,
  parsePlannedRouteCreateBody, remoteDurableCreateBody,
} from "./plannedRouteProtocol";

export function plannedRouteRegistry(transport: AuthenticatedSyncTransport): SyncCommandRegistry {
  return {
    planned_route_create: async ({command}) => {
      if (command.kind !== "planned_route_create") throw new Error("Unexpected route command");
      const body = parsePlannedRouteCreateBody(command.body);
      const result = await transport.send({
        ownerId: command.ownerId, method: "POST", endpoint: "/hike/user-planned", body, expectJson: true,
      });
      if (result.kind !== "success") return result;
      try {
        const remote = remoteDurableCreateBody(parseRemotePlannedRoute(result.data));
        if (remote && canonicalPlannedRouteCreateJson(remote) === canonicalPlannedRouteCreateJson(body)) {
          return result;
        }
      } catch {
        return { kind: "retryable", error: "invalid_route_response" };
      }
      return { kind: "permanent", status: 409, error: "route_response_mismatch" };
    },
    planned_route_delete: async ({command}) => {
      if (command.kind !== "planned_route_delete") throw new Error("Unexpected route command");
      const clientId = assertPlannedRouteUuid(command.body.client_route_id);
      const result = await transport.send({
        ownerId: command.ownerId, method: "DELETE", endpoint: "/hike/user-planned/" + clientId,
      });
      return result.kind === "permanent" && result.status === 404
        ? { kind: "success", status: 404 } : result;
    },
  };
}
