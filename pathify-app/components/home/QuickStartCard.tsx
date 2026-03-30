import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { router } from "expo-router";
import { THEME } from "@/constants/Theme";

interface QuickStartCardProps {
  userCoords?: { latitude: number; longitude: number } | null;
}

/**
 * Prominent card for initiating a new hike recording with minimal friction.
 * Automatically centers on the user's current coordinates if available.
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
