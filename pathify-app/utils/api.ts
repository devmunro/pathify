import AsyncStorage from "@react-native-async-storage/async-storage";

const API_BASE = process.env.EXPO_PUBLIC_API_URL || "http://10.0.2.2:8000";
console.log(`[API] Initialized with BASE_URL: ${API_BASE}`);

const getHeaders = async () => {
  const token = await AsyncStorage.getItem("user_token");
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
};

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
          throw new Error(`Server Error: ${response.status}`);
        }
        const data = await response.json();
        if (data?.access_token) {
          await AsyncStorage.setItem("user_token", data.access_token);
          await AsyncStorage.setItem("user_info", JSON.stringify(data.user));
        }
        return data;
      } catch (err) {
        console.error(`[API] LOGIN DEV Network Error:`, err);
        throw new Error(`Connection Failed. Is the server at ${API_BASE} running?`);
      }
    },
    logout: async () => {
      console.log("[API] LOGOUT");
      await AsyncStorage.removeItem("user_token");
      await AsyncStorage.removeItem("user_info");
    },
  },

  // Generic Methods
  get: async (endpoint: string) => {
    const url = `${API_BASE}${endpoint}`;
    console.log(`[API] GET: ${url}`);
    const headers = await getHeaders();
    try {
      const response = await fetch(url, { headers });
      if (!response.ok) {
        const text = await response.text();
        console.error(`[API] GET ${endpoint} Error ${response.status}: ${text}`);
        throw new Error(`GET ${endpoint} failed`);
      }
      return response.json();
    } catch (err) {
      console.error(`[API] GET ${endpoint} Network Error:`, err);
      throw err;
    }
  },

  post: async (endpoint: string, body: any) => {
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
        throw new Error(`POST ${endpoint} failed`);
      }
      return response.json();
    } catch (err) {
      console.error(`[API] POST ${endpoint} Network Error:`, err);
      throw err;
    }
  },

  patch: async (endpoint: string, body: any) => {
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
        throw new Error(`PATCH ${endpoint} failed`);
      }
      return response.json();
    } catch (err) {
      console.error(`[API] PATCH ${endpoint} Network Error:`, err);
      throw err;
    }
  },

  hikes: {
    getAll: async () => {
      console.log("[API] HIKES.GET_ALL");
      return api.get("/hike/hikes");
    },
    create: async (hikeData: { title: string; start_time: string; path: any[]; terrain_tags?: string[] }) => {
      console.log("[API] HIKES.CREATE");
      return api.post("/hike/hikes", hikeData);
    },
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
          throw new Error("Failed to update hike in cloud");
        }
        return response.json();
      } catch (err) {
        console.error(`[API] HIKES.UPDATE Network Error:`, err);
        throw err;
      }
    },
    getUserPlanned: async () => {
      console.log("[API] HIKES.GET_USER_PLANNED");
      return api.get("/hike/user-planned");
    },
    getActivity: async () => {
      console.log("[API] HIKES.GET_ACTIVITY");
      return api.get("/hike/activity");
    },
    savePlannedRoute: async (hikeData: any) => {
      console.log("[API] HIKES.SAVE_PLANNED");
      return api.post("/hike/user-planned", hikeData);
    },
  },

  users: {
    me: async () => {
      console.log("[API] USERS.ME");
      return api.get("/users/me");
    },
    fave: async (hikeId: string) => {
      console.log(`[API] USERS.FAVE: ${hikeId}`);
      return api.post(`/users/fave/${hikeId}`, {});
    },
    getFaves: async () => {
      console.log("[API] USERS.GET_FAVES");
      return api.get("/users/faves");
    },
  },
};
