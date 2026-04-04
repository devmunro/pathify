import React from "react";
import { 
  View, 
  Text, 
  ScrollView, 
  StyleSheet, 
  TouchableOpacity, 
  Image, 
  ActivityIndicator,
  ImageBackground,
  RefreshControl,
  TextInput
} from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getDistance } from "../../utils/geo";
import { useHomeData } from "../../hooks/useHomeData";
import { Skeleton } from "../../components/Skeleton";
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
    isStale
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
        
        {/* Premium Search Bar Placeholder */}
        <View style={styles.searchContainer}>
          <Ionicons name="search" size={20} color={THEME.text_dim} style={styles.searchIcon} />
          <TextInput 
            placeholder="Search trails, peaks, or regions..." 
            placeholderTextColor={THEME.text_dim}
            style={styles.searchInput}
            editable={false} // Placeholder for now
          />
          <TouchableOpacity style={styles.filterBtn}>
            <Ionicons name="options-outline" size={20} color={THEME.primary} />
          </TouchableOpacity>
        </View>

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
          isOffline={isStale}
        />
      </View>

      <NearbyHikesList 
        nearbyHikes={nearbyHikes}
        userCoords={userCoords}
        locationPermitted={locationPermitted}
        toggleFave={toggleFave}
        isFaved={isFaved}
        isOffline={isStale}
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
  searchContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: THEME.surface_container_high,
    borderRadius: THEME.radius.md,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: THEME.outline_low,
  },
  searchIcon: {
    marginRight: 12,
  },
  searchInput: {
    flex: 1,
    fontFamily: THEME.fonts.body,
    fontSize: 14,
    color: THEME.on_surface,
  },
  filterBtn: {
    marginLeft: 12,
  },
  section: {
    paddingHorizontal: 24,
    marginBottom: 24,
  },
});
