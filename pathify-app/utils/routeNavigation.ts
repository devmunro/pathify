import AsyncStorage from "@react-native-async-storage/async-storage";

import type { HikeSummary, RoutePoint } from "@/types/domain";
import {
  PRIVATE_CACHE_KEY_PREFIX,
  accountScopedKey,
  assertValidAccountId,
} from "@/utils/accountNamespace";
import { validateRouteGeometry } from "@/utils/routeGeometry";

const ROUTE_NAVIGATION_SCHEMA_VERSION = 1 as const;
const ROUTE_NAVIGATION_KEY_PREFIX = `${PRIVATE_CACHE_KEY_PREFIX}route_navigation:account:`;
const MAX_ROUTE_ID_LENGTH = 512;
const MAX_ROUTE_TITLE_LENGTH = 512;
const MAX_FUTURE_CLOCK_SKEW_MS = 5 * 60 * 1000;

/** Navigation snapshots bridge a route-card press and the map; PATH-050 owns the durable route read model. */
export const ROUTE_NAVIGATION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export type NavigationRoute = Pick<HikeSummary, "id" | "title" | "path">;

type StoredNavigationRoute = {
  schemaVersion: typeof ROUTE_NAVIGATION_SCHEMA_VERSION;
  ownerId: string;
  route: NavigationRoute;
  storedAt: number;
};

export type RouteNavigationLookupResult =
  | {
      status: "found";
      route: NavigationRoute;
      storedAt: number;
    }
  | {
      status: "unavailable";
      reason: "missing" | "stale" | "invalid_record" | "storage_error";
    };

export type RouteIdParamResult =
  | { status: "none" }
  | { status: "invalid" }
  | { status: "valid"; routeId: string };

type ClockOptions = {
  now?: () => number;
};

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const codePoint = value.charCodeAt(index);
    if (codePoint <= 31 || codePoint === 127) return true;
  }
  return false;
}

export function assertNavigationRouteId(value: unknown): string {
  if (
    typeof value !== "string"
    || value.length === 0
    || value.length > MAX_ROUTE_ID_LENGTH
    || value.trim() !== value
    || hasControlCharacter(value)
  ) {
    throw new Error("A stable route ID is required for map navigation.");
  }
  return value;
}

export function parseRouteIdParam(value: unknown): RouteIdParamResult {
  if (value === undefined || value === null) return { status: "none" };
  if (Array.isArray(value)) return { status: "invalid" };

  try {
    return { status: "valid", routeId: assertNavigationRouteId(value) };
  } catch {
    return { status: "invalid" };
  }
}

export function routeMapLocation(routeId: string) {
  return {
    pathname: "/map" as const,
    params: { routeId: assertNavigationRouteId(routeId) },
  };
}

export function routeNavigationStorageKey(ownerId: string, routeId: string): string {
  return accountScopedKey(
    ROUTE_NAVIGATION_KEY_PREFIX,
    assertValidAccountId(ownerId),
    `route:${encodeURIComponent(assertNavigationRouteId(routeId))}`
  );
}

function copyRoutePoint(value: unknown): RoutePoint | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const candidate = value as Partial<RoutePoint>;
  if (
    typeof candidate.lat !== "number"
    || !Number.isFinite(candidate.lat)
    || candidate.lat < -90
    || candidate.lat > 90
    || typeof candidate.lng !== "number"
    || !Number.isFinite(candidate.lng)
    || candidate.lng < -180
    || candidate.lng > 180
  ) {
    return null;
  }
  if (
    candidate.altitude !== undefined
    && candidate.altitude !== null
    && (typeof candidate.altitude !== "number" || !Number.isFinite(candidate.altitude))
  ) {
    return null;
  }

  return {
    lat: candidate.lat,
    lng: candidate.lng,
    ...(candidate.altitude === undefined ? {} : { altitude: candidate.altitude }),
  };
}

function copyNavigationRoute(value: unknown): NavigationRoute | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const candidate = value as Partial<NavigationRoute>;

  let id: string;
  try {
    id = assertNavigationRouteId(candidate.id);
  } catch {
    return null;
  }

  if (
    typeof candidate.title !== "string"
    || candidate.title.length === 0
    || candidate.title.length > MAX_ROUTE_TITLE_LENGTH
    || candidate.title.trim() !== candidate.title
    || hasControlCharacter(candidate.title)
    || !Array.isArray(candidate.path)
  ) {
    return null;
  }

  const path: RoutePoint[] = [];
  for (const point of candidate.path) {
    const copiedPoint = copyRoutePoint(point);
    if (!copiedPoint) return null;
    path.push(copiedPoint);
  }

  const geometry = validateRouteGeometry(
    path.map((point) => (
      point.altitude === undefined || point.altitude === null
        ? [point.lng, point.lat]
        : [point.lng, point.lat, point.altitude]
    )),
    { mode: "stored", source: "local_route_snapshot" }
  );
  if (!geometry.valid) return null;

  return { id, title: candidate.title, path };
}

export async function storeRouteForNavigation(
  ownerId: string,
  route: NavigationRoute,
  options: ClockOptions = {}
): Promise<void> {
  const validOwnerId = assertValidAccountId(ownerId);
  const validRoute = copyNavigationRoute(route);
  if (!validRoute) {
    throw new Error("The selected route cannot be opened because its local geometry is invalid.");
  }

  const storedAt = (options.now ?? Date.now)();
  if (!Number.isFinite(storedAt) || storedAt < 0) {
    throw new Error("A valid route navigation timestamp is required.");
  }

  const record: StoredNavigationRoute = {
    schemaVersion: ROUTE_NAVIGATION_SCHEMA_VERSION,
    ownerId: validOwnerId,
    route: validRoute,
    storedAt,
  };
  await AsyncStorage.setItem(
    routeNavigationStorageKey(validOwnerId, validRoute.id),
    JSON.stringify(record)
  );
}

export async function lookupRouteForNavigation(
  ownerId: string,
  routeId: string,
  options: ClockOptions = {}
): Promise<RouteNavigationLookupResult> {
  const validOwnerId = assertValidAccountId(ownerId);
  const validRouteId = assertNavigationRouteId(routeId);
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(routeNavigationStorageKey(validOwnerId, validRouteId));
  } catch {
    return { status: "unavailable", reason: "storage_error" };
  }
  if (raw === null) return { status: "unavailable", reason: "missing" };

  try {
    const record = JSON.parse(raw) as Partial<StoredNavigationRoute>;
    const route = copyNavigationRoute(record.route);
    const now = (options.now ?? Date.now)();
    if (
      record.schemaVersion !== ROUTE_NAVIGATION_SCHEMA_VERSION
      || record.ownerId !== validOwnerId
      || !route
      || route.id !== validRouteId
      || typeof record.storedAt !== "number"
      || !Number.isFinite(record.storedAt)
      || record.storedAt < 0
      || !Number.isFinite(now)
      || record.storedAt > now + MAX_FUTURE_CLOCK_SKEW_MS
    ) {
      return { status: "unavailable", reason: "invalid_record" };
    }
    if (now - record.storedAt > ROUTE_NAVIGATION_MAX_AGE_MS) {
      return { status: "unavailable", reason: "stale" };
    }
    return { status: "found", route, storedAt: record.storedAt };
  } catch {
    return { status: "unavailable", reason: "invalid_record" };
  }
}

type ApplyLookupResult = (result: RouteNavigationLookupResult) => boolean;

type SelectionSlot = {
  key: string;
  promise: Promise<RouteNavigationLookupResult>;
  applied: boolean;
};

/** Deduplicates one navigation selection across React rerenders and Strict Mode effect replay. */
export class RouteSelectionCoordinator {
  private current: SelectionSlot | null = null;

  constructor(
    private readonly lookup: (
      ownerId: string,
      routeId: string
    ) => Promise<RouteNavigationLookupResult>
  ) {}

  reset(): void {
    this.current = null;
  }

  async consume(ownerId: string, routeId: string, apply: ApplyLookupResult): Promise<boolean> {
    const key = JSON.stringify([ownerId, routeId]);
    let slot = this.current;
    if (!slot || slot.key !== key) {
      slot = {
        key,
        promise: this.lookup(ownerId, routeId),
        applied: false,
      };
      this.current = slot;
    }

    const result = await slot.promise;
    if (this.current !== slot || slot.applied) return false;
    if (!apply(result)) return false;
    slot.applied = true;
    return true;
  }
}
