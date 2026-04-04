import React from "react";
import { View, Text, TouchableOpacity, StyleSheet, ImageBackground } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { THEME } from "@/constants/Theme";
import { getDistance } from "../../utils/geo";
import type { HikeSummary, UserCoordinates } from "@/types/domain";

interface FeaturedHikeCardProps {
  featuredHike: HikeSummary | null;
  userCoords?: UserCoordinates | null;
  onPress: (trail: HikeSummary) => void;
  toggleFave: (id: string) => void;
  isFaved: (id: string) => boolean;
  isOffline?: boolean;
}

/**
 * High-impact card for showcasing a specific "Featured" hike on the home screen.
 * Includes proximity badges and interactive favorite toggles.
 */
export const FeaturedHikeCard: React.FC<FeaturedHikeCardProps> = ({ 
  featuredHike, 
  userCoords, 
  onPress, 
  toggleFave, 
  isFaved,
  isOffline
}) => {
  if (!featuredHike) return null;

  return (
    <TouchableOpacity 
      style={styles.featuredCard}
      onPress={() => onPress(featuredHike)}
    >
      <ImageBackground 
        source={{ uri: "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?q=80&w=1470&auto=format&fit=crop" }} 
        style={styles.featuredImage}
        imageStyle={{ borderRadius: THEME.radius.lg }}
      >
         <View style={styles.featuredOverlay}>
            <View style={styles.badgeRow}>
              <View style={styles.featuredBadge}>
                 <Text style={styles.badgeText}>FEATURED TRAIL</Text>
              </View>
              {userCoords && featuredHike.path && (
                <View style={[styles.proximityBadge, 
                  getDistance(userCoords.latitude, userCoords.longitude, featuredHike.path[0].lat, featuredHike.path[0].lng) < 500 
                  ? { backgroundColor: THEME.success } : {}
                ]}>
                   <Text style={styles.badgeText}>
                     {(getDistance(userCoords.latitude, userCoords.longitude, featuredHike.path[0].lat, featuredHike.path[0].lng) / 1000).toFixed(1)}km AWAY
                   </Text>
                </View>
              )}
              {isOffline && (
                 <View style={styles.offlineBadge}>
                    <Ionicons name="cloud-done" size={10} color={THEME.on_primary} />
                    <Text style={styles.badgeText}>OFFLINE READY</Text>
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
                color={isFaved(featuredHike.id) ? THEME.error : THEME.surface_container_lowest} 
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
  );
};

const styles = StyleSheet.create({
  featuredCard: {
    height: 420,
    borderRadius: THEME.radius.lg,
    overflow: "hidden",
  },
  featuredImage: {
    flex: 1,
    justifyContent: "flex-end",
  },
  featuredOverlay: {
    padding: 24,
    backgroundColor: THEME.scrim,
  },
  badgeRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 12,
  },
  featuredBadge: {
    backgroundColor: THEME.secondary_fixed,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 20,
  },
  badgeText: {
    fontFamily: THEME.fonts.title,
    fontSize: 10,
    fontWeight: "800",
    color: THEME.on_surface,
  },
  proximityBadge: {
    backgroundColor: THEME.outline_low,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
  },
  featuredTitle: {
    fontFamily: THEME.fonts.display,
    fontSize: 32,
    color: THEME.surface_container_lowest,
    letterSpacing: -1,
  },
  featuredDesc: {
    fontFamily: THEME.fonts.body,
    fontSize: 14,
    color: "rgba(255,255,255,0.8)",
    marginTop: 8,
    lineHeight: 20,
  },
  offlineBadge: {
    backgroundColor: THEME.primary_fixed,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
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
    fontFamily: THEME.fonts.title,
    fontSize: 9,
    fontWeight: "700",
    color: "rgba(255,255,255,0.5)",
    letterSpacing: 1,
  },
  statValue: {
    fontFamily: THEME.fonts.title,
    fontSize: 16,
    fontWeight: "800",
    color: THEME.surface_container_lowest,
    marginTop: 4,
  },
  faveBtnLarge: {
    position: "absolute",
    top: 24,
    right: 24,
    backgroundColor: THEME.scrim,
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
  }
});
