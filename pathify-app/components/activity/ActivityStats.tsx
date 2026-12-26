import React from "react";
import { View, Text, StyleSheet, Dimensions } from "react-native";
import { THEME } from "@/constants/Theme";
import { useUnitFormatter } from "@/context/UnitPreferencesContext";

const { width } = Dimensions.get("window");

interface ActivityStatsProps {
  stats: {
    total_hikes: number;
    total_miles: number;
    total_elevation: number;
  } | null;
}

/**
 * Summary statistics component for the Activity screen.
 * Displays total counts and performance milestones for the current user.
 */
export const ActivityStats: React.FC<ActivityStatsProps> = ({ stats }) => {
  const formatter = useUnitFormatter();
  const distance = formatter.distanceMiles(stats?.total_miles ?? 0, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const elevation = formatter.elevationMeters(stats?.total_elevation ?? 0, {
    maximumFractionDigits: 0,
  });

  return (
    <View style={styles.statsGrid}>
      <View style={styles.statBox}>
        <Text style={styles.statNum}>{stats?.total_hikes || 0}</Text>
        <Text style={styles.statLabel}>HIKES</Text>
      </View>
      <View style={styles.statBox}>
        <Text style={styles.statNum}>{distance.value}</Text>
        <Text style={styles.statLabel}>{distance.longUnit.toUpperCase()}</Text>
      </View>
      <View style={styles.statBox}>
        <Text style={styles.statNum}>{elevation.value}</Text>
        <Text style={styles.statLabel}>ELEVATION ({elevation.unit.toUpperCase()})</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  statsGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 12 },
  statBox: { 
    width: (width - 60) / 2, 
    backgroundColor: THEME.surface_container_lowest, 
    padding: 16, 
    borderRadius: THEME.radius.lg,
    shadowColor: THEME.on_surface,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 5,
    elevation: 2
  },
  legendBox: { backgroundColor: THEME.primary },
  statNum: { 
    fontFamily: THEME.fonts.display,
    fontSize: 22, 
    color: THEME.secondary 
  },
  statLabel: { 
    fontFamily: THEME.fonts.title,
    fontSize: 9, 
    fontWeight: "700", 
    color: THEME.text_dim, 
    letterSpacing: 1, 
    marginTop: 4 
  },
});
