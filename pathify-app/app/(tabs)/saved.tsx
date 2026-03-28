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
import { useIsFocused } from "@react-navigation/native";
import { api } from "../../utils/api";

const { width } = Dimensions.get("window");

const THEME = {
  primary: "#17340e",
  surface: "#fbf9f1",
  on_surface: "#1b1c17",
  secondary: "#805533",
  secondary_fixed: "#ffdcc5",
  text_dim: "#73796e",
  surface_container_low: "#f5f4eb",
};

export default function FavoriteRoutesScreen() {
  const [hikes, setHikes] = useState<any[]>([]);
  const [filter, setFilter] = useState("All Favorites");
  const [loading, setLoading] = useState(true);
  const isFocused = useIsFocused();

  const loadData = async () => {
    try {
      setLoading(true);
      // 1. Fetch Faved Editor Hikes
      const faves = await api.users.getFaves();
      const favedItems = faves.map((h: any) => ({ ...h, savedType: "faved" }));

      // 2. Fetch User-Planned Hikes
      const userPlanned = await api.hikes.getUserPlanned();
      const plannedItems = userPlanned.map((h: any) => ({ ...h, savedType: "planned" }));

      const all = [...favedItems, ...plannedItems];
      setHikes(all.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()));
    } catch (e) {
      console.error("Failed to load saved routes:", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isFocused) loadData();
  }, [isFocused]);

  const filteredHikes = hikes.filter(h => {
    if (filter === "All Favorites") return true;
    if (filter === "Hard") return h.difficulty >= 4;
    if (filter === "Coastal") return h.terrain_tags?.includes("Coastal");
    return true;
  });

  const renderStats = (item: any) => (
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
        <Text style={[styles.statValue, { color: item.difficulty >= 4 ? "#805533" : "#2ecc71" }]}>
          {item.difficulty >= 4 ? "Advanced" : item.difficulty >= 3 ? "Moderate" : "Easy"}
        </Text>
      </View>
    </View>
  );

  const toggleFave = async (hikeId: string) => {
    try {
      await api.users.fave(hikeId);
      loadData(); // Reload to reflect changes
    } catch (e) {
      console.error("Failed to toggle fave:", e);
    }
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
        imageStyle={{ borderRadius: 16 }}
      >
        <View style={styles.cardOverlay}>
          <TouchableOpacity 
            style={styles.faveBtn} 
            onPress={() => toggleFave(item.id)}
          >
            <Ionicons name="heart" size={20} color="#e74c3c" />
          </TouchableOpacity>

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
        <View style={styles.titleRow}>
           <Ionicons name="heart" size={32} color={THEME.secondary} />
           <Text style={styles.title}>Favorite Routes</Text>
        </View>
        <Text style={styles.subtitle}>
          Your curated collection of breathtaking vistas and challenging summits. Hand-picked adventures ready for your next departure.
        </Text>
      </View>

      <View style={styles.filterContainer}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScroll}>
           {["All Favorites", "Hard", "Coastal"].map(f => (
             <TouchableOpacity 
               key={f} 
               style={[styles.filterChip, filter === f && styles.activeChip]}
               onPress={() => setFilter(f)}
             >
               <Text style={[styles.filterText, filter === f && styles.activeFilterText]}>{f}</Text>
             </TouchableOpacity>
           ))}
        </ScrollView>
      </View>

      {loading ? (
        <View style={styles.centered}><ActivityIndicator color={THEME.primary} size="large" /></View>
      ) : (
        <FlatList
          data={filteredHikes}
          renderItem={renderItem}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name="heart-outline" size={64} color={THEME.text_dim} opacity={0.3} />
              <Text style={styles.emptyText}>No favorites yet. Start exploring!</Text>
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.surface, paddingTop: 60 },
  header: { paddingHorizontal: 24, marginBottom: 20 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 12 },
  title: { fontSize: 42, fontWeight: "900", color: THEME.primary, letterSpacing: -1.5, lineHeight: 44 },
  subtitle: { fontSize: 14, color: THEME.text_dim, lineHeight: 22, maxWidth: "90%" },
  
  filterContainer: { marginBottom: 15 },
  filterScroll: { paddingHorizontal: 24, gap: 10 },
  filterChip: { backgroundColor: "#eae8e0", paddingHorizontal: 20, paddingVertical: 12, borderRadius: 12 },
  activeChip: { backgroundColor: THEME.primary },
  filterText: { fontSize: 12, fontWeight: "800", color: THEME.primary },
  activeFilterText: { color: "white" },

  list: { paddingHorizontal: 24, paddingBottom: 100 },
  card: { marginBottom: 24, backgroundColor: "white", borderRadius: 16, overflow: "hidden", elevation: 2, shadowColor: "#000", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.1, shadowRadius: 4 },
  cardImage: { height: 260, justifyContent: "flex-end" },
  cardOverlay: { padding: 20, backgroundColor: "rgba(0,0,0,0.15)", flex: 1, justifyContent: "flex-end" },
  faveBtn: { position: "absolute", top: 15, right: 15, backgroundColor: "white", width: 36, height: 36, borderRadius: 12, justifyContent: "center", alignItems: "center" },
  badge: { backgroundColor: THEME.secondary_fixed, alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, marginBottom: 10 },
  badgeText: { fontSize: 10, fontWeight: "900", color: THEME.primary, textTransform: "uppercase" },
  cardTitle: { fontSize: 26, fontWeight: "900", color: "white", letterSpacing: -0.5 },
  
  statsRow: { flexDirection: "row", padding: 18, borderTopWidth: 1, borderTopColor: "#f1f1f1" },
  statItem: { flex: 1 },
  statLabel: { fontSize: 8, fontWeight: "700", color: THEME.text_dim, letterSpacing: 0.5 },
  statValue: { fontSize: 14, fontWeight: "800", color: THEME.on_surface, marginTop: 2 },
  
  centered: { flex: 1, justifyContent: "center", alignItems: "center" },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", marginTop: 60 },
  emptyText: { marginTop: 20, color: THEME.text_dim, fontSize: 16, fontWeight: "600" }
});
