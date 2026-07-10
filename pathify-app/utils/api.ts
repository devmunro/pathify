import AsyncStorage from "@react-native-async-storage/async-storage";
import { syncManager } from "./syncManager";
import { logger } from "./logger";
import {
  clearStoredSession,
  getStoredToken,
  PRIVATE_CACHE_KEY_PREFIX,
  persistSession,
  persistUser,
} from "./authStorage";
import type {
  ActivityFeed,
  ActivityItem,
  HikeSummary,
  LiveSession,
  LiveSessionStartResponse,
  QueuedMutationResult,
  RoutePoint,
  StoredUser,
  UserProfile,
} from "@/types/domain";
import type { SyncRequestBody } from "./syncManager";

/**
 * Custom error class for Pathify API errors.
 */
export class PathifyError extends Error {
  constructor(
    public message: string,
    public status?: number,
    public type: "NETWORK" | "AUTH" | "SERVER" | "CONFIG" | "UNKNOWN" = "UNKNOWN"
  ) {
    super(message);
    this.name = "PathifyError";
  }
}

const API_BASE = process.env.EXPO_PUBLIC_API_URL?.trim() || (__DEV__ ? "http://10.0.2.2:8000" : "");
export const PUBLIC_SHARE_BASE_URL =
  process.env.EXPO_PUBLIC_SHARE_BASE_URL?.trim().replace(/\/$/, "") || "";
logger.info("API client initialized", { baseUrl: API_BASE || "missing" });

const getApiBase = () => {
  if (!API_BASE) {
    throw new PathifyError(
      "The app is missing a production API URL. Please rebuild with a valid backend configuration.",
      0,
      "CONFIG"
    );
  }

  return API_BASE;
};

/**
 * Retrieves authentication headers from secure storage.
 * @returns Headers object with Content-Type and Authorization token if available.
 */
const getHeaders = async () => {
  const token = await getStoredToken();
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
};

const PUBLIC_CACHE_PREFIX = "pathify_cache_";
const CACHE_TTL = 1000 * 60 * 60 * 24; // 24 hours
const PRIVATE_CACHE_TTL = 1000 * 60 * 15; // 15 minutes

const getCacheKey = (endpoint: string, isPrivate: boolean) =>
  `${isPrivate ? PRIVATE_CACHE_KEY_PREFIX : PUBLIC_CACHE_PREFIX}${endpoint}`;

const isPrivateEndpoint = (endpoint: string) =>
  endpoint.startsWith("/users/") ||
  endpoint.startsWith("/hike/hikes") ||
  endpoint.startsWith("/hike/detail/") ||
  endpoint.startsWith("/hike/user-planned") ||
  endpoint.startsWith("/hike/activity");

const getCachedData = async <T>(endpoint: string, isPrivate: boolean): Promise<T | null> => {
  try {
    const cached = await AsyncStorage.getItem(getCacheKey(endpoint, isPrivate));
    if (!cached) return null;
    const { data, timestamp } = JSON.parse(cached);
    const ttl = isPrivate ? PRIVATE_CACHE_TTL : CACHE_TTL;
    if (Date.now() - timestamp > ttl) {
      // Stale but maybe better than nothing if truly offline
      logger.debug("Using stale cache entry", { endpoint });
    }
    return data as T;
  } catch (e) {
    return null;
  }
};

const setCachedData = async <T>(endpoint: string, data: T, isPrivate: boolean) => {
  try {
    await AsyncStorage.setItem(
      getCacheKey(endpoint, isPrivate),
      JSON.stringify({ data, timestamp: Date.now() })
    );
  } catch (e) {
    logger.warn("Failed to cache API response", { endpoint, error: e });
  }
};

/**
 * Pathify API Client
 * Centralized utility for handling authentication, hike data, and user profiles.
 */
export const api = {
  cache: {
    get: async <T>(endpoint: string): Promise<T | null> =>
      getCachedData<T>(endpoint, isPrivateEndpoint(endpoint)),
  },
  auth: {
    loginWithGoogle: async (id_token: string): Promise<{ access_token: string; user: StoredUser }> => {
      const url = `${getApiBase()}/auth/login/google`;
      logger.debug("Starting Google login request", { url });
      try {
        const response = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id_token }),
        });
        if (!response.ok) {
          const text = await response.text();
          logger.warn("Google login request failed", { status: response.status, body: text });
          throw new Error("Login failed");
        }
        const data = await response.json();
        if (data?.access_token) {
          await persistSession(data.access_token, data.user);
        }
        return data;
      } catch (err) {
        logger.error("Google login network error", err);
        throw err;
      }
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
      await clearStoredSession();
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
  get: async <T>(endpoint: string): Promise<{ data: T; fromCache: boolean }> => {
    const url = `${getApiBase()}${endpoint}`;
    logger.debug("GET request", { url });
    const headers = await getHeaders();
    const isPrivate = Boolean(headers.Authorization) && isPrivateEndpoint(endpoint);
    
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    try {
      const response = await fetch(url, { headers, signal: controller.signal });
      clearTimeout(timeoutId);

      if (!response.ok) {
        const text = await response.text();
        const errorType = response.status === 401 || response.status === 403 ? "AUTH" : "SERVER";
        throw new PathifyError(`Failed to fetch ${endpoint}`, response.status, errorType);
      }
      const data = (await response.json()) as T;
      await setCachedData(endpoint, data, isPrivate);
      return { data, fromCache: false };
    } catch (err) {
      clearTimeout(timeoutId);
      const cached = await getCachedData<T>(endpoint, isPrivate);
      if (cached) {
        return { data: cached, fromCache: true };
      }

      if (err instanceof PathifyError) throw err;
      throw new PathifyError("Offline. Check your connection.", 0, "NETWORK");
    }
  },

  /**
   * Generic POST request.
   * @param skipQueue If true, will not queue for offline sync on failure.
   */
  post: async <T>(endpoint: string, body: SyncRequestBody, skipQueue: boolean = false): Promise<T | QueuedMutationResult> => {
    const url = `${getApiBase()}${endpoint}`;
    logger.debug("POST request", { url });
    const headers = await getHeaders();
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
      return (await response.json()) as T;
    } catch (err) {
      if (!skipQueue && ((err instanceof PathifyError && err.type === "NETWORK") || !(err instanceof PathifyError))) {
        await syncManager.queueRequest(endpoint, "POST", body);
        logger.warn("POST request queued for later sync", { endpoint });
        return { queued: true };
      }
      if (err instanceof PathifyError) throw err;
      logger.error("POST network error", { endpoint, error: err });
      throw new PathifyError("Offline. Check your connection.", 0, "NETWORK");
    }
  },

  /**
   * Generic PATCH request.
   * @param skipQueue If true, will not queue for offline sync on failure.
   */
  patch: async <T>(endpoint: string, body: SyncRequestBody, skipQueue: boolean = false): Promise<T | QueuedMutationResult> => {
    const url = `${getApiBase()}${endpoint}`;
    logger.debug("PATCH request", { url });
    const headers = await getHeaders();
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
      return (await response.json()) as T;
    } catch (err) {
      if (!skipQueue && ((err instanceof PathifyError && err.type === "NETWORK") || !(err instanceof PathifyError))) {
        await syncManager.queueRequest(endpoint, "PATCH", body);
        logger.warn("PATCH request queued for later sync", { endpoint });
        return { queued: true };
      }
      if (err instanceof PathifyError) throw err;
      logger.error("PATCH network error", { endpoint, error: err });
      throw new PathifyError("Offline. Check your connection.", 0, "NETWORK");
    }
  },

  /**
   * Generic PUT request.
   * @param skipQueue If true, will not queue for offline sync on failure.
   */
  put: async <T>(endpoint: string, body: SyncRequestBody, skipQueue: boolean = false): Promise<T | QueuedMutationResult> => {
    const url = `${getApiBase()}${endpoint}`;
    logger.debug("PUT request", { url });
    const headers = await getHeaders();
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
      return (await response.json()) as T;
    } catch (err) {
      if (!skipQueue && ((err instanceof PathifyError && err.type === "NETWORK") || !(err instanceof PathifyError))) {
        await syncManager.queueRequest(endpoint, "PUT", body);
        logger.warn("PUT request queued for later sync", { endpoint });
        return { queued: true };
      }
      if (err instanceof PathifyError) throw err;
      logger.error("PUT network error", { endpoint, error: err });
      throw new PathifyError("Offline. Check your connection.", 0, "NETWORK");
    }
  },

  /**
   * Generic DELETE request.
   * @param skipQueue If true, will not queue for offline sync on failure.
   */
  delete: async <T>(endpoint: string, skipQueue: boolean = false): Promise<T | QueuedMutationResult> => {
    const url = `${getApiBase()}${endpoint}`;
    const headers = await getHeaders();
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
      return (await response.json()) as T;
    } catch (err) {
      if (!skipQueue && ((err instanceof PathifyError && err.type === "NETWORK") || !(err instanceof PathifyError))) {
        await syncManager.queueRequest(endpoint, "DELETE", {});
        logger.warn("DELETE request queued for later sync", { endpoint });
        return { queued: true };
      }
      if (err instanceof PathifyError) throw err;
      logger.error("DELETE network error", { endpoint, error: err });
      throw new PathifyError("Offline. Check your connection.", 0, "NETWORK");
    }
  },

  hikes: {
    /**
     * Fetch all available hikes.
     */
    getAll: async () => {
      logger.debug("Fetching all hikes");
      const { data } = await api.get<HikeSummary[]>("/hike/hikes");
      return data;
    },
    /**
     * Fetch a single hike by ID.
     */
    get: async (hikeId: string) => {
      logger.debug("Fetching hike detail", { hikeId });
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
    }): Promise<HikeSummary | QueuedMutationResult> => {
      logger.debug("Creating completed hike");
      return api.post<HikeSummary>("/hike/hikes", hikeData);
    },
    /**
     * Update an existing hike's metadata or path.
     */
    update: async (hikeId: string, updateData: { end_time?: string; path?: RoutePoint[]; is_live?: boolean }): Promise<HikeSummary | QueuedMutationResult> => {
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
      const { data } = await api.get<ActivityFeed>("/hike/activity");
      const queue = await syncManager.getQueue();
      
      // Merge pending items for optimistic UI
      if (queue.length > 0) {
        const pendingItems: ActivityItem[] = queue.map(req => ({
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
          difficulty: typeof req.body.difficulty === "number" ? req.body.difficulty : 3,
          terrain_tags: Array.isArray(req.body.terrain_tags)
            ? req.body.terrain_tags.filter((tag): tag is string => typeof tag === "string")
            : [],
          is_pending: true,
        }));
        
        return {
          ...data,
          items: [...pendingItems, ...data.items],
          total_hikes: (data.total_hikes || 0) + pendingItems.length,
          total_miles: (data.total_miles || 0) + pendingItems.reduce((acc, item) => acc + item.distance_km, 0),
          total_elevation: (data.total_elevation || 0) + pendingItems.reduce((acc, item) => acc + item.elevation_gain_m, 0),
        };
      }
      return data;
    },
    /**
     * Save a route planned on the map.
     */
    savePlannedRoute: async (hikeData: SyncRequestBody): Promise<HikeSummary | QueuedMutationResult> => {
      logger.debug("Saving planned route");
      return api.post<HikeSummary>("/hike/user-planned", hikeData);
    },
    /**
     * Delete a planned route.
     */
    deletePlannedRoute: async (hikeId: string): Promise<{ deleted: boolean } | QueuedMutationResult> => {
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
        planned_route?: RoutePoint[];
        distance_km?: number;
        elevation_gain_m?: number;
        is_live?: boolean;
      }
    ): Promise<{ status: string }> => {
      logger.debug("Updating live share session", { shareId });
      return api.patch<{ status: string }>(`/hike/live/${shareId}`, payload, true) as Promise<{ status: string }>;
    },
    stopLiveShare: async (shareId: string): Promise<{ status: string }> => {
      logger.debug("Stopping live share session", { shareId });
      return api.post<{ status: string }>(`/hike/live/${shareId}/stop`, {}, true) as Promise<{ status: string }>;
    },
    getLiveShare: async (shareId: string): Promise<LiveSession> => {
      logger.debug("Fetching live share session", { shareId });
      const { data } = await api.get<LiveSession>(`/hike/live/${shareId}`);
      return data;
    },
    cheerLiveShare: async (shareId: string): Promise<{ status: string; cheer_count: number }> => {
      logger.debug("Sending live cheer", { shareId });
      return api.post<{ status: string; cheer_count: number }>(`/hike/live/${shareId}/cheer`, {}, true) as Promise<{
        status: string;
        cheer_count: number;
      }>;
    },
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
    /**
     * Toggle favorite status for a hike.
     */
    fave: async (hikeId: string): Promise<{ faves?: string[] } | QueuedMutationResult> => {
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
