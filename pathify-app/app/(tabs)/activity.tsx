import React, { useState, useEffect } from "react";
import { 
  View, 
  Text, 
  StyleSheet, 
  FlatList, 
  TouchableOpacity, 
  Image, 
  Dimensions, 
  ActivityIndicator,
  ScrollView,
  ImageBackground
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, router } from "expo-router";
import * as Haptics from "expo-haptics";
import { api } from "../../utils/api";

const { width } = Dimensions.get("window");

const THEME = {
  primary: "#17340e", // Forest Green
  surface: "#fbf9f1", // Cream
  on_surface: "#1b1c17", 
  secondary: "#805533", // Earth Tone
  text_dim: "#73796e",
  white: "#ffffff",
  accent: "#805533",
  easy: "#e8f5e9",
  easy_text: "#2e7d32",
  moderate: "#fff3e0",
  moderate_text: "#ef6c00",
  hard: "#ffebee",
  hard_text: "#c62828",
};

interface ActivityItem {
  id: string;
  title: string;
  type: "recorded" | "planned";
  distance_km: number;
  elevation_gain_m: number;
  duration_minutes: number;
  start_time: string;
  difficulty: number;
  terrain_tags: string[];
  image_url?: string;
}

interface ActivityStats {
  total_hikes: number;
  total_miles: number;
  total_elevation: number;
}

export default function ActivityScreen() {
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [stats, setStats] = useState<ActivityStats | null>(null);
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    try {
      setLoading(true);
      const data = await api.hikes.getActivity();
      setItems(data.items);
      setStats({
        total_hikes: data.total_hikes,
        total_miles: data.total_miles,
        total_elevation: data.total_elevation,
      });
    } catch (e) {
      console.error("Failed to load activity:", e);
    } finally {
      setLoading(false);
    }
  };

  useFocusEffect(
    React.useCallback(() => {
      loadData();
    }, [])
  );

  const formatDuration = (mins: number) => {
    const h = Math.floor(mins / 60);
    const m = Math.round(mins % 60);
    return h > 0 ? `${h}:${m.toString().padStart(2, '0')} hrs` : `${m} mins`;
  };

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) + 
           " • " + 
           date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  };

  const getDifficultyLabel = (diff: number) => {
    if (diff <= 1) return { label: "EASY", color: THEME.easy, text: THEME.easy_text };
    if (diff <= 3) return { label: "MODERATE", color: THEME.moderate, text: THEME.moderate_text };
    return { label: "HARD", color: THEME.hard, text: THEME.hard_text };
  };

  const renderStats = () => (
    <View style={styles.statsGrid}>
      <View style={styles.statBox}>
        <Text style={styles.statNum}>{stats?.total_hikes || 0}</Text>
        <Text style={styles.statLabel}>HIKES</Text>
      </View>
      <View style={styles.statBox}>
        <Text style={styles.statNum}>{stats?.total_miles?.toFixed(1) || 0}</Text>
        <Text style={styles.statLabel}>MILES</Text>
      </View>
      <View style={styles.statBox}>
        <Text style={styles.statNum}>{(stats?.total_elevation || 0) > 1000 ? `${((stats?.total_elevation || 0)/1000).toFixed(1)}k` : (stats?.total_elevation || 0)}</Text>
        <Text style={styles.statLabel}>ELEVATION</Text>
      </View>
      <View style={[styles.statBox, styles.legendBox]}>
        <Text style={[styles.statLabel, { color: 'rgba(255,255,255,0.7)' }]}>Legend</Text>
        <Text style={[styles.statNum, { color: 'white', fontSize: 14, marginTop: 4 }]}>EXPLORER</Text>
      </View>
    </View>
  );

  const renderJourneyCard = ({ item }: { item: ActivityItem }) => {
    const diff = getDifficultyLabel(item.difficulty);
    const imageUri = item.image_url || "https://images.unsplash.com/photo-1441974231531-c6227db76b6e?q=80&w=1471&auto=format&fit=crop";

    return (
      <TouchableOpacity 
        style={styles.journeyCard}
        onPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          router.push({
            pathname: "/hike/[id]",
            params: { id: item.id }
          });
        }}
      >
        <Image source={{ uri: imageUri }} style={styles.cardCover} />
        
        <View style={styles.cardContent}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>{item.title}</Text>
            <View style={[styles.diffBadge, { backgroundColor: diff.color }]}>
              <Text style={[styles.diffText, { color: diff.text }]}>{diff.label}</Text>
            </View>
          </View>
          
          <Text style={styles.cardDate}>{formatDate(item.start_time)}</Text>
          
          <View style={styles.metricsRow}>
            <View style={styles.metricItem}>
              <Text style={styles.metricLabel}>DISTANCE</Text>
              <Text style={styles.metricValue}>{(item.distance_km * 0.621371).toFixed(1)} mi</Text>
            </View>
            <View style={styles.metricItem}>
              <Text style={styles.metricLabel}>DURATION</Text>
              <Text style={styles.metricValue}>{formatDuration(item.duration_minutes)}</Text>
            </View>
            <View style={styles.metricItem}>
              <Text style={styles.metricLabel}>ELEVATION</Text>
              <Text style={styles.metricValue}>{(item.elevation_gain_m * 3.28084).toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, ",")} ft</Text>
            </View>
          </View>

          <View style={styles.cardFooter}>
             <View style={styles.avatarStack}>
                <View style={[styles.avatarCircle, { zIndex: 3 }]}><Ionicons name="person-circle" size={24} color={THEME.text_dim} /></View>
                <View style={[styles.avatarCircle, { zIndex: 2, marginLeft: -10, backgroundColor: '#e0e0e0' }]} />
                <View style={[styles.avatarCircle, { zIndex: 1, marginLeft: -10, backgroundColor: '#17340e' }]}>
                   <Text style={{ color: 'white', fontSize: 8 }}>+2</Text>
                </View>
             </View>
             <TouchableOpacity 
               style={styles.viewDetailsBtn}
               onPress={() => router.push({
                 pathname: "/hike/[id]",
                 params: { id: item.id }
               })}
             >
                <Text style={styles.viewDetailsText}>View Details</Text>
                <Ionicons name="arrow-forward" size={14} color={THEME.on_surface} />
             </TouchableOpacity>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  if (loading && items.length === 0) {
    return (
      <View style={[styles.container, styles.centered]}>
        <ActivityIndicator size="large" color={THEME.primary} />
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <Text style={styles.subTitle}>ADVENTURE LOG</Text>
        <Text style={styles.mainTitle}>Recent Journeys</Text>
        
        {renderStats()}
      </View>

      <FlatList
        data={items}
        renderItem={renderJourneyCard}
        keyExtractor={item => item.id}
        scrollEnabled={false}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="map-outline" size={64} color="#dfe4ea" />
            <Text style={styles.emptyText}>No journeys yet. Go explore!</Text>
          </View>
        }
      />

      <View style={{ height: 120 }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.surface },
  centered: { justifyContent: "center", alignItems: "center" },
  header: { paddingHorizontal: 24, paddingTop: 60, marginBottom: 20 },
  subTitle: { fontSize: 10, fontWeight: "800", color: THEME.secondary, letterSpacing: 1.5, marginBottom: 8 },
  mainTitle: { fontSize: 36, fontWeight: "900", color: THEME.primary, letterSpacing: -1, marginBottom: 24 },
  
  statsGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 12 },
  statBox: { 
    width: (width - 60) / 2, 
    backgroundColor: THEME.white, 
    padding: 16, 
    borderRadius: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 5,
    elevation: 2
  },
  legendBox: { backgroundColor: THEME.primary },
  statNum: { fontSize: 22, fontWeight: "800", color: THEME.accent },
  statLabel: { fontSize: 9, fontWeight: "700", color: THEME.text_dim, letterSpacing: 1, marginTop: 4 },

  list: { paddingHorizontal: 20 },
  journeyCard: { 
    backgroundColor: THEME.white, 
    borderRadius: 24, 
    marginBottom: 20, 
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 4
  },
  cardCover: { width: "100%", height: 180 },
  cardContent: { padding: 20 },
  cardHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 },
  cardTitle: { fontSize: 22, fontWeight: "800", color: THEME.primary, flex: 1 },
  diffBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  diffText: { fontSize: 10, fontWeight: "800" },
  cardDate: { fontSize: 12, color: THEME.text_dim, marginBottom: 20 },
  
  metricsRow: { flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, borderBottomWidth: 1, borderColor: "#f1f1f1", paddingVertical: 16, marginBottom: 16 },
  metricItem: { flex: 1 },
  metricLabel: { fontSize: 8, fontWeight: "700", color: THEME.text_dim, letterSpacing: 1, marginBottom: 4 },
  metricValue: { fontSize: 16, fontWeight: "800", color: THEME.on_surface },

  cardFooter: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  avatarStack: { flexDirection: "row", alignItems: "center" },
  avatarCircle: { width: 26, height: 26, borderRadius: 13, backgroundColor: THEME.white, borderWidth: 2, borderColor: THEME.white, justifyContent: "center", alignItems: "center" },
  viewDetailsBtn: { flexDirection: "row", alignItems: "center", gap: 4 },
  viewDetailsText: { fontSize: 12, fontWeight: "700", color: THEME.on_surface },

  empty: { flex: 1, alignItems: "center", justifyContent: "center", marginTop: 40 },
  emptyText: { marginTop: 10, color: THEME.text_dim, fontSize: 16 }
});
