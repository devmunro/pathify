import React, { useState } from "react";
import { 
  View, 
  Text, 
  StyleSheet, 
  FlatList, 
  TouchableOpacity, 
  Image, 
  Dimensions, 
  ActivityIndicator,
  ScrollView
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, router } from "expo-router";
import * as Haptics from "expo-haptics";
import { Skeleton } from "../../components/Skeleton";

// Modular Components
import { HomeHeader } from "../../components/home/HomeHeader";
import { ActivityHeader } from "../../components/activity/ActivityHeader";
import { ActivityStats } from "../../components/activity/ActivityStats";
import { JourneyCard } from "../../components/activity/JourneyCard";
import { EmptyActivity } from "../../components/activity/EmptyActivity";
import { ActivitySkeleton } from "../../components/activity/ActivitySkeleton";
import { api } from "../../utils/api";
import { 
  formatDate, 
  formatDuration, 
  metersToFeet, 
  getDifficultyInfo 
} from "../../utils/geo";
import { THEME } from "@/constants/Theme";
import { syncManager } from "../../utils/syncManager";

const { width } = Dimensions.get("window");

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
  is_pending?: boolean;
}

interface ActivityStats {
  total_hikes: number;
  total_miles: number;
  total_elevation: number;
}

/**
 * Activity Feed screen.
 * Displays a historical log of the user's recorded and planned journeys.
 */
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

  if (loading && items.length === 0) {
    return <ActivitySkeleton />;
  }

  return (
    <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <HomeHeader />
      </View>
      <ActivityHeader />
      
      <View style={{ paddingHorizontal: 24, marginBottom: 20 }}>
        <ActivityStats stats={stats} />
      </View>

      <FlatList
        data={items}
        renderItem={({ item }) => <JourneyCard item={item} />}
        keyExtractor={item => item.id}
        scrollEnabled={false}
        contentContainerStyle={styles.list}
        ListEmptyComponent={<EmptyActivity />}
      />

      <View style={{ height: 120 }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.surface, paddingTop: 40 },
  header: { paddingHorizontal: 24 },
  centered: { justifyContent: "center", alignItems: "center" },
  list: { paddingHorizontal: 20 },
});
