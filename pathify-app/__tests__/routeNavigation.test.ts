import AsyncStorage from "@react-native-async-storage/async-storage";

import { PRIVATE_CACHE_KEY_PREFIX } from "@/utils/accountNamespace";
import {
  ROUTE_NAVIGATION_MAX_AGE_MS,
  lookupRouteForNavigation,
  parseRouteIdParam,
  routeMapLocation,
  routeNavigationStorageKey,
  storeRouteForNavigation,
  type NavigationRoute,
} from "@/utils/routeNavigation";

const route: NavigationRoute = {
  id: "route-123",
  title: "Ridge Walk",
  path: [
    { lat: 54.5, lng: -2.1, altitude: 120 },
    { lat: 54.51, lng: -2.09, altitude: 145 },
  ],
};

describe("PATH-047 route navigation snapshots", () => {
  it("persists a route locally and reloads it using only owner and stable route ID", async () => {
    await storeRouteForNavigation("owner-a", route, { now: () => 1_000 });

    await expect(
      lookupRouteForNavigation("owner-a", route.id, { now: () => 2_000 })
    ).resolves.toEqual({ status: "found", route, storedAt: 1_000 });
    expect(routeNavigationStorageKey("owner-a", route.id).startsWith(PRIVATE_CACHE_KEY_PREFIX)).toBe(true);
  });

  it("never searches another account when the current account has no matching route", async () => {
    await storeRouteForNavigation("owner-a", route, { now: () => 1_000 });

    await expect(
      lookupRouteForNavigation("owner-b", route.id, { now: () => 2_000 })
    ).resolves.toEqual({ status: "unavailable", reason: "missing" });
  });

  it("reports a stale persisted handoff instead of rendering old geometry", async () => {
    await storeRouteForNavigation("owner-a", route, { now: () => 1_000 });

    await expect(
      lookupRouteForNavigation("owner-a", route.id, {
        now: () => 1_001 + ROUTE_NAVIGATION_MAX_AGE_MS,
      })
    ).resolves.toEqual({ status: "unavailable", reason: "stale" });
  });

  it("fails closed when stored owner evidence does not match the lookup owner", async () => {
    const key = routeNavigationStorageKey("owner-a", route.id);
    await AsyncStorage.setItem(key, JSON.stringify({
      schemaVersion: 1,
      ownerId: "owner-b",
      route,
      storedAt: 1_000,
    }));

    await expect(
      lookupRouteForNavigation("owner-a", route.id, { now: () => 2_000 })
    ).resolves.toEqual({ status: "unavailable", reason: "invalid_record" });
  });

  it("builds map navigation params without geometry, title, or coordinates", () => {
    const location = routeMapLocation(route.id);

    expect(location).toEqual({ pathname: "/map", params: { routeId: route.id } });
    expect(Object.keys(location.params)).toEqual(["routeId"]);
    expect(JSON.stringify(location)).not.toContain("latitude");
    expect(JSON.stringify(location)).not.toContain("longitude");
    expect(JSON.stringify(location)).not.toContain(route.title);
  });

  it("rejects ambiguous and malformed deep-link route IDs", () => {
    expect(parseRouteIdParam(undefined)).toEqual({ status: "none" });
    expect(parseRouteIdParam([route.id, "other-route"])).toEqual({ status: "invalid" });
    expect(parseRouteIdParam(" route-123")).toEqual({ status: "invalid" });
    expect(parseRouteIdParam("route\n123")).toEqual({ status: "invalid" });
    expect(parseRouteIdParam(route.id)).toEqual({ status: "valid", routeId: route.id });
  });

  it("rejects a navigation snapshot with malformed or non-distinct geometry", async () => {
    await expect(storeRouteForNavigation("owner-a", {
      ...route,
      path: [{ lat: 0, lng: 0 }, { lat: 0, lng: 0 }],
    })).rejects.toThrow("local geometry is invalid");
  });
});
