import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as Haptics from "expo-haptics";
import Mapbox from "@rnmapbox/maps";

import { useToast } from "@/components/ToastProvider";
import { APP_LIMITS } from "@/constants/appLimits";
import { getEstimatedTime, smoothElevation } from "@/utils/geo";
import { logger } from "@/utils/logger";
import {
  normalizeRouteCoordinate,
  validateRouteGeometry,
  type RouteGeometryMode,
  type RouteGeometrySource,
  type RouteGeometryValidation,
} from "@/utils/routeGeometry";
import {
  LatestRoutingRequestController,
  RoutingClientError,
  createWalkingRoutingClient,
  type WalkingRoutingClient,
} from "@/utils/routingClient";

const MAPBOX_TOKEN = process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN || "";

export type RoutePlanningState =
  | "idle"
  | "routing"
  | "walking_route"
  | "direct_unrouted"
  | "unavailable";

type SegmentMode = "anchor" | "walking" | "direct";

type PlanningSegment = {
  id: number;
  coordinates: number[][];
  waypoint: number[];
  mode: SegmentMode;
  elevations: number[];
};

type UseRoutePlanningDependencies = {
  requestWalkingRoute?: WalkingRoutingClient;
};

function sameLngLat(first: number[], second: number[]): boolean {
  return first[0] === second[0] && first[1] === second[1];
}

function flattenSegments(segments: readonly PlanningSegment[]): number[][] {
  const route: number[][] = [];
  for (const segment of segments) {
    if (segment.coordinates.length === 0) continue;
    if (route.length > 0 && sameLngLat(route[route.length - 1], segment.coordinates[0])) {
      route.push(...segment.coordinates.slice(1));
    } else {
      route.push(...segment.coordinates);
    }
  }
  return route;
}

function geometryMetadata(segments: readonly PlanningSegment[]): {
  mode: RouteGeometryMode;
  source: RouteGeometrySource;
} {
  if (segments.some((segment) => segment.mode === "direct")) {
    return { mode: "direct", source: "user_selected_direct" };
  }
  return { mode: "walking", source: "mapbox_directions" };
}

function settledStateForSegments(segments: readonly PlanningSegment[]): RoutePlanningState {
  if (flattenSegments(segments).length < 2) return "idle";
  return segments.some((segment) => segment.mode === "direct")
    ? "direct_unrouted"
    : "walking_route";
}

function unavailableClient(error: unknown): WalkingRoutingClient {
  return async () => {
    throw error;
  };
}

/**
 * Owns bounded route planning state. Provider failures never synthesize geometry;
 * direct lines are only created after the user explicitly selects Direct mode.
 */
export function useRoutePlanning(
  mapRef: React.RefObject<Mapbox.MapView | null>,
  dependencies: UseRoutePlanningDependencies = {}
) {
  const { showToast } = useToast();
  const [isPlanning, setIsPlanning] = useState(false);
  const [isSnapToPath, setSnapToPathState] = useState(true);
  const [isRouting, setIsRouting] = useState(false);
  const [segments, setSegments] = useState<PlanningSegment[]>([]);
  const [routePlanningState, setRoutePlanningState] = useState<RoutePlanningState>("idle");
  const [routingFailureMessage, setRoutingFailureMessage] = useState<string | null>(null);
  const segmentsRef = useRef<PlanningSegment[]>([]);
  const nextSegmentIdRef = useRef(1);
  const routingUiGenerationRef = useRef(0);

  const routingClientRef = useRef<WalkingRoutingClient | null>(null);
  if (!routingClientRef.current) {
    if (dependencies.requestWalkingRoute) {
      routingClientRef.current = dependencies.requestWalkingRoute;
    } else {
      try {
        routingClientRef.current = createWalkingRoutingClient(MAPBOX_TOKEN);
      } catch (error) {
        routingClientRef.current = unavailableClient(error);
      }
    }
  }
  const routingControllerRef = useRef<LatestRoutingRequestController | null>(null);
  if (!routingControllerRef.current) {
    routingControllerRef.current = new LatestRoutingRequestController(routingClientRef.current);
  }

  const commitSegments = useCallback((next: PlanningSegment[]) => {
    segmentsRef.current = next;
    setSegments(next);
  }, []);

  useEffect(() => () => {
    routingUiGenerationRef.current += 1;
    routingControllerRef.current?.cancel();
  }, []);

  const plannedRoute = useMemo(() => flattenSegments(segments), [segments]);
  const planningSegments = useMemo(
    () => segments.map((segment) => segment.coordinates),
    [segments]
  );
  const planningWaypoints = useMemo(
    () => segments.map((segment) => segment.waypoint),
    [segments]
  );
  const elevationData = useMemo(
    () => segments.flatMap((segment) => segment.elevations),
    [segments]
  );
  const totalElevationGain = useMemo(() => {
    let gain = 0;
    for (let index = 1; index < elevationData.length; index += 1) {
      const difference = elevationData[index] - elevationData[index - 1];
      if (difference > 0.5) gain += difference;
    }
    return gain;
  }, [elevationData]);
  const metadata = useMemo(() => geometryMetadata(segments), [segments]);
  const routeValidation = useMemo<RouteGeometryValidation>(() => validateRouteGeometry(plannedRoute, {
    ...metadata,
    expectedStart: planningWaypoints[0],
    expectedEnd: planningWaypoints[planningWaypoints.length - 1],
  }), [metadata, plannedRoute, planningWaypoints]);

  const planningStats = useMemo(() => {
    if (!isPlanning || !routeValidation.valid) {
      return { dist: 0, time: "0m", durationMinutes: 0 };
    }
    const durationMinutes = routeValidation.distanceMeters / 75;
    return {
      dist: routeValidation.distanceMeters / 1000,
      time: getEstimatedTime(routeValidation.distanceMeters),
      durationMinutes,
    };
  }, [isPlanning, routeValidation]);

  const routePlanningMessage = useMemo(() => {
    if (routePlanningState === "routing") return "Calculating an online walking route…";
    if (routePlanningState === "unavailable") {
      return routingFailureMessage ?? "Walking routing is unavailable. No route was added.";
    }
    if (routePlanningState === "direct_unrouted") {
      return "Direct, unrouted line—may cross unsafe or inaccessible ground. Preview only.";
    }
    if (routePlanningState === "walking_route") {
      return "Walking route from the online provider.";
    }
    if (!isSnapToPath) {
      return "Direct mode selected. Lines are unrouted previews and cannot be saved or followed.";
    }
    return "Tap a start and end point to calculate a walking route.";
  }, [isSnapToPath, routePlanningState, routingFailureMessage]);

  const canSaveRoute = routePlanningState === "walking_route"
    && routeValidation.valid
    && routeValidation.mode === "walking"
    && !isRouting;

  const sampleElevation = useCallback(async (segmentId: number, coordinates: number[][]) => {
    if (!mapRef.current) return;
    try {
      const samples = coordinates.filter(
        (_coordinate, index) => index % 5 === 0 || index === coordinates.length - 1
      );
      const elevations = await Promise.all(samples.map(async (coordinate) => {
        try {
          return await mapRef.current?.queryTerrainElevation([coordinate[0], coordinate[1]]);
        } catch {
          return null;
        }
      }));
      const validElevations = elevations.filter((elevation): elevation is number => (
        typeof elevation === "number"
        && Number.isFinite(elevation)
        && elevation >= APP_LIMITS.routePlanning.minAltitudeMeters
        && elevation <= APP_LIMITS.routePlanning.maxAltitudeMeters
      ));
      if (validElevations.length === 0) return;
      const smoothed = smoothElevation(validElevations);
      const current = segmentsRef.current;
      if (!current.some((segment) => segment.id === segmentId)) return;
      commitSegments(current.map((segment) => (
        segment.id === segmentId ? { ...segment, elevations: smoothed } : segment
      )));
    } catch {
      showToast("Terrain elevation is unavailable; route geometry is unchanged.", "info");
    }
  }, [commitSegments, mapRef, showToast]);

  const commitNewSegment = useCallback((
    coordinates: number[][],
    waypoint: number[],
    mode: Exclude<SegmentMode, "anchor">
  ): boolean => {
    const current = segmentsRef.current;
    const nextSegment: PlanningSegment = {
      id: nextSegmentIdRef.current,
      coordinates,
      waypoint,
      mode,
      elevations: [],
    };
    const next = [...current, nextSegment];
    const nextMetadata = geometryMetadata(next);
    const nextRoute = flattenSegments(next);
    const validation = validateRouteGeometry(nextRoute, {
      ...nextMetadata,
      expectedStart: next[0].waypoint,
      expectedEnd: waypoint,
    });
    if (!validation.valid) {
      setRoutePlanningState("unavailable");
      setRoutingFailureMessage(validation.message);
      showToast(validation.message, "error");
      return false;
    }

    nextSegmentIdRef.current += 1;
    commitSegments(next);
    setRoutingFailureMessage(null);
    setRoutePlanningState(mode === "direct" ? "direct_unrouted" : settledStateForSegments(next));
    void sampleElevation(nextSegment.id, coordinates);
    return true;
  }, [commitSegments, sampleElevation, showToast]);

  const addWaypoint = useCallback(async (rawCoordinates: number[]) => {
    if (!isPlanning) return;
    const waypoint = normalizeRouteCoordinate(rawCoordinates);
    if (!waypoint) {
      const message = "Choose a finite WGS84 point inside the map bounds.";
      setRoutePlanningState("unavailable");
      setRoutingFailureMessage(message);
      showToast(message, "error");
      return;
    }

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const current = segmentsRef.current;
    if (current.length === 0) {
      const anchor: PlanningSegment = {
        id: nextSegmentIdRef.current,
        coordinates: [waypoint],
        waypoint,
        mode: "anchor",
        elevations: [],
      };
      nextSegmentIdRef.current += 1;
      commitSegments([anchor]);
      setRoutingFailureMessage(null);
      setRoutePlanningState("idle");
      void sampleElevation(anchor.id, anchor.coordinates);
      return;
    }

    const currentRoute = flattenSegments(current);
    const start = currentRoute[currentRoute.length - 1];
    if (!isSnapToPath) {
      routingUiGenerationRef.current += 1;
      routingControllerRef.current?.cancel();
      setIsRouting(false);
      commitNewSegment([start, waypoint], waypoint, "direct");
      return;
    }

    const uiGeneration = routingUiGenerationRef.current + 1;
    routingUiGenerationRef.current = uiGeneration;
    setIsRouting(true);
    setRoutePlanningState("routing");
    setRoutingFailureMessage(null);
    try {
      const outcome = await routingControllerRef.current?.request(start, waypoint);
      if (uiGeneration !== routingUiGenerationRef.current || outcome?.status === "superseded") return;
      if (!outcome || outcome.status !== "accepted") return;
      commitNewSegment(outcome.result.geometry.coordinates, waypoint, "walking");
    } catch (error) {
      if (uiGeneration !== routingUiGenerationRef.current) return;
      if (error instanceof RoutingClientError && error.code === "aborted") return;
      const message = error instanceof RoutingClientError
        ? error.message
        : "Walking routing is unavailable. No route was added.";
      logger.warn("Walking route request failed", {
        code: error instanceof RoutingClientError ? error.code : "unknown",
      });
      setRoutePlanningState("unavailable");
      setRoutingFailureMessage(message);
      showToast(message, "error");
    } finally {
      if (uiGeneration === routingUiGenerationRef.current) setIsRouting(false);
    }
  }, [commitNewSegment, commitSegments, isPlanning, isSnapToPath, sampleElevation, showToast]);

  const setIsSnapToPath = useCallback((value: boolean) => {
    routingUiGenerationRef.current += 1;
    routingControllerRef.current?.cancel();
    setIsRouting(false);
    setSnapToPathState(value);
    setRoutingFailureMessage(null);
    setRoutePlanningState(settledStateForSegments(segmentsRef.current));
  }, []);

  const undoPlanning = useCallback(() => {
    const current = segmentsRef.current;
    if (current.length === 0) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    routingUiGenerationRef.current += 1;
    routingControllerRef.current?.cancel();
    setIsRouting(false);
    const next = current.slice(0, -1);
    commitSegments(next);
    setRoutingFailureMessage(null);
    setRoutePlanningState(settledStateForSegments(next));
  }, [commitSegments]);

  const resetPlanning = useCallback(() => {
    routingUiGenerationRef.current += 1;
    routingControllerRef.current?.cancel();
    setIsRouting(false);
    setIsPlanning(false);
    setSnapToPathState(true);
    commitSegments([]);
    nextSegmentIdRef.current = 1;
    setRoutePlanningState("idle");
    setRoutingFailureMessage(null);
  }, [commitSegments]);

  return {
    isPlanning,
    setIsPlanning,
    isSnapToPath,
    setIsSnapToPath,
    isRouting,
    routePlanningState,
    routePlanningMessage,
    routeValidation,
    routeGeometryMode: metadata.mode,
    routeGeometrySource: metadata.source,
    canSaveRoute,
    plannedRoute,
    planningSegments,
    planningWaypoints,
    elevationData,
    totalElevationGain,
    planningStats,
    addWaypoint,
    undoPlanning,
    resetPlanning,
  };
}
