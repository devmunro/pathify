import React from "react";
import { View, StyleSheet, ScrollView } from "react-native";
import { Skeleton } from "../Skeleton";
import { THEME } from "@/constants/Theme";

export const HomeSkeleton = () => {
  return (
    <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
      {/* Header Skeleton */}
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <Skeleton width={100} height={32} />
          <Skeleton width={40} height={40} borderRadius={20} />
        </View>

        {/* Hero Skeleton */}
        <View style={styles.heroSection}>
          <Skeleton width="60%" height={48} style={{ marginBottom: 8 }} />
          <Skeleton width="40%" height={48} style={{ marginBottom: 16 }} />
          <Skeleton width="80%" height={24} style={{ marginBottom: 4 }} />
          <Skeleton width="70%" height={24} />
        </View>

        {/* Quick Start Skeleton */}
        <Skeleton width="100%" height={100} borderRadius={THEME.radius.lg} style={{ marginBottom: 40 }} />
      </View>

      {/* Featured Section Skeleton */}
      <View style={styles.section}>
        <Skeleton width="100%" height={420} borderRadius={THEME.radius.lg} />
      </View>

      {/* Nearby Trails Header Skeleton */}
      <View style={[styles.section, styles.nearbyHeader]}>
        <Skeleton width={150} height={28} />
        <Skeleton width={60} height={16} />
      </View>

      {/* Nearby Trails List Skeleton */}
      <View style={styles.nearbyList}>
        {[1, 2, 3].map((i) => (
          <View key={i} style={styles.trailItem}>
            <Skeleton width={64} height={64} borderRadius={THEME.radius.md} />
            <View style={styles.trailInfo}>
              <Skeleton width="70%" height={20} style={{ marginBottom: 8 }} />
              <Skeleton width="40%" height={14} />
            </View>
            <Skeleton width={24} height={24} borderRadius={12} />
          </View>
        ))}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.surface, paddingTop: 40 },
  header: { paddingHorizontal: 24 },
  headerTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 32 },
  heroSection: { marginBottom: 32 },
  section: { paddingHorizontal: 24, marginBottom: 24 },
  nearbyHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginTop: 16, marginBottom: 12 },
  nearbyList: { paddingHorizontal: 24 },
  trailItem: { flexDirection: "row", alignItems: "center", padding: 12, marginBottom: 12 },
  trailInfo: { flex: 1, marginLeft: 16 },
});
