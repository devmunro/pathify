import { combineHistory, deviceHistory } from "@/utils/hikeHistory";
import React, { useState } from "react";
import { 
  View, 
  StyleSheet, 
  FlatList, 
  RefreshControl,
  ScrollView
} from "react-native";
import { useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

// Modular Components
import { HomeHeader } from "../../components/home/HomeHeader";
import { ActivityHeader } from "../../components/activity/ActivityHeader";
import { ActivityStats } from "../../components/activity/ActivityStats";
import { JourneyCard } from "../../components/activity/JourneyCard";
import { EmptyActivity } from "../../components/activity/EmptyActivity";
import { ActivitySkeleton } from "../../components/activity/ActivitySkeleton";
import { ErrorState } from "../../components/common/ErrorState";
import { api, PathifyError } from "../../utils/api";
import { THEME } from "@/constants/Theme";
import type { ActivityFeed, ActivityItem } from "@/types/domain";
import { logger } from "@/utils/logger";
import { refreshAppState } from "../../utils/appRefresh";
import { APP_LIMITS } from "@/constants/appLimits";
import { useAuth } from "../../context/AuthContext";

/**
 * Activity Feed screen.
 * Displays a historical log of the user's recorded and planned journeys.
 */
export default function ActivityScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  return <OwnerActivity key={user?.id ?? "signed-out"} owner={user?.id} insets={insets} />;
}

function OwnerActivity({owner, insets}: {owner?: string; insets: ReturnType<typeof useSafeAreaInsets>}) {
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [stats, setStats] = useState<Omit<ActivityFeed, "items"> | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<PathifyError | null>(null);

  const applyFeed = React.useCallback((data: ActivityFeed) => {
    setItems(data.items.slice(0, APP_LIMITS.maxRecentActivityItems));
    setStats({
      total_hikes: data.total_hikes,
      total_miles: data.total_miles,
      total_elevation: data.total_elevation,
    });
  }, []);

  const loadCachedData = React.useCallback(async () => {
    const cached = await api.cache.get<ActivityFeed>("/hike/activity");
    const local = owner ? await deviceHistory(owner) : [];
    if (cached || local.length > 0) {
      applyFeed(combineHistory(cached, local));
      setLoading(false);
      return true;
    }
    return false;
  }, [applyFeed, owner]);

  const loadData = React.useCallback(async (isManualRefresh = false) => {
    try {
      setError(null);
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        const usedCache = await loadCachedData();
        if (!usedCache) {
          setLoading(true);
        }
      }
      const data = await api.hikes.getActivity();
      applyFeed(combineHistory(data, owner ? await deviceHistory(owner) : []));
    } catch (e) {
      logger.warn("Failed to load activity feed", e);
      const activityError =
        e instanceof PathifyError
          ? e
          : new PathifyError("Could not load activity.", 0, "NETWORK");
      setError(activityError);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [applyFeed, loadCachedData, owner]);

  useFocusEffect(
    React.useCallback(() => {
      loadData();
    }, [loadData])
  );

  const handleRefresh = async () => {
    if (owner) {
      await refreshAppState(owner);
    }
    await loadData(true);
  };

  if (loading && items.length === 0) {
    return <ActivitySkeleton />;
  }

  if (error && items.length === 0) {
    return (
      <ErrorState
        title={error.type === "NETWORK" ? "Activity Unavailable" : "Couldn't Load Activity"}
        message={
          error.type === "NETWORK"
            ? "We couldn't reach Pathify and there isn't any cached activity ready to show yet."
            : "Something went wrong while loading your journey history. Please try again."
        }
        icon="stats-chart-outline"
        onRetry={() => {
          void loadData(true);
        }}
      />
    );
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={{ paddingTop: insets.top + 16 }}
      showsVerticalScrollIndicator={false}
    >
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
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              void handleRefresh();
            }}
            tintColor={THEME.primary}
          />
        }
        ListEmptyComponent={<EmptyActivity />}
      />

      <View style={{ height: 120 }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.surface },
  header: { paddingHorizontal: 24 },
  centered: { justifyContent: "center", alignItems: "center" },
  list: { paddingHorizontal: 20 },
});
