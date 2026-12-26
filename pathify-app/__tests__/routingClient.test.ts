import { APP_LIMITS } from "@/constants/appLimits";
import {
  LatestRoutingRequestController,
  RoutingClientError,
  createWalkingRoutingClient,
  type WalkingRouteResult,
  type WalkingRoutingClient,
} from "@/utils/routingClient";
import { validateRouteGeometry } from "@/utils/routeGeometry";

const start = [0, 0];
const end = [0.01, 0];

function routeBody(coordinates: number[][] = [start, end]): string {
  return JSON.stringify({
    routes: [{
      distance: 1_111,
      geometry: { type: "LineString", coordinates },
    }],
  });
}

function response(
  body: string,
  options: {
    ok?: boolean;
    status?: number;
    contentType?: string | null;
    contentLength?: string | null;
    stream?: { getReader: () => {
      read(): Promise<{ done: boolean; value?: Uint8Array }>;
      cancel?(reason?: unknown): Promise<void>;
    } };
  } = {}
) {
  const values = new Map<string, string>();
  if (options.contentType !== null) {
    values.set("content-type", options.contentType ?? "application/json; charset=utf-8");
  }
  if (options.contentLength !== undefined && options.contentLength !== null) {
    values.set("content-length", options.contentLength);
  }
  return {
    ok: options.ok ?? true,
    status: options.status ?? 200,
    headers: { get: (name: string) => values.get(name.toLowerCase()) ?? null },
    body: options.stream ?? null,
    text: jest.fn(async () => body),
  };
}

function validResult(coordinates: number[][]): WalkingRouteResult {
  const geometry = validateRouteGeometry(coordinates, {
    mode: "walking",
    source: "mapbox_directions",
    expectedStart: coordinates[0],
    expectedEnd: coordinates[coordinates.length - 1],
  });
  if (!geometry.valid) throw new Error(geometry.message);
  return { geometry, provider: "mapbox", profile: "walking" };
}

describe("PATH-048 bounded walking routing client", () => {
  it("accepts a strictly validated route whose coordinates include zero", async () => {
    const providerResponse = response(routeBody());
    const fetchMock = jest.fn(async (_url: string) => providerResponse);
    const client = createWalkingRoutingClient("test-token", { fetch: fetchMock });

    await expect(client({ start, end })).resolves.toMatchObject({
      provider: "mapbox",
      profile: "walking",
      geometry: {
        valid: true,
        coordinates: [start, end],
        mode: "walking",
        source: "mapbox_directions",
      },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain("/0,0;0.01,0?");
  });

  it.each([
    { requestStart: [Number.NaN, 0], requestEnd: end },
    { requestStart: [0, 91], requestEnd: end },
    { requestStart: start, requestEnd: start },
    { requestStart: start, requestEnd: [0, 0.5] },
  ])("rejects invalid endpoints before any network request", async ({ requestStart, requestEnd }) => {
    const fetchMock = jest.fn(async () => response(routeBody()));
    const client = createWalkingRoutingClient("test-token", { fetch: fetchMock });

    await expect(client({ start: requestStart, end: requestEnd })).rejects.toMatchObject({
      code: "invalid_endpoint",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: "non-2xx status",
      providerResponse: response("{}", { ok: false, status: 503 }),
      code: "http_status",
    },
    {
      name: "unexpected content type",
      providerResponse: response(routeBody(), { contentType: "text/html" }),
      code: "invalid_content_type",
    },
    {
      name: "malformed JSON",
      providerResponse: response("{"),
      code: "malformed_response",
    },
    {
      name: "empty route list",
      providerResponse: response(JSON.stringify({ routes: [] })),
      code: "malformed_response",
    },
    {
      name: "unsupported geometry",
      providerResponse: response(JSON.stringify({
        routes: [{ geometry: { type: "Point", coordinates: start } }],
      })),
      code: "malformed_response",
    },
    {
      name: "endpoint drift",
      providerResponse: response(routeBody([[0.02, 0], end])),
      code: "invalid_geometry",
    },
    {
      name: "oversized point list",
      providerResponse: response(routeBody(Array.from(
        { length: APP_LIMITS.routePlanning.maxGeometryPoints + 1 },
        (_, index) => [index / 1_000_000, 0]
      ))),
      code: "invalid_geometry",
    },
  ])("rejects $name", async ({ providerResponse, code }) => {
    const client = createWalkingRoutingClient("test-token", {
      fetch: jest.fn(async () => providerResponse),
    });

    await expect(client({ start, end })).rejects.toMatchObject({ code });
  });

  it("rejects declared and fallback response bodies over the byte bound", async () => {
    const declaredClient = createWalkingRoutingClient("test-token", {
      fetch: jest.fn(async () => response("", {
        contentLength: String(APP_LIMITS.routePlanning.maxProviderResponseBytes + 1),
      })),
    });
    await expect(declaredClient({ start, end })).rejects.toMatchObject({
      code: "response_too_large",
    });

    const fallbackResponse = response(
      "x".repeat(APP_LIMITS.routePlanning.maxProviderResponseBytes + 1)
    );
    const fallbackClient = createWalkingRoutingClient("test-token", {
      fetch: jest.fn(async () => fallbackResponse),
    });
    await expect(fallbackClient({ start, end })).rejects.toMatchObject({
      code: "response_too_large",
    });
    expect(fallbackResponse.text).toHaveBeenCalledTimes(1);
  });

  it("uses a bounded stream when available without calling the React Native text fallback", async () => {
    const bytes = Uint8Array.from([...routeBody()].map((character) => character.charCodeAt(0)));
    const chunks = [bytes.slice(0, 20), bytes.slice(20)];
    const providerResponse = response("must not be allocated", {
      stream: {
        getReader: () => ({
          read: async () => chunks.length > 0
            ? { done: false, value: chunks.shift() }
            : { done: true },
        }),
      },
    });
    const client = createWalkingRoutingClient("test-token", {
      fetch: jest.fn(async () => providerResponse),
    });

    await expect(client({ start, end })).resolves.toMatchObject({ provider: "mapbox" });
    expect(providerResponse.text).not.toHaveBeenCalled();
  });

  it("cancels an oversized stream before parsing it", async () => {
    const cancel = jest.fn(async () => undefined);
    const providerResponse = response("", {
      stream: {
        getReader: () => ({
          read: jest.fn()
            .mockResolvedValueOnce({
              done: false,
              value: new Uint8Array(APP_LIMITS.routePlanning.maxProviderResponseBytes + 1),
            })
            .mockResolvedValue({ done: true }),
          cancel,
        }),
      },
    });
    const client = createWalkingRoutingClient("test-token", {
      fetch: jest.fn(async () => providerResponse),
    });

    await expect(client({ start, end })).rejects.toMatchObject({
      code: "response_too_large",
    });
    expect(cancel).toHaveBeenCalledWith("response_too_large");
  });

  it("settles with a timeout even when fetch ignores AbortSignal", async () => {
    jest.useFakeTimers();
    try {
      const client = createWalkingRoutingClient("test-token", {
        fetch: jest.fn(() => new Promise(() => undefined)),
      });
      const request = client({ start, end, timeoutMs: 25 });
      const assertion = expect(request).rejects.toMatchObject({ code: "timeout" });

      await jest.advanceTimersByTimeAsync(25);
      await assertion;
    } finally {
      jest.useRealTimers();
    }
  });

  it("settles as aborted when the caller cancels and fetch ignores AbortSignal", async () => {
    const controller = new AbortController();
    const client = createWalkingRoutingClient("test-token", {
      fetch: jest.fn(() => new Promise(() => undefined)),
    });
    const request = client({ start, end, signal: controller.signal });

    controller.abort();
    await expect(request).rejects.toMatchObject({ code: "aborted" });
  });

  it("aborts a prior request and accepts only the latest response", async () => {
    const pending: {
      signal: AbortSignal | undefined;
      resolve: (result: WalkingRouteResult) => void;
    }[] = [];
    const requestWalkingRoute: WalkingRoutingClient = ({ signal }) => new Promise((resolve) => {
      pending.push({ signal, resolve });
    });
    const controller = new LatestRoutingRequestController(requestWalkingRoute);

    const first = controller.request(start, end);
    const secondEnd = [0.02, 0];
    const second = controller.request(start, secondEnd);
    expect(pending[0].signal?.aborted).toBe(true);

    pending[1].resolve(validResult([start, secondEnd]));
    await expect(second).resolves.toMatchObject({
      status: "accepted",
      result: { geometry: { coordinates: [start, secondEnd] } },
    });
    pending[0].resolve(validResult([start, end]));
    await expect(first).resolves.toEqual({ status: "superseded" });
  });

  it("reports a missing provider token as configuration unavailable", () => {
    expect(() => createWalkingRoutingClient("")).toThrow(RoutingClientError);
    expect(() => createWalkingRoutingClient("")).toThrow(
      "Walking routing is unavailable because the map provider is not configured."
    );
  });
});
