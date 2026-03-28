import React, { useState, useEffect } from "react";
import { 
  View, 
  Text, 
  ScrollView, 
  StyleSheet, 
  TouchableOpacity, 
  Image, 
  Dimensions, 
  ActivityIndicator,
  ImageBackground
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api } from "../../utils/api";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from 'expo-location';
import * as Haptics from "expo-haptics";

const { width } = Dimensions.get("window");

// Helper for distance calculation
function getDistance(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371; // km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// Organic Ledger Palette
const THEME = {
  primary: "#17340e", // Forest Green
  primary_container: "#2d4b22",
  surface: "#fbf9f1", // Cream
  surface_container_low: "#f5f4eb",
  surface_container_high: "#eae8e0",
  on_surface: "#1b1c17", // Organic Soft Black
  secondary: "#805533", // Earth Tone
  secondary_fixed: "#ffdcc5", // Chip Color
  text_dim: "#73796e",
};

export default function Home() {
  const [user, setUser] = useState<any>(null);
  const [featuredHike, setFeaturedHike] = useState<any>(null);
  const [nearbyHikes, setNearbyHikes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [locationPermitted, setLocationPermitted] = useState(false);
  const [userCoords, setUserCoords] = useState<any>(null);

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

  const loadData = async () => {
    try {
      setLoading(true);
      
      // 1. Fetch User Profile
      const userProfile = await api.get("/users/me");
      setUser(userProfile);

      // 2. Fetch Featured Hikes
      const featured = await api.get("/editor/featured");
      if (featured && featured.length > 0) {
        setFeaturedHike(featured[0]);
      }

      // 3. Dynamic Location Search
      const coords = await requestLocationPermission();
      if (coords) {
        setUserCoords(coords);
        const nearby = await api.get(`/editor/nearby?lat=${coords.latitude}&lng=${coords.longitude}&radius_km=100`);
        setNearbyHikes(nearby);
      }

    } catch (error) {
      console.error("Failed to load home data:", error);
    } finally {
      setLoading(false);
    }
  };

  useFocusEffect(
    React.useCallback(() => {
      loadData();
    }, [])
  );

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
    } catch (e) {
      console.error("Failed to toggle fave:", e);
    }
  };

  const isFaved = (hikeId: string) => {
    return user?.faved_hike_ids?.includes(hikeId);
  };

  const startFeaturedHike = (trail: any) => {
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
    return (
      <View style={[styles.container, styles.centered]}>
        <ActivityIndicator size="large" color={THEME.primary} />
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
      {/* --- HEADER --- */}
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <Text style={styles.logo}>Pathify</Text>
          <TouchableOpacity onPress={() => router.push("/(tabs)/activity")}>
             <View style={styles.avatar}>
                <Ionicons name="person-circle" size={40} color={THEME.on_surface} />
             </View>
          </TouchableOpacity>
        </View>

        {/* --- HERO --- */}
        <View style={styles.heroSection}>
          <Text style={styles.welcomeText}>Welcome back,</Text>
          <Text style={styles.explorerText}>{user?.name || "Explorer"}.</Text>
          <Text style={styles.subheadline}>
            The peaks are calling. Your next adventure is just a few steps away.
          </Text>
        </View>

        {/* --- QUICK START --- */}
        <TouchableOpacity 
          style={styles.quickStartCard}
          onPress={() => router.push({
            pathname: "/map",
            params: userCoords ? { 
              latitude: userCoords.latitude, 
              longitude: userCoords.longitude,
              autoStart: "true"
            } : {}
          })}
        >
          <View>
            <Text style={styles.qsLabel}>ADVENTURE STARTS HERE</Text>
            <Text style={styles.qsTitle}>Quick Start Hike</Text>
          </View>
          <View style={styles.qsIconBox}>
             <View style={styles.qsDot} />
          </View>
        </TouchableOpacity>
      </View>

      {/* --- FEATURED SECTION --- */}
      <View style={styles.section}>
        {featuredHike && (
          <TouchableOpacity 
            style={styles.featuredCard}
            onPress={() => startFeaturedHike(featuredHike)}
          >
            <ImageBackground 
              source={{ uri: "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?q=80&w=1470&auto=format&fit=crop" }} 
              style={styles.featuredImage}
              imageStyle={{ borderRadius: 16 }}
            >
               <View style={styles.featuredOverlay}>
                  <View style={styles.badgeRow}>
                    <View style={styles.featuredBadge}>
                       <Text style={styles.badgeText}>FEATURED TRAIL</Text>
                    </View>
                    {userCoords && featuredHike.path && (
                      <View style={[styles.proximityBadge, 
                        getDistance(userCoords.latitude, userCoords.longitude, featuredHike.path[0].lat, featuredHike.path[0].lng) < 0.5 
                        ? { backgroundColor: "#2ecc71" } : {}
                      ]}>
                         <Text style={styles.badgeText}>
                           {getDistance(userCoords.latitude, userCoords.longitude, featuredHike.path[0].lat, featuredHike.path[0].lng).toFixed(1)}km AWAY
                         </Text>
                      </View>
                    )}
                  </View>
                  
                  <TouchableOpacity 
                    style={styles.faveBtnLarge} 
                    onPress={(e) => { e.stopPropagation(); toggleFave(featuredHike.id); }}
                  >
                    <Ionicons 
                      name={isFaved(featuredHike.id) ? "heart" : "heart-outline"} 
                      size={24} 
                      color={isFaved(featuredHike.id) ? "#e74c3c" : "white"} 
                    />
                  </TouchableOpacity>

                  <Text style={styles.featuredTitle}>{featuredHike.title || "The Emerald Ridge"}</Text>
                  <Text style={styles.featuredDesc} numberOfLines={2}>
                    {featuredHike.description || "A breathtaking journey through old-growth forests and alpine meadows."}
                  </Text>

                  <View style={styles.statsRow}>
                    <View style={styles.statItem}>
                      <Text style={styles.statLabel}>DISTANCE</Text>
                      <Text style={styles.statValue}>{featuredHike.distance_km?.toFixed(1) || "12.4"} km</Text>
                    </View>
                    <View style={styles.statItem}>
                      <Text style={styles.statLabel}>ELEVATION</Text>
                      <Text style={styles.statValue}>{featuredHike.elevation_gain_m?.toFixed(0) || "842"} m</Text>
                    </View>
                    <View style={styles.statItem}>
                      <Text style={styles.statLabel}>DIFFICULTY</Text>
                      <Text style={styles.statValue}>Hard</Text>
                    </View>
                  </View>
               </View>
            </ImageBackground>
          </TouchableOpacity>
        )}
      </View>

      {/* --- NEARBY TRAILS --- */}
      <View style={[styles.section, styles.nearbyHeader]}>
        <Text style={styles.sectionTitle}>Nearby Trails</Text>
        <TouchableOpacity>
          <Text style={styles.viewAll}>View All</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.nearbyList}>
        {nearbyHikes.map((trail, index) => (
          <TouchableOpacity key={trail.id || index} style={styles.trailItem}>
            <Image 
              source={{ uri: index === 0 ? "https://images.unsplash.com/photo-1501785888041-af3ef285b470?q=80&w=1470&auto=format&fit=crop" : "https://images.unsplash.com/photo-1441974231531-c6227db76b6e?q=80&w=1471&auto=format&fit=crop" }} 
              style={styles.trailThumb} 
            />
            <View style={styles.trailInfo}>
              <Text style={styles.trailName}>{trail.title}</Text>
              <Text style={styles.trailMeta}>
                {trail.distance_km?.toFixed(1)} km • {index % 2 === 0 ? "Moderate" : "Easy"}
              </Text>
              {userCoords && trail.path && (
                 <Text style={[styles.distAway, getDistance(userCoords.latitude, userCoords.longitude, trail.path[0].lat, trail.path[0].lng) < 0.5 ? { color: "#2ecc71", fontWeight: "700" } : {}]}>
                    {getDistance(userCoords.latitude, userCoords.longitude, trail.path[0].lat, trail.path[0].lng).toFixed(1)}km away
                 </Text>
              )}
            </View>
            <TouchableOpacity onPress={() => toggleFave(trail.id)}>
               <Ionicons 
                 name={isFaved(trail.id) ? "heart" : "heart-outline"} 
                 size={22} 
                 color={isFaved(trail.id) ? "#e74c3c" : THEME.text_dim} 
               />
            </TouchableOpacity>
            <Text style={styles.trailRating}>4.{8 - (index % 3)} ★</Text>
          </TouchableOpacity>
        ))}
        {nearbyHikes.length === 0 && (
           <Text style={styles.noNearby}>
             {locationPermitted 
               ? "No nearby trails found in this region." 
               : "Enable location to see trails near you."}
           </Text>
        )}
      </View>

      <View style={{ height: 100 }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: THEME.surface,
    paddingTop: 40,
  },
  centered: {
    justifyContent: "center",
    alignItems: "center",
  },
  header: {
    paddingHorizontal: 24,
  },
  headerTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 32,
  },
  logo: {
    fontSize: 28,
    fontWeight: "900",
    color: THEME.primary,
    letterSpacing: -1.5,
    textTransform: "lowercase", // Added for an editorial look as per DESIGN.md vibe
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: THEME.surface_container_high,
    justifyContent: "center",
    alignItems: "center",
  },
  heroSection: {
    marginBottom: 32,
  },
  welcomeText: {
    fontSize: 48,
    fontWeight: "800",
    color: THEME.primary,
    lineHeight: 48,
    letterSpacing: -1,
  },
  explorerText: {
    fontSize: 48,
    fontWeight: "800",
    color: THEME.secondary,
    lineHeight: 48,
    letterSpacing: -1,
    marginTop: -4,
  },
  subheadline: {
    fontSize: 16,
    color: THEME.text_dim,
    marginTop: 16,
    lineHeight: 24,
    maxWidth: "80%",
  },
  quickStartCard: {
    backgroundColor: THEME.primary,
    borderRadius: 12,
    padding: 24,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 40,
  },
  qsLabel: {
    fontSize: 10,
    fontWeight: "700",
    color: "rgba(255,255,255,0.6)",
    letterSpacing: 1.5,
  },
  qsTitle: {
    fontSize: 20,
    fontWeight: "700",
    color: "#ffffff",
    marginTop: 4,
  },
  qsIconBox: {
    width: 48,
    height: 48,
    borderRadius: 8,
    backgroundColor: "rgba(255,255,255,0.1)",
    justifyContent: "center",
    alignItems: "center",
  },
  qsDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: "#ffffff",
  },
  section: {
    paddingHorizontal: 24,
    marginBottom: 24,
  },
  featuredCard: {
    height: 420,
    borderRadius: 16,
    overflow: "hidden",
  },
  featuredImage: {
    flex: 1,
    justifyContent: "flex-end",
  },
  featuredOverlay: {
    padding: 24,
    backgroundColor: "rgba(0,0,0,0.25)",
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
  },
  badgeRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 12,
  },
  featuredBadge: {
    backgroundColor:THEME.secondary_fixed,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 20,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: "800",
    color: THEME.on_surface,
  },
  proximityBadge: {
    backgroundColor: "rgba(255,255,255,0.2)",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
  },
  ratingBadge: {
    backgroundColor: "rgba(255,255,255,0.2)",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
  },
  ratingText: {
    fontSize: 10,
    fontWeight: "800",
    color: "#ffffff",
  },
  featuredTitle: {
    fontSize: 32,
    fontWeight: "800",
    color: "#ffffff",
    letterSpacing: -1,
  },
  featuredDesc: {
    fontSize: 14,
    color: "rgba(255,255,255,0.8)",
    marginTop: 8,
    lineHeight: 20,
  },
  statsRow: {
    flexDirection: "row",
    marginTop: 24,
    gap: 24,
  },
  statItem: {
    flex: 1,
  },
  statLabel: {
    fontSize: 9,
    fontWeight: "700",
    color: "rgba(255,255,255,0.5)",
    letterSpacing: 1,
  },
  statValue: {
    fontSize: 16,
    fontWeight: "800",
    color: "#ffffff",
    marginTop: 4,
  },
  nearbyHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    marginTop: 16,
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 24,
    fontWeight: "800",
    color: THEME.on_surface,
  },
  viewAll: {
    fontSize: 12,
    color: THEME.text_dim,
  },
  nearbyList: {
    paddingHorizontal: 24,
  },
  trailItem: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: THEME.surface_container_low,
    padding: 12,
    borderRadius: 12,
    marginBottom: 12,
  },
  trailThumb: {
    width: 64,
    height: 64,
    borderRadius: 8,
  },
  trailInfo: {
    flex: 1,
    marginLeft: 16,
  },
  trailName: {
    fontSize: 16,
    fontWeight: "700",
    color: THEME.on_surface,
  },
  trailMeta: {
    fontSize: 12,
    color: THEME.text_dim,
    marginTop: 4,
  },
  distAway: {
    fontSize: 10,
    color: THEME.text_dim,
    marginTop: 2,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  trailRating: {
    fontSize: 12,
    fontWeight: "700",
    color: THEME.on_surface,
  },
  noNearby: {
    textAlign: "center",
    marginTop: 20,
    color: THEME.text_dim,
    fontStyle: "italic",
  },
  faveBtnLarge: {
    position: "absolute",
    top: 24,
    right: 24,
    backgroundColor: "rgba(0,0,0,0.3)",
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
  }
});
