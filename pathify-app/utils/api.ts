import AsyncStorage from "@react-native-async-storage/async-storage";

const API_BASE = process.env.EXPO_PUBLIC_API_URL || "http://10.0.2.2:8000";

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
      const response = await fetch(`${API_BASE}/auth/login/google`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id_token }),
      });
      if (!response.ok) throw new Error("Login failed");
      const data = await response.json();
      if (data?.access_token) {
        await AsyncStorage.setItem("user_token", data.access_token);
        await AsyncStorage.setItem("user_info", JSON.stringify(data.user));
      }
      return data;
    },
    loginDev: async (email: string) => {
      console.log(`[API] Attempting Dev Login at: ${API_BASE}/auth/login/dev`);
      try {
        const response = await fetch(`${API_BASE}/auth/login/dev`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email }),
        });
        if (!response.ok) {
          const errBody = await response.text();
          console.error(`[API] Dev login failed: ${errBody}`);
          throw new Error(`Server Error: ${response.status}`);
        }
        const data = await response.json();
        if (data?.access_token) {
          await AsyncStorage.setItem("user_token", data.access_token);
          await AsyncStorage.setItem("user_info", JSON.stringify(data.user));
        }
        return data;
      } catch (err) {
        console.error(`[API] Fetch Error:`, err);
        throw new Error(`Connection Failed. Is the server at ${API_BASE} running?`);
      }
    },
    logout: async () => {
      await AsyncStorage.removeItem("user_token");
      await AsyncStorage.removeItem("user_info");
    },
  },

  // Generic Methods
  get: async (endpoint: string) => {
    const headers = await getHeaders();
    const response = await fetch(`${API_BASE}${endpoint}`, { headers });
    if (!response.ok) throw new Error(`GET ${endpoint} failed`);
    return response.json();
  },

  post: async (endpoint: string, body: any) => {
    const headers = await getHeaders();
    const response = await fetch(`${API_BASE}${endpoint}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`POST ${endpoint} failed`);
    return response.json();
  },

  patch: async (endpoint: string, body: any) => {
    const headers = await getHeaders();
    const response = await fetch(`${API_BASE}${endpoint}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`PATCH ${endpoint} failed`);
    return response.json();
  },

  hikes: {
    getAll: async () => {
      const headers = await getHeaders();
      const response = await fetch(`${API_BASE}/hike/hikes`, { headers });
      if (!response.ok) throw new Error("Failed to fetch hikes");
      return response.json();
    },
    create: async (hikeData: { title: string; start_time: string; path: any[]; terrain_tags?: string[] }) => {
      const headers = await getHeaders();
      const response = await fetch(`${API_BASE}/hike/hikes`, {
        method: "POST",
        headers,
        body: JSON.stringify(hikeData),
      });
      if (!response.ok) throw new Error("Failed to save hike to cloud");
      return response.json();
    },
    update: async (hikeId: string, updateData: { end_time?: string; path?: any[]; is_live?: boolean }) => {
      const headers = await getHeaders();
      const response = await fetch(`${API_BASE}/hike/hikes/${hikeId}`, {
        method: "PUT",
        headers,
        body: JSON.stringify(updateData),
      });
      if (!response.ok) throw new Error("Failed to update hike in cloud");
      return response.json();
    },
    getUserPlanned: async () => api.get("/hike/user-planned"),
    getActivity: async () => api.get("/hike/activity"),
  },

  users: {
    me: async () => api.get("/users/me"),
    fave: async (hikeId: string) => api.post(`/users/fave/${hikeId}`, {}),
    getFaves: async () => api.get("/users/faves"),
  },
};
