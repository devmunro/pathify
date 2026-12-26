import { act, renderHook } from "@testing-library/react-native";

import { useRoutePlanning } from "@/hooks/useRoutePlanning";
import {
  RoutingClientError,
  type WalkingRouteResult,
  type WalkingRoutingClient,
} from "@/utils/routingClient";
import { validateRouteGeometry } from "@/utils/routeGeometry";

const mockShowToast = jest.fn();

jest.mock("@/components/ToastProvider", () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(async () => undefined),
  ImpactFeedbackStyle: { Light: "light", Medium: "medium" },
}));

jest.mock("@rnmapbox/maps", () => ({
  __esModule: true,
  default: {},
}));

function routeResult(coordinates: number[][]): WalkingRouteResult {
  const geometry = validateRouteGeometry(coordinates, {
    mode: "walking",
    source: "mapbox_directions",
    expectedStart: coordinates[0],
    expectedEnd: coordinates[coordinates.length - 1],
  });
  if (!geometry.valid) throw new Error(geometry.message);
  return { geometry, provider: "mapbox", profile: "walking" };
}

describe("PATH-048 route planning state", () => {
  beforeEach(() => {
    mockShowToast.mockClear();
  });

  it("preserves a prior valid route when a later provider request fails", async () => {
    const requestWalkingRoute: WalkingRoutingClient = jest.fn()
      .mockResolvedValueOnce(routeResult([[0, 0], [0.01, 0]]))
      .mockRejectedValueOnce(new RoutingClientError(
        "http_status",
        "The walking route provider is unavailable. No route was added.",
        503
      ));
    const hook = renderHook(() => useRoutePlanning(
      { current: null },
      { requestWalkingRoute }
    ));

    act(() => hook.result.current.setIsPlanning(true));
    await act(async () => hook.result.current.addWaypoint([0, 0]));
    await act(async () => hook.result.current.addWaypoint([0.01, 0]));
    const acceptedRoute = hook.result.current.plannedRoute;
    expect(acceptedRoute).toEqual([[0, 0], [0.01, 0]]);
    expect(hook.result.current.canSaveRoute).toBe(true);

    await act(async () => hook.result.current.addWaypoint([0.02, 0]));

    expect(hook.result.current.plannedRoute).toEqual(acceptedRoute);
    expect(hook.result.current.routePlanningState).toBe("unavailable");
    expect(hook.result.current.canSaveRoute).toBe(false);
    expect(mockShowToast).toHaveBeenCalledTimes(1);
    expect(mockShowToast).toHaveBeenCalledWith(
      "The walking route provider is unavailable. No route was added.",
      "error"
    );
  });

  it("creates a direct line only after explicit selection and keeps save blocked", async () => {
    const requestWalkingRoute = jest.fn<ReturnType<WalkingRoutingClient>, Parameters<WalkingRoutingClient>>();
    const hook = renderHook(() => useRoutePlanning(
      { current: null },
      { requestWalkingRoute }
    ));

    act(() => hook.result.current.setIsPlanning(true));
    await act(async () => hook.result.current.addWaypoint([0, 0]));
    act(() => hook.result.current.setIsSnapToPath(false));
    await act(async () => hook.result.current.addWaypoint([0.01, 0]));

    expect(requestWalkingRoute).not.toHaveBeenCalled();
    expect(hook.result.current.plannedRoute).toEqual([[0, 0], [0.01, 0]]);
    expect(hook.result.current.routePlanningState).toBe("direct_unrouted");
    expect(hook.result.current.routeGeometryMode).toBe("direct");
    expect(hook.result.current.routeGeometrySource).toBe("user_selected_direct");
    expect(hook.result.current.routeValidation.valid).toBe(true);
    expect(hook.result.current.canSaveRoute).toBe(false);
    expect(hook.result.current.routePlanningMessage).toContain("Preview only");
  });

  it("accepts only the latest rapid waypoint request without an abort toast", async () => {
    const pending: {
      signal: AbortSignal | undefined;
      resolve: (value: WalkingRouteResult) => void;
      reject: (error: unknown) => void;
    }[] = [];
    const requestWalkingRoute: WalkingRoutingClient = ({ signal }) => new Promise((resolve, reject) => {
      pending.push({ signal, resolve, reject });
      signal?.addEventListener("abort", () => {
        reject(new RoutingClientError("aborted", "Walking routing was cancelled."));
      }, { once: true });
    });
    const hook = renderHook(() => useRoutePlanning(
      { current: null },
      { requestWalkingRoute }
    ));

    act(() => hook.result.current.setIsPlanning(true));
    await act(async () => hook.result.current.addWaypoint([0, 0]));

    let firstRequest!: Promise<void>;
    act(() => {
      firstRequest = hook.result.current.addWaypoint([0.01, 0]);
    });
    let latestRequest!: Promise<void>;
    act(() => {
      latestRequest = hook.result.current.addWaypoint([0.02, 0]);
    });

    expect(pending).toHaveLength(2);
    expect(pending[0].signal?.aborted).toBe(true);
    await act(async () => {
      pending[1].resolve(routeResult([[0, 0], [0.02, 0]]));
      await Promise.all([firstRequest, latestRequest]);
    });

    expect(hook.result.current.plannedRoute).toEqual([[0, 0], [0.02, 0]]);
    expect(hook.result.current.routePlanningState).toBe("walking_route");
    expect(mockShowToast).not.toHaveBeenCalled();
  });
});
