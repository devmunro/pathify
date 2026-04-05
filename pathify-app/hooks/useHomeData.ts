import { useState, useCallback, useRef, useEffect } from "react";
import * as Location from "expo-location";
import * as Haptics from "expo-haptics";
import { api, PathifyError } from "../utils/api";
import { useToast } from "../components/ToastProvider";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { HikeSummary, UserCoordinates, UserProfile } from "@/types/domain";
import { useAuth } from "@/context/AuthContext";
import { logger } from "@/utils/logger";
import { APP_LIMITS } from "@/constants/appLimits";

/**
 * Hook for managing and fetching data displayed on the Home screen.
 * Handles user profile, featured hikes, nearby hikes, and location permissions.
 */
export function useHomeData() {
  const { user: sessionUser } = useAuth();
  const [user, setUser] = useState<UserProfile | null>((sessionUser as UserProfile | null) ?? null);
  const [featuredHike, setFeaturedHike] = useState<HikeSummary | null>(null);
  const [nearbyHikes, setNearbyHikes] = useState<HikeSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<PathifyError | null>(null);
  const [locationPermitted, setLocationPermitted] = useState(false);
  const [userCoords, setUserCoords] = useState<UserCoordinates | null>(null);
  const [isStale, setIsStale] = useState(false);
  const { showToast } = useToast();
  const hasVisibleDataRef = useRef(false);

  /**
   * Requests foreground location permissions and retrieves current coordinates.
   */
  const requestLocationPermission = useCallback(async () => {
    try {
      let { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        logger.info("Home location permission was denied");
        setLocationPermitted(false);
        return null;
      }
      setLocationPermitted(true);
      let location = await Location.getCurrentPositionAsync({});
      return location.coords;
    } catch (error) {
      logger.warn("Home location lookup failed", error);
      return null;
    }
  }, []);

  useEffect(() => {
    setUser((sessionUser as UserProfile | null) ?? null);
  }, [sessionUser]);

  useEffect(() => {
    hasVisibleDataRef.current = Boolean(sessionUser || featuredHike || nearbyHikes.length > 0);
  }, [sessionUser, featuredHike, nearbyHikes.length]);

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
          if (data) setNearbyHikes((data as HikeSummary[]).slice(0, APP_LIMITS.maxNearbyHikes));
        }
      }
    } catch (e) {
      logger.warn("Failed to load cached home data", e);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadData = useCallback(async (isManualRefresh = false) => {
    try {
      if (isManualRefresh) setRefreshing(true);
      setError(null);
      let stale = false;

      const featuredPromise = api
        .get<HikeSummary[]>("/editor/featured")
        .then(({ data, fromCache }) => {
          if (data.length > 0) {
            setFeaturedHike(data[0]);
          }
          stale = stale || fromCache;
        })
        .catch((err) => {
          logger.warn("Featured hikes fetch failed", err);
        });

      const nearbyPromise = requestLocationPermission()
        .then(async (coords) => {
          if (!coords) {
            return;
          }

          setUserCoords(coords);
          const { data, fromCache } = await api.get<HikeSummary[]>(
            `/editor/nearby?lat=${coords.latitude}&lng=${coords.longitude}&radius_km=100`
          );
          setNearbyHikes(data.slice(0, APP_LIMITS.maxNearbyHikes));
          stale = stale || fromCache;
        })
        .catch((err) => {
          logger.warn("Nearby hikes fetch failed", err);
        });

      await Promise.allSettled([featuredPromise, nearbyPromise]);
      setIsStale(stale);
    } catch (err) {
      logger.error("Critical home data load failure", err);
      // Only set error if we have NO data at all
      if (!hasVisibleDataRef.current) {
        setError(err instanceof PathifyError ? err : new PathifyError("Offline. No cached data available.", 0, "NETWORK"));
      } else {
        showToast("Offline mode. Using cached data.", "error");
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [requestLocationPermission, showToast]);

  useEffect(() => {
     loadInitialData();
     loadData();
  }, [loadInitialData, loadData]);

  const toggleFave = async (hikeId: string) => {
    try {
      const currentFaves = user?.faved_hike_ids || [];
      if (!currentFaves.includes(hikeId) && currentFaves.length >= APP_LIMITS.maxFavoriteRoutes) {
        showToast(`You can only keep ${APP_LIMITS.maxFavoriteRoutes} favorites at a time. Remove one to add another.`, "info");
        return;
      }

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
      logger.warn("Failed to toggle favorite from home", e);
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
