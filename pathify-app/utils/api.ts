import AsyncStorage from "@react-native-async-storage/async-storage";
import { syncManager } from "./syncManager";
import { kmToMiles } from "./geo";

/**
 * Custom error class for Pathify API errors.
 */
export class PathifyError extends Error {
  constructor(
    public message: string,
    public status?: number,
    public type: "NETWORK" | "AUTH" | "SERVER" | "UNKNOWN" = "UNKNOWN"
  ) {
    super(message);
    this.name = "PathifyError";
  }
}

const API_BASE = process.env.EXPO_PUBLIC_API_URL || "http://10.0.2.2:8000";
console.log(`[API] Initialized with BASE_URL: ${API_BASE}`);

/**
 * Retrieves authentication headers from AsyncStorage.
 * @returns Headers object with Content-Type and Authorization token if available.
 */
const getHeaders = async () => {
  const token = await AsyncStorage.getItem("user_token");
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
};

const CACHE_PREFIX = "pathify_cache_";
const CACHE_TTL = 1000 * 60 * 60 * 24; // 24 hours

const getCachedData = async (endpoint: string) => {
  try {
    const cached = await AsyncStorage.getItem(`${CACHE_PREFIX}${endpoint}`);
    if (!cached) return null;
    const { data, timestamp } = JSON.parse(cached);
    if (Date.now() - timestamp > CACHE_TTL) {
      // Stale but maybe better than nothing if truly offline
      console.log(`[API] Cache stale for ${endpoint}`);
    }
    return data;
  } catch (e) {
    return null;
  }
};

const setCachedData = async (endpoint: string, data: any) => {
  try {
    await AsyncStorage.setItem(
      `${CACHE_PREFIX}${endpoint}`,
      JSON.stringify({ data, timestamp: Date.now() })
    );
  } catch (e) {
    console.error(`[API] Error caching ${endpoint}:`, e);
  }
};

/**
 * Pathify API Client
 * Centralized utility for handling authentication, hike data, and user profiles.
 */
export const api = {
  auth: {
    loginWithGoogle: async (id_token: string) => {
      const url = `${API_BASE}/auth/login/google`;
      console.log(`[API] LOGIN GOOGLE: ${url}`);
      try {
        const response = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id_token }),
        });
        if (!response.ok) {
          const text = await response.text();
          console.error(`[API] LOGIN GOOGLE Error ${response.status}: ${text}`);
          throw new Error("Login failed");
        }
        const data = await response.json();
        if (data?.access_token) {
          await AsyncStorage.setItem("user_token", data.access_token);
          await AsyncStorage.setItem("user_info", JSON.stringify(data.user));
        }
        return data;
      } catch (err) {
        console.error(`[API] LOGIN GOOGLE Network Error:`, err);
        throw err;
      }
    },
    /**
     * Development login for testing purposes.
     * @param email User email to log in as.
     */
    loginDev: async (email: string) => {
      const url = `${API_BASE}/auth/login/dev`;
      console.log(`[API] LOGIN DEV: ${url} for ${email}`);
      try {
        const response = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email }),
        });
        if (!response.ok) {
          const errBody = await response.text();
          console.error(`[API] LOGIN DEV Error ${response.status}: ${errBody}`);
          throw new PathifyError(`Server Error: ${response.status}`, response.status, "SERVER");
        }
        const data = await response.json();
        if (data?.access_token) {
          await AsyncStorage.setItem("user_token", data.access_token);
          await AsyncStorage.setItem("user_info", JSON.stringify(data.user));
        }
        return data;
      } catch (err) {
        if (err instanceof PathifyError) throw err;
        console.error(`[API] LOGIN DEV Network Error:`, err);
        throw new PathifyError(`Connection Failed. Is the server running?`, 0, "NETWORK");
      }
    },
    logout: async () => {
      console.log("[API] LOGOUT");
      await AsyncStorage.removeItem("user_token");
      await AsyncStorage.removeItem("user_info");
    },
  },

  // Generic Methods
  /**
   * Generic GET request.
   */
  get: async (endpoint: string) => {
    const url = `${API_BASE}${endpoint}`;
    console.log(`[API] GET: ${url}`);
    const headers = await getHeaders();
    
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    try {
      const response = await fetch(url, { headers, signal: controller.signal });
      clearTimeout(timeoutId);

      if (!response.ok) {
        const text = await response.text();
        throw new PathifyError(`Failed to fetch ${endpoint}`, response.status, "SERVER");
      }
      const data = await response.json();
      await setCachedData(endpoint, data);
      return { data, fromCache: false };
    } catch (err) {
      clearTimeout(timeoutId);
      const cached = await getCachedData(endpoint);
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
  post: async (endpoint: string, body: any, skipQueue: boolean = false) => {
    const url = `${API_BASE}${endpoint}`;
    console.log(`[API] POST: ${url}`);
    const headers = await getHeaders();
    try {
      const response = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const text = await response.text();
        console.error(`[API] POST ${endpoint} Error ${response.status}: ${text}`);
        throw new PathifyError(`Failed to post to ${endpoint}`, response.status, "SERVER");
      }
      return response.json();
    } catch (err) {
      if (!skipQueue && (err instanceof PathifyError && err.type === "NETWORK" || !(err instanceof PathifyError))) {
        await syncManager.queueRequest(endpoint, "POST", body);
        console.warn(`[API] POST to ${endpoint} failed, queued for later.`);
        return { queued: true };
      }
      if (err instanceof PathifyError) throw err;
      console.error(`[API] POST ${endpoint} Network Error:`, err);
      throw new PathifyError("Offline. Check your connection.", 0, "NETWORK");
    }
  },

  /**
   * Generic PATCH request.
   * @param skipQueue If true, will not queue for offline sync on failure.
   */
  patch: async (endpoint: string, body: any, skipQueue: boolean = false) => {
    const url = `${API_BASE}${endpoint}`;
    console.log(`[API] PATCH: ${url}`);
    const headers = await getHeaders();
    try {
      const response = await fetch(url, {
        method: "PATCH",
        headers,
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const text = await response.text();
        console.error(`[API] PATCH ${endpoint} Error ${response.status}: ${text}`);
        throw new PathifyError(`Failed to patch ${endpoint}`, response.status, "SERVER");
      }
      return response.json();
    } catch (err) {
      if (!skipQueue && (err instanceof PathifyError && err.type === "NETWORK" || !(err instanceof PathifyError))) {
        await syncManager.queueRequest(endpoint, "PATCH", body);
        console.warn(`[API] PATCH to ${endpoint} failed, queued for later.`);
        return { queued: true };
      }
      if (err instanceof PathifyError) throw err;
      console.error(`[API] PATCH ${endpoint} Network Error:`, err);
      throw new PathifyError("Offline. Check your connection.", 0, "NETWORK");
    }
  },

  /**
   * Generic DELETE request.
   * @param skipQueue If true, will not queue for offline sync on failure.
   */
  delete: async (endpoint: string, skipQueue: boolean = false) => {
    const url = `${API_BASE}${endpoint}`;
    const headers = await getHeaders();
    console.log(`[API] DELETE: ${url}`);
    try {
      const response = await fetch(url, {
        method: "DELETE",
        headers,
      });
      if (!response.ok) {
        const text = await response.text();
        console.error(`[API] DELETE ${endpoint} Error ${response.status}: ${text}`);
        throw new PathifyError(`Failed to delete from ${endpoint}`, response.status, "SERVER");
      }
      return response.json();
    } catch (err) {
      if (!skipQueue && (err instanceof PathifyError && err.type === "NETWORK" || !(err instanceof PathifyError))) {
        await syncManager.queueRequest(endpoint, "DELETE", {});
        console.warn(`[API] DELETE to ${endpoint} failed, queued for later.`);
        return { queued: true };
      }
      if (err instanceof PathifyError) throw err;
      console.error(`[API] DELETE ${endpoint} Network Error:`, err);
      throw new PathifyError("Offline. Check your connection.", 0, "NETWORK");
    }
  },

  hikes: {
    /**
     * Fetch all available hikes.
     */
    getAll: async () => {
      console.log("[API] HIKES.GET_ALL");
      const { data } = await api.get("/hike/hikes");
      return data;
    },
    /**
     * Fetch a single hike by ID.
     */
    get: async (hikeId: string) => {
      console.log(`[API] HIKES.GET: ${hikeId}`);
      const { data } = await api.get(`/hike/detail/${hikeId}`);
      return data;
    },
    /**
     * Create a new recorded hike.
     */
    create: async (hikeData: { 
      title: string; 
      start_time: string; 
      path: any[]; 
      terrain_tags?: string[];
      description?: string;
      distance_km?: number;
      duration_minutes?: number;
      elevation_gain_m?: number;
      difficulty?: number;
      is_completed?: boolean;
    }) => {
      console.log("[API] HIKES.CREATE");
      return api.post("/hike/hikes", hikeData);
    },
    /**
     * Update an existing hike's metadata or path.
     */
    update: async (hikeId: string, updateData: { end_time?: string; path?: any[]; is_live?: boolean }) => {
      const url = `${API_BASE}/hike/hikes/${hikeId}`;
      console.log(`[API] HIKES.UPDATE: ${url}`);
      const headers = await getHeaders();
      try {
        const response = await fetch(url, {
          method: "PUT",
          headers,
          body: JSON.stringify(updateData),
        });
        if (!response.ok) {
          const text = await response.text();
          console.error(`[API] HIKES.UPDATE Error ${response.status}: ${text}`);
          throw new PathifyError("Failed to update hike in cloud", response.status, "SERVER");
        }
        return response.json();
      } catch (err) {
        if (err instanceof PathifyError) throw err;
        console.error(`[API] HIKES.UPDATE Network Error:`, err);
        throw new PathifyError("Offline. Check your connection.", 0, "NETWORK");
      }
    },
    /**
     * Fetch hikes planned by the current user.
     */
    getUserPlanned: async () => {
      console.log("[API] HIKES.GET_USER_PLANNED");
      const { data } = await api.get("/hike/user-planned");
      return data;
    },
    /**
     * Fetch recent activity feed.
     */
    getActivity: async () => {
      console.log("[API] HIKES.GET_ACTIVITY");
      const { data } = await api.get("/hike/activity");
      const queue = await syncManager.getQueue();
      
      // Merge pending items for optimistic UI
      if (queue.length > 0) {
        const pendingItems = queue.map(req => ({
          id: req.id,
          title: req.body.title || "Pending...",
          distance_km: req.body.distance_km || 0,
          elevation_gain_m: req.body.elevation_gain_m || 0,
          duration_minutes: req.body.duration_minutes || 0,
          start_time: req.body.start_time || new Date(req.timestamp).toISOString(),
          difficulty: req.body.difficulty || 3,
          terrain_tags: req.body.terrain_tags || [],
          is_pending: true
        }));
        
        return {
          ...data,
          items: [...pendingItems, ...data.items],
          total_hikes: (data.total_hikes || 0) + pendingItems.length,
          total_miles: (data.total_miles || 0) + pendingItems.reduce((acc, item) => acc + kmToMiles(item.distance_km), 0),
          total_elevation: (data.total_elevation || 0) + pendingItems.reduce((acc, item) => acc + item.elevation_gain_m, 0),
        };
      }
      return data;
    },
    /**
     * Save a route planned on the map.
     */
    savePlannedRoute: async (hikeData: any) => {
      console.log("[API] HIKES.SAVE_PLANNED");
      return api.post("/hike/user-planned", hikeData);
    },
    /**
     * Delete a planned route.
     */
    deletePlannedRoute: async (hikeId: string) => {
      console.log(`[API] HIKES.DELETE_PLANNED: ${hikeId}`);
      return api.delete(`/hike/user-planned/${hikeId}`);
    },
  },

  users: {
    /**
     * Fetch current user's profile.
     */
    me: async () => {
      console.log("[API] USERS.ME");
      const { data } = await api.get("/users/me");
      return data;
    },
    /**
     * Toggle favorite status for a hike.
     */
    fave: async (hikeId: string) => {
      console.log(`[API] USERS.FAVE: ${hikeId}`);
      return api.post(`/users/fave/${hikeId}`, {});
    },
    /**
     * Fetch user's favorite hikes.
     */
    getFaves: async () => {
      console.log("[API] USERS.GET_FAVES");
      const { data } = await api.get("/users/faves");
      return data;
    },
  },
};
