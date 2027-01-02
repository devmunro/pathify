import { eraseSyncedRecording, deviceHistory, historyItem, type HistoryEntry, type HistoryPage } from "./hikeHistory";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { logger } from "./logger";
import {
  readStoredSession,
  persistSession,
  persistUser,
} from "./authStorage";
import { terminateStoredAccountSession } from "./accountLogout";
import { privateCacheKey } from "./accountNamespace";
import {
  listOfflineApiMutations,
} from "./offlineMutationQueue";
import type {
  ActivityFeed,
  ActivityItem,
  HikeSummary,
  LiveSession,
  LiveSessionStartResponse,
  RoutePoint,
  StoredUser,
  UserProfile,
  UnitSystem,
} from "@/types/domain";
import type { SyncRequestBody } from "./syncQueueTypes";

/**
 * Custom error class for Pathify API errors.
 */
export class PathifyError extends Error {
  constructor(
    public message: string,
    public status?: number,
    public type: "NETWORK" | "AUTH" | "ACCOUNT_CHANGED" | "SERVER" | "CONFIG" | "UNKNOWN" = "UNKNOWN"
  ) {
    super(message);
    this.name = "PathifyError";
  }
}
export class AccountChangedError extends PathifyError {
  constructor() {
    super("The authenticated account changed while the request was in progress.", 409, "ACCOUNT_CHANGED");
    this.name = "AccountChangedError";
  }
}

const API_BASE = process.env.EXPO_PUBLIC_API_URL?.trim() || (__DEV__ ? "http://10.0.2.2:8000" : "");
export const PUBLIC_SHARE_BASE_URL =
  process.env.EXPO_PUBLIC_SHARE_BASE_URL?.trim().replace(/\/$/, "") || "";
logger.info("API client initialized", { baseUrl: API_BASE || "missing" });

export const getApiBase = () => {
  if (!API_BASE) {
    throw new PathifyError(
      "The app is missing a production API URL. Please rebuild with a valid backend configuration.",
      0,
      "CONFIG"
    );
  }

  return API_BASE;
};

const getRequestContext = async (expectedOwnerId?: string | null) => {
  const session = await readStoredSession();
  const ownerId = session.user?.id ?? null;

  if (
    expectedOwnerId !== undefined
    && (!session.token || ownerId !== expectedOwnerId)
  ) {
    throw new AccountChangedError();
  }

  return {
    ownerId,
    headers: {
      "Content-Type": "application/json",
      ...(session.token ? { Authorization: `Bearer ${session.token}` } : {}),
    },
  };
};

const PUBLIC_CACHE_PREFIX = "pathify_cache_";
const CACHE_TTL = 1000 * 60 * 60 * 24; // 24 hours
const PRIVATE_CACHE_TTL = 1000 * 60 * 15; // 15 minutes

const getCacheKey = (
  endpoint: string,
  isPrivate: boolean,
  ownerId: string | null
): string | null => {
  if (!isPrivate) return `${PUBLIC_CACHE_PREFIX}${endpoint}`;
  return ownerId ? privateCacheKey(ownerId, endpoint) : null;
};

const isPrivateEndpoint = (endpoint: string) =>
  endpoint.startsWith("/users/") ||
  endpoint.startsWith("/hike/hikes") ||
  endpoint.startsWith("/hike/detail/") ||
  endpoint.startsWith("/hike/user-planned") ||
  endpoint.startsWith("/hike/activity");

const assertAuthenticatedOwnerCurrent = async (
  ownerId: string | null
): Promise<void> => {
  if (!ownerId) return;
  await getRequestContext(ownerId);
};

const assertPrivateOwnerCurrent = async (isPrivate: boolean, ownerId: string | null) => {
  if (!isPrivate) return;
  await assertAuthenticatedOwnerCurrent(ownerId);
};

const getCachedData = async <T>(endpoint: string, isPrivate: boolean, ownerId: string | null): Promise<T | null> => {
  try {
    const key = getCacheKey(endpoint, isPrivate, ownerId);
    if (!key) return null;
    const cached = await AsyncStorage.getItem(key);
    if (!cached) return null;
    const { data, timestamp } = JSON.parse(cached);
    const ttl = isPrivate ? PRIVATE_CACHE_TTL : CACHE_TTL;
    if (Date.now() - timestamp > ttl) {
      // Stale but maybe better than nothing if truly offline
      logger.debug("Using stale cache entry", { endpoint });
    }
    return data as T;
  } catch {
    return null;
  }
};

const setCachedData = async <T>(endpoint: string, data: T, isPrivate: boolean, ownerId: string | null) => {
  const key = getCacheKey(endpoint, isPrivate, ownerId);
  if (!key) return;
  try {
    await AsyncStorage.setItem(
      key,
      JSON.stringify({ data, timestamp: Date.now() })
    );
  } catch (e) {
    logger.warn("Failed to cache API response", { endpoint, error: e });
  }
};

type AuthSessionResponse = { access_token: string; user: StoredUser };
export type AuthProviders = { email: boolean; registration: boolean; email_verification: boolean; google: boolean };

async function authRequest<T>(endpoint: string, body?: object): Promise<T> {
  const url = `${getApiBase()}/auth/${endpoint}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  try {
    const response = await fetch(url, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) {
      const status = response.status;
      const message = status === 429 ? "Too many attempts. Try again later."
        : status === 503 ? "Authentication is temporarily unavailable."
        : status === 403 ? "Use your original sign-in method to verify this account."
        : status === 401 ? "Check your sign-in details and try again."
        : status === 422 ? "Check the fields and try again."
        : status === 409 ? "Account identity changed. Please try again."
        : "Authentication could not be completed. Please try again.";
      throw new PathifyError(message, status, status === 401 || status === 403 ? "AUTH" : "SERVER");
    }
    return await response.json() as T;
  } catch (error) {
    if (error instanceof PathifyError) throw error;
    throw new PathifyError("Couldn't reach Pathify. Check your connection and try again.", 0, "NETWORK");
  } finally {
    clearTimeout(timer);
  }
}

async function storeAuthResponse(data: AuthSessionResponse): Promise<AuthSessionResponse> {
  if (typeof data?.access_token !== "string" || !data.access_token
    || typeof data?.user?.id !== "string" || !data.user.id) {
    throw new PathifyError("Sign-in returned an incomplete session.", 0, "AUTH");
  }
  await persistSession(data.access_token, data.user);
  return data;
}

/**
 * Pathify API Client
 * Centralized utility for handling authentication, hike data, and user profiles.
 */
export const api = {
  async listShares(owner: string) {
    const { headers } = await getRequestContext(owner);
    const response = await fetch(getApiBase() + "/hike/shares", { headers, cache: "no-store" });
    if (!response.ok) throw new Error("Could not fetch shared hikes");
    const links = await response.json();
    await assertAuthenticatedOwnerCurrent(owner);
    return links as { share_id: string; title: string; start_time: string; is_live: boolean }[];
  },
  cache: {
    get: async <T>(endpoint: string): Promise<T | null> => {
      const privateEndpoint = isPrivateEndpoint(endpoint);
      const { ownerId, headers } = await getRequestContext();
      const canReadPrivate = Boolean(ownerId && headers.Authorization);
      if (privateEndpoint && !canReadPrivate) return null;
      const cached = await getCachedData<T>(endpoint, privateEndpoint, ownerId);
      await assertPrivateOwnerCurrent(privateEndpoint, ownerId);
      return cached;
    },
  },
  auth: {
    providers: async (): Promise<AuthProviders> => {
      const data = await authRequest<AuthProviders>("providers");
      return { email: data.email === true, registration: data.registration === true, email_verification: data.email_verification === true, google: data.google === true };
    },
    loginWithGoogle: async (id_token: string, nonce?: string): Promise<AuthSessionResponse> =>
      storeAuthResponse(await authRequest<AuthSessionResponse>("login/google", { id_token, ...(nonce ? { nonce } : {}) })),
    loginWithEmail: async (email: string, password: string): Promise<AuthSessionResponse> =>
      storeAuthResponse(await authRequest<AuthSessionResponse>("login/email", { email: email.trim().toLowerCase(), password })),
    registerWithEmail: async (name: string, email: string, password: string): Promise<{ status: "registration_complete"; email_verified: false }> => {
      const result = await authRequest<{ status: "registration_complete"; email_verified: false }>("register/email", {
        name: name.trim(), email: email.trim().toLowerCase(), password,
      });
      if (result?.status !== "registration_complete" || result.email_verified !== false) {
        throw new PathifyError("Registration returned an incomplete response.", 0, "SERVER");
      }
      return result;
    },
    /**
     * Development login for testing purposes.
     * @param email User email to log in as.
     */
    loginDev: async (email: string): Promise<{ access_token: string; user: StoredUser }> => {
      const url = `${getApiBase()}/auth/login/dev`;
      logger.debug("Starting developer login request", { url, email });
      try {
        const response = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email }),
        });
        if (!response.ok) {
          const errBody = await response.text();
          logger.warn("Developer login request failed", { status: response.status, body: errBody });
          throw new PathifyError(`Server Error: ${response.status}`, response.status, "SERVER");
        }
        const data = await response.json();
        if (data?.access_token) {
          await persistSession(data.access_token, data.user);
        }
        return data;
      } catch (err) {
        if (err instanceof PathifyError) throw err;
        logger.error("Developer login network error", err);
        throw new PathifyError(`Connection Failed. Is the server running?`, 0, "NETWORK");
      }
    },
    logout: async () => {
      logger.debug("Clearing local auth session");
      await terminateStoredAccountSession();
    },
    validateSession: async (): Promise<UserProfile> => {
      const user = await api.users.me();
      await persistUser(user);
      return user;
    },
  },

  // Generic Methods
  /**
   * Generic GET request.
   */
  get: async <T>(endpoint: string, expectedOwnerId?: string | null): Promise<{ data: T; fromCache: boolean }> => {
    const url = `${getApiBase()}${endpoint}`;
    logger.debug("GET request", { url });
    const { headers, ownerId } = await getRequestContext(expectedOwnerId);
    const privateEndpoint = isPrivateEndpoint(endpoint);
    const isPrivate = privateEndpoint && Boolean(headers.Authorization) && Boolean(ownerId);
    
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    try {
      const response = await fetch(url, { headers, signal: controller.signal });
      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorType = response.status === 401 || response.status === 403 ? "AUTH" : "SERVER";
        throw new PathifyError(`Failed to fetch ${endpoint}`, response.status, errorType);
      }
      const data = (await response.json()) as T;
      await assertPrivateOwnerCurrent(isPrivate, ownerId);
      if (!privateEndpoint || isPrivate) {
        await setCachedData(endpoint, data, isPrivate, ownerId);
      }
      await assertPrivateOwnerCurrent(isPrivate, ownerId);
      return { data, fromCache: false };
    } catch (err) {
      clearTimeout(timeoutId);
      await assertPrivateOwnerCurrent(isPrivate, ownerId);
      if (err instanceof PathifyError && err.type !== "NETWORK") throw err;
      const cached = privateEndpoint && !isPrivate
        ? null
        : await getCachedData<T>(endpoint, isPrivate, ownerId);
      await assertPrivateOwnerCurrent(isPrivate, ownerId);
      if (cached) {
        return { data: cached, fromCache: true };
      }

      if (err instanceof PathifyError) throw err;
      throw new PathifyError("Offline. Check your connection.", 0, "NETWORK");
    }
  },

  /**
   * Generic POST request.
   * Generic mutations fail closed while offline. Endpoint-specific replay is
   * enabled only after that endpoint has an explicit idempotency protocol.
   */
  post: async <T>(endpoint: string, body: SyncRequestBody, _skipQueue: boolean = false, expectedOwnerId?: string | null): Promise<T> => {
    const url = `${getApiBase()}${endpoint}`;
    logger.debug("POST request", { url });
    const { headers, ownerId } = await getRequestContext(expectedOwnerId);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const text = await response.text();
        logger.warn("POST request failed", { endpoint, status: response.status, body: text });
        throw new PathifyError(`Failed to post to ${endpoint}`, response.status, "SERVER");
      }
      const data = (await response.json()) as T;
      await assertAuthenticatedOwnerCurrent(ownerId);
      return data;
    } catch (err) {
      await assertAuthenticatedOwnerCurrent(ownerId);
      if (err instanceof PathifyError) throw err;
      logger.error("POST network error", { endpoint, error: err });
      throw new PathifyError("Offline. Check your connection.", 0, "NETWORK");
    }
  },

  /**
   * Generic PATCH request.
   * Generic mutations fail closed while offline.
   */
  patch: async <T>(endpoint: string, body: SyncRequestBody, _skipQueue: boolean = false, expectedOwnerId?: string | null): Promise<T> => {
    const url = `${getApiBase()}${endpoint}`;
    logger.debug("PATCH request", { url });
    const { headers, ownerId } = await getRequestContext(expectedOwnerId);
    try {
      const response = await fetch(url, {
        method: "PATCH",
        headers,
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const text = await response.text();
        logger.warn("PATCH request failed", { endpoint, status: response.status, body: text });
        const errorType = response.status === 401 || response.status === 403 ? "AUTH" : "SERVER";
        throw new PathifyError(`Failed to patch ${endpoint}`, response.status, errorType);
      }
      const data = (await response.json()) as T;
      await assertAuthenticatedOwnerCurrent(ownerId);
      return data;
    } catch (err) {
      await assertAuthenticatedOwnerCurrent(ownerId);
      if (err instanceof PathifyError) throw err;
      logger.error("PATCH network error", { endpoint, error: err });
      throw new PathifyError("Offline. Check your connection.", 0, "NETWORK");
    }
  },

  /**
   * Generic PUT request.
   * Generic mutations fail closed while offline.
   */
  put: async <T>(endpoint: string, body: SyncRequestBody, _skipQueue: boolean = false, expectedOwnerId?: string | null): Promise<T> => {
    const url = `${getApiBase()}${endpoint}`;
    logger.debug("PUT request", { url });
    const { headers, ownerId } = await getRequestContext(expectedOwnerId);
    try {
      const response = await fetch(url, {
        method: "PUT",
        headers,
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const text = await response.text();
        logger.warn("PUT request failed", { endpoint, status: response.status, body: text });
        const errorType = response.status === 401 || response.status === 403 ? "AUTH" : "SERVER";
        throw new PathifyError(`Failed to update ${endpoint}`, response.status, errorType);
      }
      const data = (await response.json()) as T;
      await assertAuthenticatedOwnerCurrent(ownerId);
      return data;
    } catch (err) {
      await assertAuthenticatedOwnerCurrent(ownerId);
      if (err instanceof PathifyError) throw err;
      logger.error("PUT network error", { endpoint, error: err });
      throw new PathifyError("Offline. Check your connection.", 0, "NETWORK");
    }
  },

  /**
   * Generic DELETE request.
   * Generic mutations fail closed while offline.
   */
  delete: async <T>(endpoint: string, _skipQueue: boolean = false, expectedOwnerId?: string | null): Promise<T> => {
    const url = `${getApiBase()}${endpoint}`;
    const { headers, ownerId } = await getRequestContext(expectedOwnerId);
    logger.debug("DELETE request", { url });
    try {
      const response = await fetch(url, {
        method: "DELETE",
        headers,
      });
      if (!response.ok) {
        const text = await response.text();
        logger.warn("DELETE request failed", { endpoint, status: response.status, body: text });
        throw new PathifyError(`Failed to delete from ${endpoint}`, response.status, "SERVER");
      }
      const data = (await response.json()) as T;
      await assertAuthenticatedOwnerCurrent(ownerId);
      return data;
    } catch (err) {
      await assertAuthenticatedOwnerCurrent(ownerId);
      if (err instanceof PathifyError) throw err;
      logger.error("DELETE network error", { endpoint, error: err });
      throw new PathifyError("Offline. Check your connection.", 0, "NETWORK");
    }
  },

  hikes: {
    /**
     * Fetch all available hikes.
     */
    deleteCompleted: async (owner: string, id: string) => {
      if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) throw new Error("Invalid recording ID");
      const result = await api.delete<{deleted: boolean}>("/hike/hikes/" + id, true, owner);
      if (result.deleted !== true) throw new Error("Deletion was not confirmed");
      const keys = await AsyncStorage.getAllKeys();
      const prefixes = ["/hike/hikes", "/hike/detail/", "/hike/activity", "/users/stats"]
        .map(endpoint => privateCacheKey(owner, endpoint));
      const stale = keys.filter(key => prefixes.some(prefix => key.startsWith(prefix)));
      if (stale.length) await AsyncStorage.multiRemove(stale);
      await eraseSyncedRecording(owner, id);
    },
    getAll: async (cursor?: string) => {
      const endpoint = cursor ? "/hike/hikes?cursor=" + encodeURIComponent(cursor) : "/hike/hikes";
      const { data } = await api.get<HistoryPage>(endpoint);
      return { ...data, items: data.items.map(historyItem) };
    },
    /**
     * Fetch a single hike by ID.
     */
    get: async (hikeId: string) => {
      if (/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(hikeId)) {
        const { ownerId } = await getRequestContext();
        if (!ownerId) throw new PathifyError("Sign in to view history.", 401, "AUTH");
        const [local] = await deviceHistory(ownerId, hikeId);
        await assertAuthenticatedOwnerCurrent(ownerId);
        if (local?.is_pending) return local;
        try {
          const { data } = await api.get<HistoryEntry>("/hike/hikes/" + hikeId, ownerId);
          return historyItem(data);
        } catch (error) {
          await assertAuthenticatedOwnerCurrent(ownerId);
          if (local && error instanceof PathifyError && error.type === "NETWORK") return local;
          throw error;
        }
      }
      const { data } = await api.get<HikeSummary>(`/hike/detail/${hikeId}`);
      return data;
    },
    /**
     * Create a new recorded hike.
     */
    create: async (hikeData: {
      title: string; 
      start_time: string; 
      path: RoutePoint[];
      terrain_tags?: string[];
      description?: string;
      distance_km?: number;
      duration_minutes?: number;
      elevation_gain_m?: number;
      difficulty?: number;
      is_completed?: boolean;
    }): Promise<HikeSummary> => {
      logger.debug("Creating completed hike");
      return api.post<HikeSummary>("/hike/hikes", hikeData);
    },
    /**
     * Update an existing hike's metadata or path.
     */
    update: async (hikeId: string, updateData: { end_time?: string; path?: RoutePoint[] }): Promise<HikeSummary> => {
      logger.debug("Updating hike", { hikeId });
      return api.put<HikeSummary>(`/hike/hikes/${hikeId}`, updateData);
    },
    /**
     * Fetch hikes planned by the current user.
     */
    getUserPlanned: async () => {
      logger.debug("Fetching planned routes");
      const { data } = await api.get<HikeSummary[]>("/hike/user-planned");
      return data;
    },
    /**
     * Fetch recent activity feed.
     */
    getActivity: async () => {
      logger.debug("Fetching activity feed");
      const { ownerId } = await getRequestContext();
      if (!ownerId) {
        throw new PathifyError("Authentication required to fetch activity.", 401, "AUTH");
      }
      const { data } = await api.get<ActivityFeed>("/hike/activity", ownerId);
      let queue;
      try {
        queue = await listOfflineApiMutations(ownerId);
      } catch (error) {
        await assertAuthenticatedOwnerCurrent(ownerId);
        throw error;
      }
      await assertAuthenticatedOwnerCurrent(ownerId);
      
      // Merge pending items for optimistic UI
      const pendingRecordedHikeCreates = queue.filter(
        (request) => request.method === "POST" && request.endpoint === "/hike/hikes"
      );
      if (pendingRecordedHikeCreates.length > 0) {
        const pendingItems: ActivityItem[] = pendingRecordedHikeCreates.map(req => ({
          id: req.id,
          title: typeof req.body.title === "string" ? req.body.title : "Pending...",
          path: [],
          distance_km: typeof req.body.distance_km === "number" ? req.body.distance_km : 0,
          elevation_gain_m: typeof req.body.elevation_gain_m === "number" ? req.body.elevation_gain_m : 0,
          duration_minutes: typeof req.body.duration_minutes === "number" ? req.body.duration_minutes : 0,
          start_time:
            typeof req.body.start_time === "string"
              ? req.body.start_time
              : new Date(req.timestamp).toISOString(),
          difficulty: typeof req.body.difficulty === "number" ? req.body.difficulty : null,
          terrain_tags: Array.isArray(req.body.terrain_tags)
            ? req.body.terrain_tags.filter((tag): tag is string => typeof tag === "string")
            : [],
          is_pending: true,
        }));
        
        return {
          ...data,
          items: [...pendingItems, ...data.items],
          total_hikes: (data.total_hikes || 0) + pendingItems.length,
          total_miles: (data.total_miles || 0) + pendingItems.reduce((acc, item) => acc + item.distance_km / 1.609344, 0),
          total_elevation: (data.total_elevation || 0) + pendingItems.reduce((acc, item) => acc + item.elevation_gain_m, 0),
        };
      }
      return data;
    },
    /**
     * Save a route planned on the map.
     */
    savePlannedRoute: async (hikeData: SyncRequestBody): Promise<HikeSummary> => {
      logger.debug("Saving planned route");
      return api.post<HikeSummary>("/hike/user-planned", hikeData);
    },
    /**
     * Delete a planned route.
     */
    deletePlannedRoute: async (hikeId: string): Promise<{ deleted: boolean }> => {
      logger.debug("Deleting planned route", { hikeId });
      return api.delete<{ deleted: boolean }>(`/hike/user-planned/${hikeId}`);
    },
    startLiveShare: async (payload: {
      title: string;
      start_time: string;
      planned_route?: RoutePoint[];
      terrain_tags?: string[];
    }): Promise<LiveSessionStartResponse> => {
      logger.debug("Starting live share session");
      return api.post<LiveSessionStartResponse>("/hike/live/start", payload, true) as Promise<LiveSessionStartResponse>;
    },
    updateLiveShare: async (
      shareId: string,
      payload: {
        latest_point?: RoutePoint;
        path?: RoutePoint[];
        distance_km?: number;
        elevation_gain_m?: number;
      }
    ): Promise<{ status: string }> => {
      logger.debug("Updating live share session", { shareId });
      return api.patch<{ status: string }>(`/hike/live/${shareId}`, payload, true) as Promise<{ status: string }>;
    },
    stopLiveShare: async (shareId: string): Promise<{ status: string }> => {
      logger.debug("Stopping live share session", { shareId });
      return api.post<{ status: string }>(`/hike/live/${shareId}/stop`, {}, true) as Promise<{ status: string }>;
    },
    getLiveShare: (id: string) => publicShareRequest<LiveSession>(id, "GET"),
    cheerLiveShare: (id: string) => publicShareRequest<{ status: string; cheer_count: number }>(id, "POST"),
  },

  users: {
    /**
     * Fetch current user's profile.
     */
    me: async (): Promise<UserProfile> => {
      logger.debug("Fetching current user profile");
      const { data } = await api.get<UserProfile>("/users/me");
      return data;
    },
    /** Persist the authenticated owner's presentation-unit preference. */
    updateUnits: async (units: UnitSystem, expectedOwnerId: string): Promise<UserProfile> => {
      logger.debug("Updating current user unit preference");
      const updatedUser = await api.patch<UserProfile>("/users/me", { units }, true, expectedOwnerId);
      if (updatedUser.id !== expectedOwnerId) {
        throw new AccountChangedError();
      }
      if (updatedUser.units !== units) {
        throw new PathifyError("The server returned an invalid unit preference.", 502, "SERVER");
      }
      return updatedUser;
    },
    /**
     * Toggle favorite status for a hike.
     */
    fave: async (hikeId: string): Promise<{ faves?: string[] }> => {
      logger.debug("Toggling favorite hike", { hikeId });
      return api.post<{ faves?: string[] }>(`/users/fave/${hikeId}`, {});
    },
    /**
     * Fetch user's favorite hikes.
     */
    getFaves: async (): Promise<HikeSummary[]> => {
      logger.debug("Fetching favorite hikes");
      const { data } = await api.get<HikeSummary[]>("/users/faves");
      return data;
    },
  },
};

// Public capabilities must never fall back to an authenticated or cached response.
async function publicShareRequest<T>(id: string, method: "GET" | "POST"): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const suffix = method === "POST" ? "/cheer" : "";
    const response = await fetch(getApiBase() + "/hike/live/" + encodeURIComponent(id) + suffix, {
      method, cache: "no-store", referrerPolicy: "no-referrer", credentials: "omit",
      signal: controller.signal,
    });
    if (!response.ok) throw new PathifyError("Share unavailable", response.status, "SERVER");
    return await response.json() as T;
  } finally {
    clearTimeout(timeout);
  }
}
