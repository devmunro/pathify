import React from "react";
import { View, Text, TouchableOpacity, StyleSheet, Image } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { THEME } from "@/constants/Theme";
import { getDistance } from "../../utils/geo";
import type { HikeSummary, UserCoordinates } from "@/types/domain";
import { useUnitFormatter } from "@/context/UnitPreferencesContext";

interface HikeListItemProps {
  trail: HikeSummary;
  index: number;
  userCoords?: UserCoordinates | null;
  toggleFave: (id: string) => void;
  isFaved: (id: string) => boolean;
}

export const HikeListItem: React.FC<HikeListItemProps> = ({ 
  trail, 
  index, 
  userCoords, 
  toggleFave, 
  isFaved,
}) => {
  const formatter = useUnitFormatter();
  const proximityMeters = userCoords && trail.path.length > 0
    ? getDistance(
      userCoords.latitude,
      userCoords.longitude,
      trail.path[0].lat,
      trail.path[0].lng
    )
    : null;

  return (
    <TouchableOpacity style={styles.trailItem}>
      {trail.image_url ? (
        <Image source={{ uri: trail.image_url }} style={styles.trailThumb} />
      ) : (
        <View style={[styles.trailThumb, styles.trailThumbPlaceholder]} />
      )}
      <View style={styles.trailInfo}>
        <View style={styles.nameRow}>
          <Text style={styles.trailName} numberOfLines={1}>{trail.title}</Text>
        </View>
        <Text style={styles.trailMeta}>
          {formatter.distanceKilometers(trail.distance_km, { maximumFractionDigits: 1 }).text}
        </Text>
        {proximityMeters !== null && (
           <Text style={[styles.distAway, proximityMeters < 500 ? { color: THEME.success, fontWeight: "700" } : {}]}>
              {formatter.distanceMeters(proximityMeters, { maximumFractionDigits: 1 }).text} away
           </Text>
        )}
      </View>
      <TouchableOpacity onPress={() => toggleFave(trail.id)}>
         <Ionicons 
           name={isFaved(trail.id) ? "heart" : "heart-outline"} 
           size={22} 
           color={isFaved(trail.id) ? THEME.error : THEME.text_dim} 
         />
      </TouchableOpacity>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  trailItem: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: THEME.surface_container_low,
    padding: 12,
    borderRadius: THEME.radius.lg,
    marginBottom: 12,
  },
  trailThumb: {
    width: 64,
    height: 64,
    borderRadius: THEME.radius.md,
  },
  trailThumbPlaceholder: {
    backgroundColor: THEME.surface_container,
  },
  trailInfo: {
    flex: 1,
    marginLeft: 16,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  trailName: {
    fontFamily: THEME.fonts.title,
    fontSize: 16,
    fontWeight: "700",
    color: THEME.on_surface,
    flexShrink: 1,
  },
  trailMeta: {
    fontFamily: THEME.fonts.body,
    fontSize: 12,
    color: THEME.text_dim,
    marginTop: 4,
  },
  distAway: {
    fontFamily: THEME.fonts.body,
    fontSize: 10,
    color: THEME.text_dim,
    marginTop: 2,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  trailRating: {
    fontFamily: THEME.fonts.title,
    fontSize: 12,
    fontWeight: "700",
    color: THEME.on_surface,
  },
});
