import React from "react";
import { View, Text, TouchableOpacity, StyleSheet, ImageBackground } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { THEME } from "@/constants/Theme";
import { getDistance } from "../../utils/geo";
import type { HikeSummary, UserCoordinates } from "@/types/domain";
import { useUnitFormatter } from "@/context/UnitPreferencesContext";

interface FeaturedHikeCardProps {
  featuredHike: HikeSummary | null;
  userCoords?: UserCoordinates | null;
  onPress: (trail: HikeSummary) => void;
  toggleFave: (id: string) => void;
  isFaved: (id: string) => boolean;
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
}) => {
  if (!featuredHike) return null;

  return (
    <TouchableOpacity 
      style={styles.featuredCard}
      onPress={() => onPress(featuredHike)}
    >
      {featuredHike.image_url ? (
        <ImageBackground
          source={{ uri: featuredHike.image_url }}
          style={styles.featuredImage}
          imageStyle={{ borderRadius: THEME.radius.lg }}
        >
          <FeaturedHikeContent featuredHike={featuredHike} userCoords={userCoords} toggleFave={toggleFave} isFaved={isFaved} />
        </ImageBackground>
      ) : (
        <View style={[styles.featuredImage, styles.featuredImagePlaceholder]}>
          <FeaturedHikeContent featuredHike={featuredHike} userCoords={userCoords} toggleFave={toggleFave} isFaved={isFaved} />
        </View>
      )}
    </TouchableOpacity>
  );
};

type FeaturedHikeContentProps = Pick<FeaturedHikeCardProps, "userCoords" | "toggleFave" | "isFaved"> & {
  featuredHike: HikeSummary;
};

const FeaturedHikeContent: React.FC<FeaturedHikeContentProps> = ({ featuredHike, userCoords, toggleFave, isFaved }) => {
  const formatter = useUnitFormatter();
  const proximityMeters = userCoords && featuredHike.path.length > 0
    ? getDistance(
      userCoords.latitude,
      userCoords.longitude,
      featuredHike.path[0].lat,
      featuredHike.path[0].lng
    )
    : null;

  return (
  <View style={styles.featuredOverlay}>
    <View style={styles.badgeRow}>
      <View style={styles.featuredBadge}>
        <Text style={styles.badgeText}>FEATURED TRAIL</Text>
      </View>
      {proximityMeters !== null && (
        <View style={[styles.proximityBadge, proximityMeters < 500 ? { backgroundColor: THEME.success } : {}]}>
          <Text style={styles.badgeText}>
            {formatter.distanceMeters(proximityMeters, { maximumFractionDigits: 1 }).text.toUpperCase()} AWAY
          </Text>
        </View>
      )}
    </View>

    <TouchableOpacity style={styles.faveBtnLarge} onPress={(e) => { e.stopPropagation(); toggleFave(featuredHike.id); }}>
      <Ionicons name={isFaved(featuredHike.id) ? "heart" : "heart-outline"} size={24} color={isFaved(featuredHike.id) ? THEME.error : THEME.surface_container_lowest} />
    </TouchableOpacity>

    <Text style={styles.featuredTitle}>{featuredHike.title}</Text>
    {featuredHike.description && <Text style={styles.featuredDesc} numberOfLines={2}>{featuredHike.description}</Text>}

    <View style={styles.statsRow}>
      <View style={styles.statItem}>
        <Text style={styles.statLabel}>DISTANCE</Text>
        <Text style={styles.statValue}>
          {formatter.distanceKilometers(featuredHike.distance_km, { maximumFractionDigits: 1 }).text}
        </Text>
      </View>
      <View style={styles.statItem}>
        <Text style={styles.statLabel}>ELEVATION</Text>
        <Text style={styles.statValue}>{formatter.elevationMeters(featuredHike.elevation_gain_m).text}</Text>
      </View>
    </View>
  </View>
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
  featuredImagePlaceholder: {
    backgroundColor: THEME.surface_container,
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
