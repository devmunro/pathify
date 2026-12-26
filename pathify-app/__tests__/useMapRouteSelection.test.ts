import { renderHook, waitFor } from "@testing-library/react-native";

import { useMapRouteSelection } from "@/hooks/useMapRouteSelection";
import type {
  NavigationRoute,
  RouteNavigationLookupResult,
} from "@/utils/routeNavigation";

const route: NavigationRoute = {
  id: "route-123",
  title: "Ridge Walk",
  path: [
    { lat: 54.5, lng: -2.1 },
    { lat: 54.51, lng: -2.09 },
  ],
};

type HookProps = {
  ownerId: string;
  routeIdParam: unknown;
};

describe("PATH-047 map route selection effect", () => {
  it("performs one lookup, render, and fit for one selection across rerenders", async () => {
    const lookup = jest.fn<Promise<RouteNavigationLookupResult>, [string, string]>()
      .mockResolvedValue({ status: "found", route, storedAt: 1_000 });
    const renderRoute = jest.fn();
    const fitRoute = jest.fn();
    const unavailable = jest.fn();

    const hook = renderHook(
      ({ ownerId, routeIdParam }: HookProps) => useMapRouteSelection({
        ownerId,
        routeIdParam,
        lookup,
        onRoute: (selectedRoute) => {
          renderRoute(selectedRoute);
          fitRoute(selectedRoute.path);
        },
        onUnavailable: unavailable,
      }),
      { initialProps: { ownerId: "owner-a", routeIdParam: route.id } }
    );

    await waitFor(() => expect(renderRoute).toHaveBeenCalledTimes(1));
    hook.rerender({ ownerId: "owner-a", routeIdParam: route.id });
    hook.rerender({ ownerId: "owner-a", routeIdParam: route.id });

    await waitFor(() => {
      expect(lookup).toHaveBeenCalledTimes(1);
      expect(renderRoute).toHaveBeenCalledTimes(1);
      expect(fitRoute).toHaveBeenCalledTimes(1);
      expect(unavailable).not.toHaveBeenCalled();
    });
  });

  it.each(["missing", "stale"] as const)(
    "reports a %s route once without rendering or fitting",
    async (reason) => {
      const lookup = jest.fn<Promise<RouteNavigationLookupResult>, [string, string]>()
        .mockResolvedValue({ status: "unavailable", reason });
      const renderRoute = jest.fn();
      const unavailable = jest.fn();

      const hook = renderHook(
        ({ ownerId, routeIdParam }: HookProps) => useMapRouteSelection({
          ownerId,
          routeIdParam,
          lookup,
          onRoute: renderRoute,
          onUnavailable: unavailable,
        }),
        { initialProps: { ownerId: "owner-a", routeIdParam: route.id } }
      );

      await waitFor(() => expect(unavailable).toHaveBeenCalledWith(reason));
      hook.rerender({ ownerId: "owner-a", routeIdParam: route.id });
      expect(lookup).toHaveBeenCalledTimes(1);
      expect(unavailable).toHaveBeenCalledTimes(1);
      expect(renderRoute).not.toHaveBeenCalled();
    }
  );

  it("treats the same route ID under a different account as a new owner-scoped lookup", async () => {
    const lookup = jest.fn<Promise<RouteNavigationLookupResult>, [string, string]>()
      .mockResolvedValueOnce({ status: "found", route, storedAt: 1_000 })
      .mockResolvedValueOnce({ status: "unavailable", reason: "missing" });
    const renderRoute = jest.fn();
    const unavailable = jest.fn();

    const hook = renderHook(
      ({ ownerId, routeIdParam }: HookProps) => useMapRouteSelection({
        ownerId,
        routeIdParam,
        lookup,
        onRoute: renderRoute,
        onUnavailable: unavailable,
      }),
      { initialProps: { ownerId: "owner-a", routeIdParam: route.id } }
    );

    await waitFor(() => expect(renderRoute).toHaveBeenCalledTimes(1));
    hook.rerender({ ownerId: "owner-b", routeIdParam: route.id });
    await waitFor(() => expect(unavailable).toHaveBeenCalledWith("missing"));

    expect(lookup.mock.calls).toEqual([
      ["owner-a", route.id],
      ["owner-b", route.id],
    ]);
    expect(renderRoute).toHaveBeenCalledTimes(1);
  });

  it("allows the same route to be selected again after its navigation param is cleared", async () => {
    const lookup = jest.fn<Promise<RouteNavigationLookupResult>, [string, string]>()
      .mockResolvedValue({ status: "found", route, storedAt: 1_000 });
    const renderRoute = jest.fn();

    const hook = renderHook(
      ({ ownerId, routeIdParam }: HookProps) => useMapRouteSelection({
        ownerId,
        routeIdParam,
        lookup,
        onRoute: renderRoute,
        onUnavailable: jest.fn(),
      }),
      { initialProps: { ownerId: "owner-a", routeIdParam: route.id } }
    );

    await waitFor(() => expect(renderRoute).toHaveBeenCalledTimes(1));
    hook.rerender({ ownerId: "owner-a", routeIdParam: undefined });
    hook.rerender({ ownerId: "owner-a", routeIdParam: route.id });
    await waitFor(() => expect(renderRoute).toHaveBeenCalledTimes(2));

    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it("rejects an ambiguous deep-link parameter without attempting a lookup", async () => {
    const lookup = jest.fn<Promise<RouteNavigationLookupResult>, [string, string]>();
    const renderRoute = jest.fn();
    const unavailable = jest.fn();

    renderHook(() => useMapRouteSelection({
      ownerId: "owner-a",
      routeIdParam: [route.id, "other-route"],
      lookup,
      onRoute: renderRoute,
      onUnavailable: unavailable,
    }));

    await waitFor(() => expect(unavailable).toHaveBeenCalledWith("invalid_param"));
    expect(lookup).not.toHaveBeenCalled();
    expect(renderRoute).not.toHaveBeenCalled();
  });
});
