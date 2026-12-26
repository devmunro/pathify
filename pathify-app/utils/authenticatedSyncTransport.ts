import { assertValidAccountId } from "./accountNamespace";
import { assertSafeApiRelativeEndpoint } from "./apiEndpoint";
import { readStoredSession } from "./authStorage";
import type { SyncDispatchOutcome } from "./syncWorker";

export type AuthenticatedSyncRequest = Readonly<{
  ownerId: string;
  method: "GET" | "POST" | "DELETE";
  endpoint: string;
  query?: Readonly<Record<string, string | number>>;
  body?: unknown;
  expectJson?: boolean;
}>;

export type AuthenticatedSyncTransport = Readonly<{
  send(request: AuthenticatedSyncRequest): Promise<SyncDispatchOutcome>;
}>;

export type CreateAuthenticatedSyncTransportOptions = Readonly<{
  apiBase?: string;
  fetchImpl?: typeof fetch;
  readSession?: typeof readStoredSession;
  timeoutMs?: number;
  allowInsecureHttp?: boolean;
}>;

const DEV_API_BASE = "http://10.0.2.2:8000";
const DEFAULT_TIMEOUT_MS = 15_000;

function resolveApiBase(explicit: string | undefined, allowInsecureHttp: boolean): string {
  const value = explicit?.trim()
    || process.env.EXPO_PUBLIC_API_URL?.trim()
    || (__DEV__ ? DEV_API_BASE : "");
  if (!value) throw new Error("The app is missing a production API URL for durable sync.");
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("The durable sync API URL is invalid.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("The durable sync API URL must be an HTTP(S) origin.");
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== "/") {
    throw new Error("The durable sync API URL must be a clean origin without credentials, path, query, or fragment.");
  }
  if (value !== parsed.origin && value !== `${parsed.origin}/`) {
    throw new Error("The durable sync API URL must be an exact, canonical origin.");
  }
  if (parsed.protocol !== "https:" && !allowInsecureHttp) {
    throw new Error("The durable sync API URL must use HTTPS outside an explicit development environment.");
  }
  return parsed.origin;
}

function safeHttpError(status: number): string {
  return `durable_sync_http_status:${status}`;
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

function requestUrl(
  apiBase: string,
  endpoint: string,
  query: Readonly<Record<string, string | number>> | undefined
): string {
  const url = new URL(endpoint, apiBase);
  if (url.origin !== apiBase || url.pathname !== endpoint || url.search || url.hash) {
    throw new Error("Durable sync endpoint escaped the configured API origin.");
  }
  for (const [key, rawValue] of Object.entries(query ?? {})) {
    if (!/^[a-z][a-z0-9_]{0,63}$/.test(key)) {
      throw new Error("Durable sync query parameter name is invalid.");
    }
    if (
      (typeof rawValue !== "string" && typeof rawValue !== "number")
      || (typeof rawValue === "number" && !Number.isSafeInteger(rawValue))
      || String(rawValue).length > 256
    ) {
      throw new Error("Durable sync query parameter value is invalid.");
    }
    url.searchParams.append(key, String(rawValue));
  }
  return url.toString();
}

export function createAuthenticatedSyncTransport(
  options: CreateAuthenticatedSyncTransportOptions = {}
): AuthenticatedSyncTransport {
  const apiBase = resolveApiBase(
    options.apiBase,
    options.allowInsecureHttp ?? __DEV__
  );
  const fetchImpl = options.fetchImpl ?? fetch;
  const readSession = options.readSession ?? readStoredSession;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1) {
    throw new Error("Durable sync transport timeout must be positive.");
  }

  return {
    send: async (request): Promise<SyncDispatchOutcome> => {
      const ownerId = assertValidAccountId(request.ownerId);
      assertSafeApiRelativeEndpoint(request.endpoint);
      if (request.method === "GET" && request.body !== undefined) {
        throw new Error("Durable sync GET requests cannot carry a body.");
      }
      if (request.method === "POST" && request.body === undefined) {
        throw new Error("Durable sync POST requests require a body.");
      }
      const url = requestUrl(apiBase, request.endpoint, request.query);
      let session: Awaited<ReturnType<typeof readStoredSession>>;
      try {
        session = await readSession();
      } catch {
        return {
          kind: "retryable",
          error: "durable_sync_session_read_failed",
        };
      }
      if (!session.token || session.user?.id !== ownerId) {
        return {
          kind: "owner_changed",
          error: "Authenticated account changed before durable sync transport.",
        };
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetchImpl(url, {
          method: request.method,
          headers: {
            Authorization: `Bearer ${session.token}`,
            "Content-Type": "application/json",
          },
          ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
          signal: controller.signal,
        });
        if (response.ok) {
          if (!request.expectJson) return { kind: "success", status: response.status };
          try {
            return { kind: "success", status: response.status, data: await response.json() };
          } catch {
            return {
              kind: "retryable",
              status: response.status,
              error: controller.signal.aborted
                ? "durable_sync_transport_timeout"
                : "durable_sync_invalid_json_response",
            };
          }
        }

        const error = safeHttpError(response.status);
        return isRetryableStatus(response.status)
          ? { kind: "retryable", status: response.status, error }
          : { kind: "permanent", status: response.status, error };
      } catch {
        return {
          kind: "retryable",
          error: controller.signal.aborted
            ? "durable_sync_transport_timeout"
            : "durable_sync_transport_network_failure",
        };
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}
