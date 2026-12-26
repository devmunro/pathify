import React from "react";
import { View, StyleSheet, ScrollView, Text } from "react-native";
import { THEME } from "../../constants/Theme";
import { useUnitFormatter } from "../../context/UnitPreferencesContext";

interface ElevationSparklineProps {
  /** Elevation samples for the route profile */
  elevationData: number[];
  /** Cumulative elevation gain in meters */
  totalElevationGain: number;
  /** Whether to hide the textual header */
  hideHeader?: boolean;
}

/**
 * Visual sparkline representation of a route's elevation profile.
 */
export const ElevationSparkline: React.FC<ElevationSparklineProps> = ({ 
  elevationData, 
  totalElevationGain,
  hideHeader = false
}) => {
  const formatter = useUnitFormatter();
  if (elevationData.length === 0) return null;

  return (
    <View style={styles.container}>
      {!hideHeader && (
        <View style={styles.header}>
          <Text style={styles.eleLabel}>Elevation Gain</Text>
          <Text style={styles.eleValue}>{formatter.elevationMeters(totalElevationGain).text}</Text>
        </View>
      )}
      <ScrollView 
        horizontal 
        showsHorizontalScrollIndicator={false} 
        style={styles.sparklineWrapper} 
        contentContainerStyle={styles.sparklineContent}
      >
        {elevationData.map((e, i) => (
          <View 
            key={i} 
            style={[
              styles.sparkBar, 
              { 
                backgroundColor: THEME.primary,
                height: Math.max(2, (e - Math.min(...elevationData)) / (Math.max(...elevationData) - Math.min(...elevationData) + 1) * 30) 
              }
            ]} 
          />
        ))}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { 
    width: "100%"
  },
  header: {
    flexDirection: "row", 
    justifyContent: "space-between", 
    marginBottom: 5
  },
  eleLabel: { 
    fontSize: 10, 
    fontFamily: THEME.fonts.title,
    color: THEME.text_dim,
    fontWeight: "600",
    textTransform: "uppercase"
  },
  eleValue: { 
    fontSize: 14, 
    fontFamily: THEME.fonts.display,
    color: THEME.primary,
    fontWeight: "bold" 
  },
  sparklineWrapper: { 
    height: 30, 
    marginTop: 5 
  },
  sparklineContent: { 
    flexDirection: "row", 
    alignItems: "flex-end", 
    paddingRight: 20 
  },
  sparkBar: { 
    width: 3, 
    borderRadius: 1, 
    marginRight: 2, 
    opacity: 0.8 
  },
});
