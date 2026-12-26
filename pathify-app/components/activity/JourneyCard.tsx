import React from "react";
import { View, Text, TouchableOpacity, StyleSheet, Image } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import { THEME } from "@/constants/Theme";
import { getDifficultyInfo } from "../../utils/geo";
import type { ActivityItem } from "@/types/domain";
import { useUnitFormatter } from "@/context/UnitPreferencesContext";

interface JourneyCardProps {
  item: ActivityItem;
}

/**
 * Card representing a recorded hike journey in the activity feed.
 * Displays key metrics, date, and difficulty level.
 */
export const JourneyCard: React.FC<JourneyCardProps> = ({ item }) => {
  const diff = item.difficulty === null ? null : getDifficultyInfo(item.difficulty);
  const formatter = useUnitFormatter();

  return (
    <TouchableOpacity 
      style={styles.journeyCard}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        router.push({
          pathname: "/hike/[id]",
          params: { id: item.id }
        });
      }}
    >
      {item.image_url ? <Image source={{ uri: item.image_url }} style={styles.cardCover} /> : <View style={[styles.cardCover, styles.cardCoverPlaceholder]} />}
      
      <View style={styles.cardContent}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>{item.title}</Text>
          {diff && <View style={[styles.diffBadge, { backgroundColor: diff.color }]}><Text style={[styles.diffText, { color: diff.text }]}>{diff.label}</Text></View>}
        </View>
        
        <View style={styles.dateRow}>
          <Text style={styles.cardDate}>{formatter.date(item.start_time)}</Text>
          {item.is_pending && (
            <View style={styles.pendingBadge}>
              <Ionicons name="cloud-upload-outline" size={12} color={THEME.secondary} />
              <Text style={styles.pendingText}>PENDING SYNC</Text>
            </View>
          )}
        </View>
        
        <View style={styles.metricsRow}>
          <View style={styles.metricItem}>
            <Text style={styles.metricLabel}>DISTANCE</Text>
            <Text style={styles.metricValue}>
              {formatter.distanceKilometers(item.distance_km, { maximumFractionDigits: 1 }).text}
            </Text>
          </View>
          <View style={styles.metricItem}>
            <Text style={styles.metricLabel}>DURATION</Text>
            <Text style={styles.metricValue}>{formatter.durationMinutes(item.duration_minutes)}</Text>
          </View>
          <View style={styles.metricItem}>
            <Text style={styles.metricLabel}>ELEVATION</Text>
            <Text style={styles.metricValue}>{formatter.elevationMeters(item.elevation_gain_m).text}</Text>
          </View>
        </View>

        <View style={styles.cardFooter}>
           <TouchableOpacity 
             style={styles.viewDetailsBtn}
             onPress={() => router.push({
               pathname: "/hike/[id]",
               params: { id: item.id }
             })}
           >
              <Text style={styles.viewDetailsText}>View Details</Text>
              <Ionicons name="arrow-forward" size={14} color={THEME.on_surface} />
           </TouchableOpacity>
        </View>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  journeyCard: { 
    backgroundColor: THEME.surface_container_lowest, 
    borderRadius: 24, 
    marginBottom: 20, 
    overflow: "hidden",
    shadowColor: THEME.on_surface,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 4
  },
  cardCover: { width: "100%", height: 180 },
  cardCoverPlaceholder: { backgroundColor: THEME.surface_container },
  cardContent: { padding: 20 },
  cardHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 },
  cardTitle: { 
    fontFamily: THEME.fonts.display,
    fontSize: 22, 
    color: THEME.primary, 
    flex: 1 
  },
  diffBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: THEME.radius.lg },
  diffText: { fontFamily: THEME.fonts.title, fontSize: 10, fontWeight: "800" },
  cardDate: { fontFamily: THEME.fonts.body, fontSize: 12, color: THEME.text_dim },
  dateRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  pendingBadge: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    gap: 4, 
    backgroundColor: THEME.surface_container_high,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8
  },
  pendingText: { 
    fontFamily: THEME.fonts.title, 
    fontSize: 8, 
    fontWeight: '800', 
    color: THEME.secondary 
  },
  
  metricsRow: { 
    flexDirection: "row", 
    justifyContent: "space-between", 
    borderTopWidth: 1, 
    borderBottomWidth: 1, 
    borderColor: THEME.surface_container, 
    paddingVertical: 16, 
    marginBottom: 16 
  },
  metricItem: { flex: 1 },
  metricLabel: { 
    fontFamily: THEME.fonts.title,
    fontSize: 8, 
    fontWeight: "700", 
    color: THEME.text_dim, 
    letterSpacing: 1, 
    marginBottom: 4 
  },
  metricValue: { 
    fontFamily: THEME.fonts.title,
    fontSize: 16, 
    fontWeight: "800", 
    color: THEME.on_surface 
  },
  cardFooter: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  avatarStack: { flexDirection: "row", alignItems: "center" },
  avatarCircle: { 
    width: 26, 
    height: 26, 
    borderRadius: 13, 
    backgroundColor: THEME.surface_container_lowest, 
    borderWidth: 2, 
    borderColor: THEME.surface_container_lowest, 
    justifyContent: "center", 
    alignItems: "center" 
  },
  viewDetailsBtn: { flexDirection: "row", alignItems: "center", gap: 4 },
  viewDetailsText: { fontFamily: THEME.fonts.title, fontSize: 12, fontWeight: "700", color: THEME.on_surface },
});
