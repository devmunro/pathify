import React from "react";
import { View, Text, TouchableOpacity, StyleSheet, Image } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { THEME } from "@/constants/Theme";
import { getDistance } from "../../utils/geo";
import type { HikeSummary, UserCoordinates } from "@/types/domain";

interface HikeListItemProps {
  trail: HikeSummary;
  index: number;
  userCoords?: UserCoordinates | null;
  toggleFave: (id: string) => void;
  isFaved: (id: string) => boolean;
  isOffline?: boolean;
}

export const HikeListItem: React.FC<HikeListItemProps> = ({ 
  trail, 
  index, 
  userCoords, 
  toggleFave, 
  isFaved,
  isOffline
}) => {
  return (
    <TouchableOpacity style={styles.trailItem}>
      <Image 
        source={{ uri: index === 0 ? "https://images.unsplash.com/photo-1501785888041-af3ef285b470?q=80&w=1470&auto=format&fit=crop" : "https://images.unsplash.com/photo-1441974231531-c6227db76b6e?q=80&w=1471&auto=format&fit=crop" }} 
        style={styles.trailThumb} 
      />
      <View style={styles.trailInfo}>
        <View style={styles.nameRow}>
          <Text style={styles.trailName} numberOfLines={1}>{trail.title}</Text>
          {isOffline && (
            <Ionicons name="cloud-done" size={14} color={THEME.primary} style={{ marginLeft: 4 }} />
          )}
        </View>
        <Text style={styles.trailMeta}>
          {trail.distance_km?.toFixed(1)} km • {index % 2 === 0 ? "Moderate" : "Easy"}
        </Text>
        {userCoords && trail.path && (
           <Text style={[styles.distAway, getDistance(userCoords.latitude, userCoords.longitude, trail.path[0].lat, trail.path[0].lng) < 500 ? { color: THEME.success, fontWeight: "700" } : {}]}>
              {(getDistance(userCoords.latitude, userCoords.longitude, trail.path[0].lat, trail.path[0].lng) / 1000).toFixed(1)}km away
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
      <Text style={styles.trailRating}>4.{8 - (index % 3)} ★</Text>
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
