import { useEffect, useRef } from "react";

import {
  lookupRouteForNavigation,
  parseRouteIdParam,
  RouteSelectionCoordinator,
  type NavigationRoute,
  type RouteNavigationLookupResult,
} from "@/utils/routeNavigation";

type RouteSelectionUnavailableReason =
  | Extract<RouteNavigationLookupResult, { status: "unavailable" }>["reason"]
  | "invalid_param";

type UseMapRouteSelectionInput = {
  ownerId: string | null | undefined;
  routeIdParam: unknown;
  lookup?: (ownerId: string, routeId: string) => Promise<RouteNavigationLookupResult>;
  onRoute: (route: NavigationRoute) => void;
  onUnavailable: (reason: RouteSelectionUnavailableReason) => void;
};

type UseMapRouteSelectionResult = {
  hasRouteSelection: boolean;
  routeId: string | null;
};

/** Resolves a route navigation parameter once, independently of render/focus callback churn. */
export function useMapRouteSelection({
  ownerId,
  routeIdParam,
  lookup = lookupRouteForNavigation,
  onRoute,
  onUnavailable,
}: UseMapRouteSelectionInput): UseMapRouteSelectionResult {
  const parsedParam = parseRouteIdParam(routeIdParam);
  const routeId = parsedParam.status === "valid" ? parsedParam.routeId : null;
  const lookupRef = useRef(lookup);
  const callbacksRef = useRef({ onRoute, onUnavailable });
  const invalidParamHandledRef = useRef(false);
  lookupRef.current = lookup;
  callbacksRef.current = { onRoute, onUnavailable };

  const coordinatorRef = useRef<RouteSelectionCoordinator | null>(null);
  if (!coordinatorRef.current) {
    coordinatorRef.current = new RouteSelectionCoordinator(
      (candidateOwnerId, candidateRouteId) => lookupRef.current(candidateOwnerId, candidateRouteId)
    );
  }

  useEffect(() => {
    if (parsedParam.status === "none") {
      invalidParamHandledRef.current = false;
      coordinatorRef.current?.reset();
      return;
    }
    if (parsedParam.status === "invalid") {
      if (!invalidParamHandledRef.current) {
        invalidParamHandledRef.current = true;
        callbacksRef.current.onUnavailable("invalid_param");
      }
      return;
    }
    invalidParamHandledRef.current = false;
    if (!ownerId || routeId === null) return;

    let active = true;
    void coordinatorRef.current?.consume(ownerId, routeId, (result) => {
      if (!active) return false;
      if (result.status === "found") {
        callbacksRef.current.onRoute(result.route);
      } else {
        callbacksRef.current.onUnavailable(result.reason);
      }
      return true;
    });

    return () => {
      active = false;
    };
  }, [ownerId, parsedParam.status, routeId]);

  return {
    hasRouteSelection: parsedParam.status !== "none",
    routeId,
  };
}
