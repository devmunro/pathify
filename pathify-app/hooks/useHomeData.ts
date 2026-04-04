import { useState, useCallback, useRef, useEffect } from "react";
import * as Location from "expo-location";
import * as Haptics from "expo-haptics";
import { api, PathifyError } from "../utils/api";
import { useToast } from "../components/ToastProvider";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { HikeSummary, UserCoordinates, UserProfile } from "@/types/domain";

/**
 * Hook for managing and fetching data displayed on the Home screen.
 * Handles user profile, featured hikes, nearby hikes, and location permissions.
 */
export function useHomeData() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [featuredHike, setFeaturedHike] = useState<HikeSummary | null>(null);
  const [nearbyHikes, setNearbyHikes] = useState<HikeSummary[]>([]);
  const lastFetchRef = useRef<number>(0);
  const lastLocationRef = useRef<{ lat: number; lng: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<PathifyError | null>(null);
  const [locationPermitted, setLocationPermitted] = useState(false);
  const [userCoords, setUserCoords] = useState<UserCoordinates | null>(null);
  const [isStale, setIsStale] = useState(false);
  const { showToast } = useToast();

  /**
   * Requests foreground location permissions and retrieves current coordinates.
   */
  const requestLocationPermission = async () => {
    try {
      let { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        console.log('Permission to access location was denied');
        setLocationPermitted(false);
        return null;
      }
      setLocationPermitted(true);
      let location = await Location.getCurrentPositionAsync({});
      return location.coords;
    } catch (error) {
      console.error("Location error:", error);
      return null;
    }
  };

  /**
   * Loads initial user data and cached content from local storage for instant UI.
   */
  const loadInitialData = useCallback(async () => {
    try {
      const CACHE_PREFIX = "pathify_cache_";
      
      // 1. Load User Info
      const cachedUser = await AsyncStorage.getItem("user_info");
      if (cachedUser) setUser(JSON.parse(cachedUser) as UserProfile);

      // 2. Load Cached Featured Hike
      const cachedFeatured = await AsyncStorage.getItem(`${CACHE_PREFIX}/editor/featured`);
      if (cachedFeatured) {
        const { data } = JSON.parse(cachedFeatured);
        if (data && data.length > 0) setFeaturedHike(data[0]);
      }

      // 3. Load Cached Nearby Hikes (Try to find any cached nearby results)
      const allKeys = await AsyncStorage.getAllKeys();
      const nearbyKey = allKeys.find(k => k.startsWith(`${CACHE_PREFIX}/editor/nearby`));
      if (nearbyKey) {
        const cachedNearby = await AsyncStorage.getItem(nearbyKey);
        if (cachedNearby) {
          const { data } = JSON.parse(cachedNearby);
          if (data) setNearbyHikes(data as HikeSummary[]);
        }
      }
    } catch (e) {
      console.warn("[useHomeData] Error loading initial cache:", e);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadData = useCallback(async (isManualRefresh = false) => {
    try {
      if (isManualRefresh) setRefreshing(true);
      setError(null);
      
      // 1. Independent Fetch: User Profile
      try {
        const userProfile = await api.users.me();
        if (userProfile) setUser(userProfile);
      } catch (err) {
        console.warn("[useHomeData] Profile fetch failed:", err);
      }

      // 2. Independent Fetch: Featured Hikes
      try {
        const { data: featured, fromCache: featuredStale } = await api.get<HikeSummary[]>("/editor/featured");
        if (featured && featured.length > 0) {
          setFeaturedHike(featured[0]);
        }
        if (featuredStale) setIsStale(true);
      } catch (err) {
        console.warn("[useHomeData] Featured fetch failed:", err);
      }

      // 3. Independent Fetch: Location & Nearby
      try {
        const coords = await requestLocationPermission();
        if (coords) {
          setUserCoords(coords);
          const { data: nearby, fromCache: nearbyStale } = await api.get<HikeSummary[]>(
            `/editor/nearby?lat=${coords.latitude}&lng=${coords.longitude}&radius_km=100`
          );
          if (nearby) setNearbyHikes(nearby);
          if (nearbyStale) setIsStale(true);
        }
      } catch (err) {
        console.warn("[useHomeData] Nearby/Location fetch failed:", err);
      }

      lastFetchRef.current = Date.now();
    } catch (err) {
      console.error("Critical error in loadData:", err);
      // Only set error if we have NO data at all
      if (!user && !featuredHike) {
        setError(err instanceof PathifyError ? err : new PathifyError("Offline. No cached data available.", 0, "NETWORK"));
      } else {
        showToast("Offline mode. Using cached data.", "error");
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [featuredHike, showToast, user]);

  useEffect(() => {
     loadInitialData();
     loadData();
  }, [loadInitialData, loadData]);

  const toggleFave = async (hikeId: string) => {
    try {
      const result = await api.users.fave(hikeId);
      if ("queued" in result && result.queued) {
        showToast("Favorite update queued", "info");
        return;
      }

      if (!user) {
        showToast("Favorite updated", "success");
        return;
      }

      // Update local state to reflect fave
      const updatedUser = { ...user };
      const faves = updatedUser.faved_hike_ids || [];
      if (faves.includes(hikeId)) {
        updatedUser.faved_hike_ids = faves.filter((id: string) => id !== hikeId);
      } else {
        updatedUser.faved_hike_ids = [...faves, hikeId];
      }
      setUser(updatedUser);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      showToast(faves.includes(hikeId) ? "Removed from favorites" : "Added to favorites", "success");
    } catch (e) {
      console.error("Failed to toggle fave:", e);
      showToast("Could not update favorites", "error");
    }
  };

  const isFaved = (hikeId: string) => {
    return user?.faved_hike_ids?.includes(hikeId) ?? false;
  };

  return {
    user,
    featuredHike,
    nearbyHikes,
    loading,
    refreshing,
    error,
    isStale,
    locationPermitted,
    userCoords,
    loadData,
    toggleFave,
    isFaved
  };
}
