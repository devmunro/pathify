import { APP_LIMITS } from "@/constants/appLimits";
import {
  utf8ByteLength,
  validateRouteGeometry,
  type RouteGeometryValidation,
} from "@/utils/routeGeometry";

const MAPBOX_DIRECTIONS_BASE_URL = "https://api.mapbox.com/directions/v5/mapbox/walking";

export type RoutingClientErrorCode =
  | "configuration"
  | "invalid_endpoint"
  | "timeout"
  | "aborted"
  | "network"
  | "http_status"
  | "invalid_content_type"
  | "response_too_large"
  | "malformed_response"
  | "invalid_geometry";

export class RoutingClientError extends Error {
  constructor(
    readonly code: RoutingClientErrorCode,
    message: string,
    readonly status: number | null = null
  ) {
    super(message);
    this.name = "RoutingClientError";
  }
}

type RoutingResponse = {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  body?: {
    getReader?: () => {
      read(): Promise<{ done: boolean; value?: Uint8Array }>;
      cancel?(reason?: unknown): Promise<void>;
    };
  } | null;
  text(): Promise<string>;
};

export type RoutingFetch = (
  url: string,
  init: { method: "GET"; headers: { Accept: "application/json" }; signal: AbortSignal }
) => Promise<RoutingResponse>;

export type WalkingRouteRequest = {
  start: unknown;
  end: unknown;
  signal?: AbortSignal;
  timeoutMs?: number;
};

export type WalkingRouteResult = {
  geometry: Extract<RouteGeometryValidation, { valid: true }>;
  provider: "mapbox";
  profile: "walking";
};

export type WalkingRoutingClient = (request: WalkingRouteRequest) => Promise<WalkingRouteResult>;

type RoutingClientDependencies = {
  fetch?: RoutingFetch;
  setTimeout?: typeof globalThis.setTimeout;
  clearTimeout?: typeof globalThis.clearTimeout;
};

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const codePoint = value.charCodeAt(index);
    if (codePoint <= 31 || codePoint === 127) return true;
  }
  return false;
}

function validateAccessToken(value: unknown): string {
  if (
    typeof value !== "string"
    || value.length === 0
    || value.length > APP_LIMITS.routePlanning.maxAccessTokenLength
    || value.trim() !== value
    || hasControlCharacter(value)
  ) {
    throw new RoutingClientError(
      "configuration",
      "Walking routing is unavailable because the map provider is not configured."
    );
  }
  return value;
}

function endpointPair(start: unknown, end: unknown): { start: number[]; end: number[] } {
  const validation = validateRouteGeometry([start, end], {
    mode: "walking",
    source: "mapbox_directions",
    expectedStart: start,
    expectedEnd: end,
  });
  if (!validation.valid) {
    throw new RoutingClientError("invalid_endpoint", validation.message);
  }
  return {
    start: validation.coordinates[0],
    end: validation.coordinates[1],
  };
}

function validateTimeout(value: number | undefined): number {
  const timeoutMs = value ?? APP_LIMITS.routePlanning.requestTimeoutMs;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new RoutingClientError("configuration", "Walking routing requires a positive timeout.");
  }
  return Math.min(timeoutMs, APP_LIMITS.routePlanning.requestTimeoutMs);
}

function routingErrorForAbort(timedOut: boolean): RoutingClientError {
  return timedOut
    ? new RoutingClientError("timeout", "Walking routing timed out. No route was added.")
    : new RoutingClientError("aborted", "Walking routing was cancelled.");
}

function parseContentLength(value: string | null): number | null {
  if (value === null) return null;
  if (!/^\d+$/.test(value)) {
    throw new RoutingClientError("malformed_response", "The routing provider returned invalid response metadata.");
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new RoutingClientError("malformed_response", "The routing provider returned invalid response metadata.");
  }
  return parsed;
}

async function readBoundedResponseBody(response: RoutingResponse): Promise<string> {
  const reader = response.body?.getReader?.();
  if (!reader) {
    // React Native's fetch response does not consistently expose a readable
    // stream. Its text() fallback is checked immediately after allocation.
    const rawBody = await response.text();
    if (utf8ByteLength(rawBody) > APP_LIMITS.routePlanning.maxProviderResponseBytes) {
      throw new RoutingClientError("response_too_large", "The routing response was too large to use safely.");
    }
    return rawBody;
  }

  const decoder = new TextDecoder("utf-8", { fatal: true });
  const chunks: string[] = [];
  let receivedBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) {
        throw new RoutingClientError(
          "malformed_response",
          "The routing provider returned malformed response bytes."
        );
      }
      receivedBytes += value.byteLength;
      if (receivedBytes > APP_LIMITS.routePlanning.maxProviderResponseBytes) {
        await reader.cancel?.("response_too_large");
        throw new RoutingClientError("response_too_large", "The routing response was too large to use safely.");
      }
      chunks.push(decoder.decode(value, { stream: true }));
    }
    chunks.push(decoder.decode());
  } catch (error) {
    if (error instanceof RoutingClientError) throw error;
    throw new RoutingClientError("malformed_response", "The routing provider returned malformed response bytes.");
  }
  return chunks.join("");
}

function parseProviderGeometry(rawBody: string, start: number[], end: number[]): WalkingRouteResult {
  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    throw new RoutingClientError("malformed_response", "The routing provider returned malformed data.");
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new RoutingClientError("malformed_response", "The routing provider returned malformed data.");
  }

  const routes = (payload as { routes?: unknown }).routes;
  if (!Array.isArray(routes) || routes.length === 0) {
    throw new RoutingClientError("malformed_response", "No walking route was returned for those points.");
  }
  const firstRoute = routes[0];
  if (typeof firstRoute !== "object" || firstRoute === null || Array.isArray(firstRoute)) {
    throw new RoutingClientError("malformed_response", "The routing provider returned malformed route data.");
  }
  const geometry = (firstRoute as { geometry?: unknown }).geometry;
  if (typeof geometry !== "object" || geometry === null || Array.isArray(geometry)) {
    throw new RoutingClientError("malformed_response", "The routing provider returned malformed route geometry.");
  }
  if ((geometry as { type?: unknown }).type !== "LineString") {
    throw new RoutingClientError("malformed_response", "The routing provider returned an unsupported geometry type.");
  }

  const validation = validateRouteGeometry((geometry as { coordinates?: unknown }).coordinates, {
    mode: "walking",
    source: "mapbox_directions",
    expectedStart: start,
    expectedEnd: end,
  });
  if (!validation.valid) {
    throw new RoutingClientError("invalid_geometry", validation.message);
  }

  const providerDistance = (firstRoute as { distance?: unknown }).distance;
  if (
    providerDistance !== undefined
    && (
      typeof providerDistance !== "number"
      || !Number.isFinite(providerDistance)
      || providerDistance < 0
      || providerDistance > APP_LIMITS.routePlanning.maxGeometryLengthMeters
    )
  ) {
    throw new RoutingClientError("malformed_response", "The routing provider returned an invalid route distance.");
  }

  return { geometry: validation, provider: "mapbox", profile: "walking" };
}

export function createWalkingRoutingClient(
  accessToken: string,
  dependencies: RoutingClientDependencies = {}
): WalkingRoutingClient {
  const token = validateAccessToken(accessToken);
  const fetchImpl = dependencies.fetch ?? (globalThis.fetch as unknown as RoutingFetch);
  const setTimer = dependencies.setTimeout ?? globalThis.setTimeout;
  const clearTimer = dependencies.clearTimeout ?? globalThis.clearTimeout;

  if (typeof fetchImpl !== "function") {
    throw new RoutingClientError("configuration", "Walking routing is unavailable on this device.");
  }

  return async ({ start: rawStart, end: rawEnd, signal: externalSignal, timeoutMs }) => {
    const { start, end } = endpointPair(rawStart, rawEnd);
    const boundedTimeoutMs = validateTimeout(timeoutMs);
    if (externalSignal?.aborted) throw routingErrorForAbort(false);

    const controller = new AbortController();
    let timedOut = false;
    const abortFromCaller = () => controller.abort();
    externalSignal?.addEventListener("abort", abortFromCaller, { once: true });

    const abortPromise = new Promise<never>((_resolve, reject) => {
      controller.signal.addEventListener("abort", () => reject(routingErrorForAbort(timedOut)), { once: true });
    });
    const timeoutId = setTimer(() => {
      timedOut = true;
      controller.abort();
    }, boundedTimeoutMs);

    const requestPromise = (async () => {
      const coordinatePath = `${start[0]},${start[1]};${end[0]},${end[1]}`;
      const url = `${MAPBOX_DIRECTIONS_BASE_URL}/${coordinatePath}`
        + `?geometries=geojson&overview=full&access_token=${encodeURIComponent(token)}`;
      const response = await fetchImpl(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (
        !response.ok
        || !Number.isInteger(response.status)
        || response.status < 200
        || response.status > 299
      ) {
        throw new RoutingClientError(
          "http_status",
          "The walking route provider is unavailable. No route was added.",
          Number.isInteger(response.status) ? response.status : null
        );
      }

      const contentType = response.headers.get("content-type");
      const mediaType = contentType?.toLowerCase().split(";", 1)[0].trim() ?? "";
      if (mediaType !== "application/json" && !/^application\/[a-z0-9!#$&^_.+-]+\+json$/.test(mediaType)) {
        throw new RoutingClientError(
          "invalid_content_type",
          "The routing provider returned an unexpected response. No route was added."
        );
      }

      const contentLength = parseContentLength(response.headers.get("content-length"));
      if (
        contentLength !== null
        && contentLength > APP_LIMITS.routePlanning.maxProviderResponseBytes
      ) {
        throw new RoutingClientError("response_too_large", "The routing response was too large to use safely.");
      }

      const rawBody = await readBoundedResponseBody(response);
      return parseProviderGeometry(rawBody, start, end);
    })();

    try {
      return await Promise.race([requestPromise, abortPromise]);
    } catch (error) {
      if (error instanceof RoutingClientError) throw error;
      if (controller.signal.aborted) throw routingErrorForAbort(timedOut);
      throw new RoutingClientError("network", "Walking routing is unavailable. No route was added.");
    } finally {
      clearTimer(timeoutId);
      externalSignal?.removeEventListener("abort", abortFromCaller);
    }
  };
}

export type LatestRoutingResult =
  | { status: "accepted"; result: WalkingRouteResult }
  | { status: "superseded" };

/** Owns one active provider request and prevents stale responses from mutating route state. */
export class LatestRoutingRequestController {
  private generation = 0;
  private activeController: AbortController | null = null;

  constructor(private readonly requestWalkingRoute: WalkingRoutingClient) {}

  async request(start: unknown, end: unknown): Promise<LatestRoutingResult> {
    const generation = this.generation + 1;
    this.generation = generation;
    this.activeController?.abort();
    const controller = new AbortController();
    this.activeController = controller;

    try {
      const result = await this.requestWalkingRoute({ start, end, signal: controller.signal });
      if (generation !== this.generation) return { status: "superseded" };
      this.activeController = null;
      return { status: "accepted", result };
    } catch (error) {
      if (generation !== this.generation) return { status: "superseded" };
      this.activeController = null;
      throw error;
    }
  }

  cancel(): void {
    this.generation += 1;
    this.activeController?.abort();
    this.activeController = null;
  }
}
