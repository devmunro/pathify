import React, { useState, useEffect } from "react";
import { 
  View, 
  Text, 
  StyleSheet, 
  FlatList, 
  TouchableOpacity, 
  ImageBackground, 
  Dimensions, 
  ActivityIndicator,
  ScrollView
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import { useIsFocused } from "@react-navigation/native";
import { api } from "../../utils/api";
import { useToast } from "../../components/ToastProvider";
import { THEME } from "@/constants/Theme";
import { getDifficultyInfo } from "../../utils/geo";
import { HomeHeader } from "../../components/home/HomeHeader";

const { width } = Dimensions.get("window");

/**
 * Saved Routes screen.
 * Displays a combined list of favorite editor hikes and user-planned routes.
 */
export default function FavoriteRoutesScreen() {
  const [plannedHikes, setPlannedHikes] = useState<any[]>([]);
  const [favedHikes, setFavedHikes] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<"saved" | "favorites">("saved");
  const [loading, setLoading] = useState(true);
  const [hasLoadedPlanned, setHasLoadedPlanned] = useState(false);
  const [hasLoadedFaved, setHasLoadedFaved] = useState(false);
  const isFocused = useIsFocused();
  const { showToast } = useToast();

  const loadData = async (forceRefresh = false) => {
    try {
      // If we already have data for the active tab and it's not a force refresh, skip
      if (!forceRefresh) {
        if (activeTab === "saved" && hasLoadedPlanned) return;
        if (activeTab === "favorites" && hasLoadedFaved) return;
      }

      setLoading(true);
      
      if (activeTab === "favorites") {
        // 1. Fetch Faved Editor Hikes
        const faves = await api.users.getFaves();
        const favedItems = faves.map((h: any) => ({ ...h, savedType: "faved" }));
        setFavedHikes(favedItems.sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()));
        setHasLoadedFaved(true);
      } else {
        // 2. Fetch User-Planned Hikes (Saved)
        const userPlanned = await api.hikes.getUserPlanned();
        const plannedItems = userPlanned.map((h: any) => ({ ...h, savedType: "planned" }));
        setPlannedHikes(plannedItems.sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()));
        setHasLoadedPlanned(true);
      }
    } catch (e) {
      console.error("Failed to load saved routes:", e);
      showToast("Error loading routes", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isFocused) loadData();
  }, [isFocused, activeTab]);

  const currentHikes = activeTab === "saved" ? plannedHikes : favedHikes;

  const renderStats = (item: any) => {
    const diff = getDifficultyInfo(item.difficulty);
    return (
      <View style={styles.statsRow}>
        <View style={styles.statItem}>
          <Text style={styles.statLabel}>DISTANCE</Text>
          <Text style={styles.statValue}>{item.distance_km?.toFixed(1)} km</Text>
        </View>
        <View style={styles.statItem}>
          <Text style={styles.statLabel}>ELEVATION</Text>
          <Text style={styles.statValue}>{item.elevation_gain_m?.toFixed(0)} m</Text>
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
      const res = await api.users.fave(hikeId);
      showToast(res.faves?.includes(hikeId) ? "Added to favorites" : "Removed from favorites", "success");
      
      // Force refresh for the active tab to show changes
      loadData(true); 
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (e) {
      console.error("Failed to toggle fave:", e);
      showToast("Could not update favorites", "error");
    }
  };

  const deleteRoute = async (hikeId: string) => {
    showToast(
      "Confirm deletion of route?", 
      "info", 
      {
        label: "Delete",
        onPress: async () => {
          try {
            // Optimistic UI update
            setPlannedHikes(prev => prev.filter(h => h.id !== hikeId));
            
            const res = await api.hikes.deletePlannedRoute(hikeId);
            if (res.queued) {
              showToast("Delete queued (offline)", "info");
            } else {
              showToast("Route deleted successfully", "success");
            }
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          } catch (e) {
            console.error("Failed to delete route:", e);
            showToast("Could not delete route", "error");
            // Revert optimistic update on failure
            loadData(true);
          }
        }
      }
    );
  };

  const renderItem = ({ item }: { item: any }) => (
    <TouchableOpacity 
      style={styles.card} 
      onPress={() => router.push({
        pathname: "/map",
        params: { 
          selectedRoute: JSON.stringify(item.path),
          routeName: item.title,
          latitude: item.path?.[0]?.lat,
          longitude: item.path?.[0]?.lng
        }
      })}
    >
      <ImageBackground 
        source={{ uri: item.savedType === "faved" 
          ? "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?q=80&w=1470&auto=format&fit=crop" 
          : "https://images.unsplash.com/photo-1501785888041-af3ef285b470?q=80&w=1470&auto=format&fit=crop" 
        }}
        style={styles.cardImage}
        imageStyle={{ borderRadius: THEME.radius.lg }}
      >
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

          <View style={styles.badge}>
            <Text style={styles.badgeText}>{item.terrain_tags?.[0] || "MOUNTAIN TRAIL"}</Text>
          </View>
          
          <Text style={styles.cardTitle}>{item.title}</Text>
        </View>
      </ImageBackground>
      
      {renderStats(item)}
    </TouchableOpacity>
  );

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <HomeHeader />
        
        <View style={styles.titleRow}>
           <Text style={styles.title}>{activeTab === "saved" ? "Saved Routes" : "Favorites"}</Text>
        </View>
        <Text style={styles.subtitle}>
          {activeTab === "saved" 
            ? "Your custom-tailored adventures and planned expeditions. Ready for your next deployment."
            : "Your curated collection of breathtaking vistas and challenging summits. Hand-picked adventures ready for your next departure."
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

      {loading && currentHikes.length === 0 ? (
        <View style={styles.centered}><ActivityIndicator color={THEME.primary} size="large" /></View>
      ) : (
        <FlatList
          data={currentHikes}
          renderItem={renderItem}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons 
                name={activeTab === "saved" ? "map-outline" : "heart-outline"} 
                size={64} 
                color={THEME.text_dim} 
                opacity={0.3} 
              />
              <Text style={styles.emptyText}>
                {activeTab === "saved" 
                  ? "No saved routes yet. Plan your first journey!" 
                  : "No favorites yet. Start exploring!"
                }
              </Text>
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.surface, paddingTop: 40 },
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
  cardImage: { height: 260, justifyContent: "flex-end" },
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
  emptyText: { 
    fontFamily: THEME.fonts.body,
    marginTop: 20, 
    color: THEME.text_dim, 
    fontSize: 16, 
    fontWeight: "600" 
  }
});
