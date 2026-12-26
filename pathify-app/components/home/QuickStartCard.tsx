import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { router } from "expo-router";
import { THEME } from "@/constants/Theme";

interface QuickStartCardProps {
  userCoords?: { latitude: number; longitude: number } | null;
}

/**
 * Opens the recording map and optionally centers it. Recording always requires
 * a separate, explicit press on the map screen.
 * @param userCoords Optional user coordinates to pre-center the map.
 */
export const QuickStartCard: React.FC<QuickStartCardProps> = ({ userCoords }) => {
  return (
    <TouchableOpacity 
      style={styles.quickStartCard}
      onPress={() => router.push({
        pathname: "/map",
        params: userCoords ? { 
          latitude: userCoords.latitude, 
          longitude: userCoords.longitude,
        } : {}
      })}
      accessibilityRole="button"
      accessibilityLabel="Open hike recording map"
      accessibilityHint="Centers the map; recording starts only after you press Record Hike"
    >
      <View>
        <Text style={styles.qsLabel}>GET READY TO HIKE</Text>
        <Text style={styles.qsTitle}>Open Recording Map</Text>
      </View>
      <View style={styles.qsIconBox}>
         <View style={styles.qsDot} />
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  quickStartCard: {
    backgroundColor: THEME.primary,
    borderRadius: THEME.radius.lg,
    padding: 24,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 40,
  },
  qsLabel: {
    fontFamily: THEME.fonts.title,
    fontSize: 10,
    fontWeight: "700",
    color: THEME.on_primary,
    opacity: 0.6,
    letterSpacing: 1.5,
  },
  qsTitle: {
    fontFamily: THEME.fonts.display,
    fontSize: 20,
    color: THEME.surface_container_lowest,
    marginTop: 4,
  },
  qsIconBox: {
    width: 48,
    height: 48,
    borderRadius: THEME.radius.md,
    backgroundColor: THEME.outline_low,
    justifyContent: "center",
    alignItems: "center",
  },
  qsDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: THEME.surface_container_lowest,
  },
});
