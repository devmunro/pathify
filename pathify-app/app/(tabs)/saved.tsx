import { mergedPlans, removePlan } from "@/utils/localPlannedRoutes";
import { syncManager } from "@/utils/syncManager";
import { useOfflineLibrary } from "@/hooks/useOfflineLibrary";
import React, { useState, useEffect, useCallback } from "react";
import { 
  View, 
  Text, 
  StyleSheet, 
  FlatList, 
  TouchableOpacity, 
  ActivityIndicator,
  RefreshControl
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import { useIsFocused } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, PathifyError } from "../../utils/api";
import { useToast } from "../../components/ToastProvider";
import { THEME } from "@/constants/Theme";
import { getDifficultyInfo } from "../../utils/geo";
import { HomeHeader } from "../../components/home/HomeHeader";
import { ErrorState } from "../../components/common/ErrorState";
import type { HikeSummary, SavedHike } from "@/types/domain";
import { logger } from "@/utils/logger";
import { refreshAppState } from "../../utils/appRefresh";
import { APP_LIMITS } from "@/constants/appLimits";
import { useAuth } from "../../context/AuthContext";
import { routeMapLocation, storeRouteForNavigation } from "../../utils/routeNavigation";
import { useUnitFormatter } from "../../context/UnitPreferencesContext";


/**
 * Saved Routes screen.
 * Displays a combined list of favorite editor hikes and user-planned routes.
 */
export default function FavoriteRoutesScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  return <RouteList key={user?.id ?? "signed-out"} owner={user?.id} insets={insets} />;
}

function RouteList({owner, insets}: {owner?: string; insets: ReturnType<typeof useSafeAreaInsets>}) {
  const user = owner ? {id: owner} : undefined;
  const formatter = useUnitFormatter();
  const [plannedHikes, setPlannedHikes] = useState<SavedHike[]>([]);
  const [favedHikes, setFavedHikes] = useState<SavedHike[]>([]);
  const [activeTab, setActiveTab] = useState<"saved" | "favorites">("saved");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hasLoadedPlanned, setHasLoadedPlanned] = useState(false);
  const [hasLoadedFaved, setHasLoadedFaved] = useState(false);
  const [error, setError] = useState<PathifyError | null>(null);
  const isFocused = useIsFocused();
  const maps = useOfflineLibrary(user?.id, isFocused);
  const { showToast } = useToast();

  const shapeSavedHikes = useCallback((items: HikeSummary[], savedType: SavedHike["savedType"]): SavedHike[] =>
    items
      .map((h) => ({
        ...h,
        created_at: h.created_at ?? new Date().toISOString(),
        savedType,
      }))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, savedType === "planned" ? APP_LIMITS.maxSavedRoutes : APP_LIMITS.maxFavoriteRoutes), []);

  const loadData = useCallback(async (forceRefresh = false) => {
    try {
      // Re-read durable plans when returning from the map, even with a warm network cache.
      if (owner && activeTab === "saved") {
        const cached = await api.cache.get<HikeSummary[]>("/hike/user-planned");
        const local = await mergedPlans(owner, cached ?? []);
        if (local.length) {
          setPlannedHikes(shapeSavedHikes(local, "planned"));
          setLoading(false);
        }
      }
      // If we already have data for the active tab and it's not a force refresh, skip
      if (!forceRefresh) {
        if (activeTab === "saved" && hasLoadedPlanned) return;
        if (activeTab === "favorites" && hasLoadedFaved) return;
      }

      setError(null);
      if (forceRefresh) {
        setRefreshing(true);
      } else {
        const [cachedPlanned, cachedFaves] = await Promise.all([
          hasLoadedPlanned ? Promise.resolve(null) : api.cache.get<HikeSummary[]>("/hike/user-planned"),
          hasLoadedFaved ? Promise.resolve(null) : api.cache.get<HikeSummary[]>("/users/faves"),
        ]);

        let warmedFromCache = false;
        if (!owner && cachedPlanned && cachedPlanned.length > 0) {
          setPlannedHikes(shapeSavedHikes(cachedPlanned, "planned"));
          setHasLoadedPlanned(true);
          warmedFromCache = true;
        }
        if (cachedFaves && cachedFaves.length > 0) {
          setFavedHikes(shapeSavedHikes(cachedFaves, "faved"));
          setHasLoadedFaved(true);
          warmedFromCache = true;
        }

        if (!warmedFromCache) {
          setLoading(true);
        }
      }

      if (forceRefresh || (!hasLoadedPlanned && !hasLoadedFaved)) {
        const [userPlanned, faves] = await Promise.all([
          api.hikes.getUserPlanned(),
          api.users.getFaves(),
        ]);
        setPlannedHikes(shapeSavedHikes(owner ? await mergedPlans(owner, userPlanned) : userPlanned, "planned"));
        setFavedHikes(shapeSavedHikes(faves, "faved"));
        setHasLoadedPlanned(true);
        setHasLoadedFaved(true);
        return;
      }

      if (activeTab === "favorites" && !hasLoadedFaved) {
        const faves = await api.users.getFaves();
        setFavedHikes(shapeSavedHikes(faves, "faved"));
        setHasLoadedFaved(true);
        return;
      }

      if (activeTab === "saved" && !hasLoadedPlanned) {
        const userPlanned = await api.hikes.getUserPlanned();
        setPlannedHikes(shapeSavedHikes(owner ? await mergedPlans(owner, userPlanned) : userPlanned, "planned"));
        setHasLoadedPlanned(true);
      }
    } catch (e) {
      logger.warn("Failed to load saved routes", e);
      const routeError =
        e instanceof PathifyError
          ? e
          : new PathifyError("Could not load your saved routes.", 0, "NETWORK");
      setError(routeError);
      if (forceRefresh || plannedHikes.length > 0 || favedHikes.length > 0) {
        showToast(routeError.type === "NETWORK" ? "Offline. Showing saved data when available." : "Error loading routes", "error");
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [owner, activeTab, favedHikes.length, hasLoadedFaved, hasLoadedPlanned, plannedHikes.length, shapeSavedHikes, showToast]);

  useEffect(() => {
    if (isFocused) loadData();
  }, [isFocused, loadData]);

  const handleRefresh = async () => {
    if (user?.id) {
      await refreshAppState(user.id);
    }
    await loadData(true);
  };

  const remote = activeTab === "saved" ? plannedHikes : favedHikes;
  const downloads = maps.entries.filter(x => x.route.savedType === (activeTab === "saved" ? "planned" : "faved"));
  const currentHikes = [
    ...downloads.map(x => x.route),
    ...remote.filter(route => !downloads.some(x => x.route.id === route.id)),
  ];

  if (error && currentHikes.length === 0 && !loading && !maps.error) {
    return (
      <ErrorState
        title={error.type === "NETWORK" ? "Saved Routes Unavailable" : "Couldn't Load Routes"}
        message={
          error.type === "NETWORK"
            ? "We couldn't reach Pathify and there isn't any saved route data ready on this device yet."
            : "Something went wrong while loading your saved routes. Please try again."
        }
        icon={activeTab === "saved" ? "map-outline" : "heart-outline"}
        onRetry={() => {
          void loadData(true);
        }}
      />
    );
  }

  const renderStats = (item: SavedHike) => {
    const diff = getDifficultyInfo(item.difficulty);
    return (
      <View style={styles.statsRow}>
        <View style={styles.statItem}>
          <Text style={styles.statLabel}>DISTANCE</Text>
          <Text style={styles.statValue}>
            {formatter.distanceKilometers(item.distance_km, { maximumFractionDigits: 1 }).text}
          </Text>
        </View>
        <View style={styles.statItem}>
          <Text style={styles.statLabel}>ELEVATION</Text>
          <Text style={styles.statValue}>{formatter.elevationMeters(item.elevation_gain_m).text}</Text>
        </View>
        <View style={styles.statItem}>
          <Text style={styles.statLabel}>DIFFICULTY</Text>
          <Text style={[styles.statValue, { color: diff.text }]}>
            {diff.label}
          </Text>
        </View>
      </View>
    );
  };

  const toggleFave = async (hikeId: string) => {
    try {
      const isAlreadyFaved = favedHikes.some((h) => h.id === hikeId);
      if (!isAlreadyFaved && favedHikes.length >= APP_LIMITS.maxFavoriteRoutes) {
        showToast(`You can only keep ${APP_LIMITS.maxFavoriteRoutes} favorites at a time. Remove one to add another.`, "info");
        return;
      }

      const res = await api.users.fave(hikeId);
      const updatedFaves = Array.isArray(res.faves) ? res.faves : [];
      showToast(updatedFaves.includes(hikeId) ? "Added to favorites" : "Removed from favorites", "success");
      
      // Force refresh for the active tab to show changes
      loadData(true); 
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (e) {
      logger.warn("Failed to toggle favorite from saved routes", e);
      showToast("Could not update favorites", "error");
    }
  };

  const deleteRoute = async (hikeId: string) => {
    if (maps.entries.some(x => x.route.id === hikeId)) {
      showToast("Remove the offline map before deleting this route.", "info");
      return;
    }
    showToast(
      "Confirm deletion of route?", 
      "info", 
      {
        label: "Delete",
        onPress: async () => {
          try {
            // Optimistic UI update
            setPlannedHikes(prev => prev.filter(h => h.id !== hikeId));
            
            if (owner && await removePlan(owner, hikeId)) {
              void syncManager.processQueue(owner).catch(() => showToast("Deletion pending sync.", "info"));
            } else {
              await api.hikes.deletePlannedRoute(hikeId);
            }
            showToast("Route deleted successfully", "success");
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          } catch (e) {
            logger.warn("Failed to delete planned route", e);
            showToast("Could not delete route", "error");
            // Revert optimistic update on failure
            loadData(true);
          }
        }
      }
    );
  };

  const openRoute = (route: SavedHike) => {
    void (async () => {
      if (!user?.id) {
        showToast("Sign in again before opening this route.", "error");
        return;
      }
      try {
        await storeRouteForNavigation(user.id, route);
        router.push(routeMapLocation(route.id));
      } catch (routeError) {
        logger.warn("Could not prepare the selected saved route", routeError);
        showToast("This route could not be opened safely. Refresh Saved Routes and try again.", "error");
      }
    })();
  };

  const renderItem = ({ item }: { item: SavedHike }) => {
    const pack = maps.entries.find(x => x.route.id === item.id);
    return (
    <View style={styles.card}>
    <TouchableOpacity 
      accessibilityLabel={`Open ${item.title} on the map`}
      onPress={() => openRoute(item)}
    >
      <View style={styles.cardImage}>
        <View style={styles.cardOverlay}>
          {item.savedType === "faved" ? (
            <TouchableOpacity 
              style={styles.faveBtn} 
              onPress={() => toggleFave(item.id)}
            >
              <Ionicons name="heart" size={20} color={THEME.error} />
            </TouchableOpacity>
          ) : (
            <TouchableOpacity 
              style={styles.faveBtn} 
              onPress={() => deleteRoute(item.id)}
            >
              <Ionicons name="trash-outline" size={20} color={THEME.error} />
            </TouchableOpacity>
          )}

          {item.terrain_tags?.[0] ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{item.terrain_tags[0]}</Text>
            </View>
          ) : null}
          
          <Text style={styles.cardTitle}>{item.title}</Text>
        </View>
      </View>
      
      {renderStats(item)}
      {item.is_pending && <Text style={{paddingHorizontal: 16}}>Saved on device · Sync pending</Text>}
    </TouchableOpacity>
    {maps.available && (
      <View style={{ paddingHorizontal: 16, paddingBottom: 12 }}>
        <Text style={{ color: THEME.text_dim }}>
          {pack
            ? `Offline map · ${pack.state} · ${pack.percent}% · ${(pack.bytes / 1048576).toFixed(1)} MB`
            : "Map size unknown until download starts"}
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 20 }}>
          {pack?.state !== "ready" && (
            <TouchableOpacity accessibilityRole="button" style={{ paddingVertical: 14 }}
              onPress={() => void maps.update(!pack ? "download" : pack.state === "downloading" ? "pause" : "resume", item)}>
              <Text style={{ fontWeight: "700", color: THEME.primary }}>
                {!pack ? "Download offline map" : pack.state === "downloading" ? "Pause" : pack.state === "failed" ? "Retry" : "Resume"}
              </Text>
            </TouchableOpacity>
          )}
          {pack && (
            <TouchableOpacity accessibilityRole="button" style={{ paddingVertical: 14 }}
              onPress={() => void maps.update("delete", item)}>
              <Text style={{ color: THEME.error }}>Remove offline map</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    )}
    </View>
    );
  };

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + 16 }]}>
        <HomeHeader />
        
        <View style={styles.titleRow}>
           <Text style={styles.title}>{activeTab === "saved" ? "Saved Routes" : "Favorites"}</Text>
        </View>
        <Text style={styles.subtitle}>
          {activeTab === "saved" 
            ? "Routes you have planned and saved."
            : "Curated routes you have added to your favorites."
          }
        </Text>
      </View>

      <View style={styles.tabContainer}>
        <TouchableOpacity 
          style={[styles.tab, activeTab === "saved" && styles.activeTab]} 
          onPress={() => setActiveTab("saved")}
        >
          <Text style={[styles.tabText, activeTab === "saved" && styles.activeTabText]}>Saved</Text>
        </TouchableOpacity>
        <TouchableOpacity 
          style={[styles.tab, activeTab === "favorites" && styles.activeTab]} 
          onPress={() => setActiveTab("favorites")}
        >
          <Text style={[styles.tabText, activeTab === "favorites" && styles.activeTabText]}>Favorites</Text>
        </TouchableOpacity>
      </View>

      {maps.error && (
        <TouchableOpacity onPress={() => void maps.update("refresh")} style={{ padding: 16 }}>
          <Text style={{ color: THEME.error }}>Could not update offline maps. Tap to retry.</Text>
        </TouchableOpacity>
      )}
      {loading && currentHikes.length === 0 ? (
        <View style={styles.centered}><ActivityIndicator color={THEME.primary} size="large" /></View>
      ) : (
        <FlatList
          data={currentHikes}
          renderItem={renderItem}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.list}
          refreshControl={
          <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                void handleRefresh();
              }}
              tintColor={THEME.primary}
            />
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons 
                name={activeTab === "saved" ? "map-outline" : "heart-outline"} 
                size={64} 
                color={THEME.text_dim} 
                style={styles.emptyIcon}
              />
              <Text style={styles.emptyText}>
                {activeTab === "saved" 
                  ? "No saved routes yet. Plan your first journey!" 
                  : "No favorites yet. Start exploring!"
                }
              </Text>
              <Text style={styles.emptyHint}>
                {activeTab === "saved"
                  ? "Routes you plan on the map will show up here after they are saved."
                  : "Heart the editor picks you love and they will be ready here for quick access."}
              </Text>
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.surface },
  header: { paddingHorizontal: 24, marginBottom: 24 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 8 },
  title: { 
    fontFamily: THEME.fonts.display,
    fontSize: 32, 
    color: THEME.primary, 
    letterSpacing: -1, 
    lineHeight: 36 
  },
  subtitle: { 
    fontFamily: THEME.fonts.body,
    fontSize: 14, 
    color: THEME.text_dim, 
    lineHeight: 22, 
    maxWidth: "90%" 
  },
  
  tabContainer: { 
    flexDirection: "row", 
    paddingHorizontal: 24, 
    marginBottom: 20,
    gap: 12
  },
  tab: { 
    paddingVertical: 10, 
    paddingHorizontal: 20, 
    borderRadius: THEME.radius.full,
    backgroundColor: THEME.surface_container,
    borderWidth: 1,
    borderColor: THEME.outline_low,
  },
  activeTab: { 
    backgroundColor: THEME.primary,
    borderColor: THEME.primary,
  },
  tabText: { 
    fontFamily: THEME.fonts.title,
    fontSize: 14, 
    fontWeight: "700", 
    color: THEME.text_dim 
  },
  activeTabText: { 
    color: THEME.surface_container_lowest 
  },

  list: { paddingHorizontal: 24, paddingBottom: 100 },
  card: { 
    marginBottom: 24, 
    backgroundColor: THEME.surface_container_lowest, 
    borderRadius: THEME.radius.lg, 
    overflow: "hidden", 
    elevation: 2, 
    shadowColor: "#000", 
    shadowOffset: { width: 0, height: 2 }, 
    shadowOpacity: 0.1, 
    shadowRadius: 4 
  },
  cardImage: { height: 180, justifyContent: "flex-end", backgroundColor: THEME.primary },
  cardOverlay: { padding: 20, backgroundColor: THEME.scrim, flex: 1, justifyContent: "flex-end" },
  faveBtn: { 
    position: "absolute", 
    top: 15, 
    right: 15, 
    backgroundColor: THEME.surface_container_lowest, 
    width: 36, 
    height: 36, 
    borderRadius: 12, 
    justifyContent: "center", 
    alignItems: "center" 
  },
  badge: { 
    backgroundColor: THEME.secondary, 
    alignSelf: "flex-start", 
    paddingHorizontal: 10, 
    paddingVertical: 4, 
    borderRadius: 6, 
    marginBottom: 10 
  },
  badgeText: { 
    fontFamily: THEME.fonts.title,
    fontSize: 10, 
    fontWeight: "900", 
    color: THEME.surface_container_lowest, 
    textTransform: "uppercase" 
  },
  cardTitle: { 
    fontFamily: THEME.fonts.display,
    fontSize: 26, 
    color: THEME.surface_container_lowest, 
    letterSpacing: -0.5 
  },
  
  statsRow: { 
    flexDirection: "row", 
    padding: 18, 
    borderTopWidth: 1, 
    borderTopColor: THEME.surface_container 
  },
  statItem: { flex: 1 },
  statLabel: { 
    fontFamily: THEME.fonts.title,
    fontSize: 8, 
    fontWeight: "700", 
    color: THEME.text_dim, 
    letterSpacing: 0.5 
  },
  statValue: { 
    fontFamily: THEME.fonts.title,
    fontSize: 14, 
    fontWeight: "800", 
    color: THEME.on_surface, 
    marginTop: 2 
  },
  
  centered: { flex: 1, justifyContent: "center", alignItems: "center" },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", marginTop: 60 },
  emptyIcon: { opacity: 0.3 },
  emptyText: { 
    fontFamily: THEME.fonts.body,
    marginTop: 20, 
    color: THEME.text_dim, 
    fontSize: 16, 
    fontWeight: "600" 
  },
  emptyHint: {
    fontFamily: THEME.fonts.body,
    marginTop: 10,
    color: THEME.text_dim,
    fontSize: 13,
    lineHeight: 20,
    textAlign: "center",
    maxWidth: 260,
  },
});
