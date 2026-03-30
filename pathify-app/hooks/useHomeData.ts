import { useState, useCallback, useRef, useEffect } from "react";
import * as Location from "expo-location";
import * as Haptics from "expo-haptics";
import { useFocusEffect } from "expo-router";
import { api, PathifyError } from "../utils/api";
import { useToast } from "../components/ToastProvider";
import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Hook for managing and fetching data displayed on the Home screen.
 * Handles user profile, featured hikes, nearby hikes, and location permissions.
 */
export function useHomeData() {
  const [user, setUser] = useState<any>(null);
  const [featuredHike, setFeaturedHike] = useState<any>(null);
  const [nearbyHikes, setNearbyHikes] = useState<any[]>([]);
  const lastFetchRef = useRef<number>(0);
  const lastLocationRef = useRef<{lat: number, lng: number} | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<PathifyError | null>(null);
  const [locationPermitted, setLocationPermitted] = useState(false);
  const [userCoords, setUserCoords] = useState<any>(null);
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
   * Loads initial user data from local storage for instant UI.
   */
  const loadInitialUser = useCallback(async () => {
    const cachedUser = await AsyncStorage.getItem("user_info");
    if (cachedUser) {
      setUser(JSON.parse(cachedUser));
    }
  }, []);

  const loadData = useCallback(async (isManualRefresh = false) => {
    try {
      // MINIMAL FETCHING STRATEGY:
      // Only auto-fetch if we have absolutely no data (initial load).
      // All other updates must be via manual refresh (Pull-to-Refresh).
      if (!isManualRefresh && featuredHike) {
        setLoading(false);
        return;
      }

      if (isManualRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      
      // 1. Fetch User Profile
      const userProfile = await api.users.me();
      if (userProfile) setUser(userProfile);

      // 2. Fetch Featured Hikes
      const { data: featured, fromCache: featuredStale } = await api.get("/editor/featured");
      if (featured && featured.length > 0) {
        setFeaturedHike(featured[0]);
      }
      setIsStale(featuredStale);

      // 3. Dynamic Location Search
      const coords = await requestLocationPermission();
      if (coords) {
        setUserCoords(coords);
        
        // Only fetch nearby if we explicitly refreshing or have none
        if (isManualRefresh || nearbyHikes.length === 0) {
          const { data: nearby, fromCache: nearbyStale } = await api.get(`/editor/nearby?lat=${coords.latitude}&lng=${coords.longitude}&radius_km=100`);
          setNearbyHikes(nearby);
          if (nearbyStale) setIsStale(true);
        }
      }

      lastFetchRef.current = Date.now();
    } catch (err: any) {
      console.error("Failed to load home data:", err);
      // If we already have user data (from initial load or previous fetch), don't show full error screen
      if (!user) {
        setError(err instanceof PathifyError ? err : new PathifyError("Unexpected error occurred"));
      } else {
        showToast("Offline. Using cached data.", "error");
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [showToast, featuredHike]); // Depend on featuredHike to know if we have content

  useEffect(() => {
     loadInitialUser();
     loadData();
  }, [loadInitialUser, loadData]);

  const toggleFave = async (hikeId: string) => {
    try {
      await api.users.fave(hikeId);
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
    return user?.faved_hike_ids?.includes(hikeId);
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
