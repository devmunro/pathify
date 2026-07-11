import React from "react";
import { View, ScrollView, StyleSheet, RefreshControl } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useHomeData } from "../../hooks/useHomeData";
import { THEME } from "@/constants/Theme";

// Modular Components
import { HomeHeader } from "../../components/home/HomeHeader";
import { HomeHero } from "../../components/home/HomeHero";
import { QuickStartCard } from "../../components/home/QuickStartCard";
import { FeaturedHikeCard } from "../../components/home/FeaturedHikeCard";
import { NearbyHikesList } from "../../components/home/NearbyHikesList";
import { HomeSkeleton } from "../../components/home/HomeSkeleton";
import { ErrorState } from "../../components/common/ErrorState";
import type { HikeSummary } from "@/types/domain";
import { refreshAppState } from "../../utils/appRefresh";

/**
 * Home Screen component.
 * Displays user overview, featured hikes, and nearby trails.
 */
export default function Home() {
  const insets = useSafeAreaInsets();
  const {
    user,
    featuredHike,
    nearbyHikes,
    loading,
    error,
    locationPermitted,
    userCoords,
    loadData,
    toggleFave,
    isFaved,
    refreshing,
  } = useHomeData();

  const startFeaturedHike = (trail: HikeSummary) => {
    if (!trail || !trail.path || trail.path.length === 0) return;
    
    // Extract start point for centering
    const startPoint = trail.path[0];
    
    router.push({
      pathname: "/map",
      params: { 
        selectedRoute: JSON.stringify(trail.path),
        routeName: trail.title || "Guided Tour",
        latitude: startPoint.lat,
        longitude: startPoint.lng
      }
    });
  };

  if (loading && !user) {
    return <HomeSkeleton />;
  }

  const handleRefresh = async () => {
    await refreshAppState();
    await loadData(true);
  };

  if (error && !user && !featuredHike) {
    return (
      <ErrorState 
        title={error.type === "NETWORK" ? "Offline & No Cache" : "Service Error"}
        message={error.type === "NETWORK" ? "We couldn't reach the forest server and have no cached data to show." : error.message}
        onRetry={loadData}
      />
    );
  }

  return (
    <ScrollView 
      style={styles.container}
      contentContainerStyle={{ paddingTop: insets.top + 16 }}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl 
          refreshing={refreshing} 
          onRefresh={() => {
            void handleRefresh();
          }} 
          tintColor={THEME.primary}
        />
      }
    >
      <View style={styles.header}>
        <HomeHeader />
        
        <HomeHero userName={user?.name} />
        <QuickStartCard userCoords={userCoords} />
      </View>

      <View style={styles.section}>
        <FeaturedHikeCard 
          featuredHike={featuredHike}
          userCoords={userCoords}
          onPress={startFeaturedHike}
          toggleFave={toggleFave}
          isFaved={isFaved}
        />
      </View>

      <NearbyHikesList 
        nearbyHikes={nearbyHikes}
        userCoords={userCoords}
        locationPermitted={locationPermitted}
        toggleFave={toggleFave}
        isFaved={isFaved}
      />

      <View style={{ height: 100 }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: THEME.surface,
  },
  centered: {
    justifyContent: "center",
    alignItems: "center",
  },
  header: {
    paddingHorizontal: 24,
  },
  section: {
    paddingHorizontal: 24,
    marginBottom: 24,
  },
});
