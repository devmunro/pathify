import React from "react";
import { View, StyleSheet, ScrollView, Dimensions } from "react-native";
import { Skeleton } from "../Skeleton";
import { THEME } from "@/constants/Theme";

const { width } = Dimensions.get("window");

export const ActivitySkeleton = () => {
  return (
    <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
      {/* HomeHeader Skeleton */}
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 24, marginBottom: 32 }}>
        <Skeleton width={100} height={28} />
        <Skeleton width={40} height={40} borderRadius={20} />
      </View>

      <View style={styles.header}>
        <Skeleton width="70%" height={40} style={{ marginBottom: 24 }} />
        
        {/* Stats Grid Skeleton */}
        <View style={styles.statsGrid}>
          {[1, 2, 3, 4].map((i) => (
            <Skeleton 
              key={i} 
              width={(width - 60) / 2} 
              height={80} 
              borderRadius={THEME.radius.lg} 
              style={{ marginBottom: 12 }}
            />
          ))}
        </View>
      </View>

      {/* Journey Cards Skeleton */}
      <View style={{ paddingHorizontal: 20 }}>
        {[1, 2].map((i) => (
          <View key={i} style={styles.cardSkeleton}>
            <Skeleton width="100%" height={180} borderRadius={24} style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }} />
            <View style={{ padding: 20 }}>
               <Skeleton width="60%" height={24} style={{ marginBottom: 12 }} />
               <Skeleton width="40%" height={16} style={{ marginBottom: 20 }} />
               <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                  <Skeleton width="25%" height={30} />
                  <Skeleton width="25%" height={30} />
                  <Skeleton width="25%" height={30} />
               </View>
            </View>
          </View>
        ))}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.surface, paddingTop: 40 },
  header: { paddingHorizontal: 24, marginBottom: 20 },
  statsGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" },
  cardSkeleton: { 
    backgroundColor: THEME.surface_container_lowest, 
    borderRadius: 24, 
    marginBottom: 20, 
    overflow: "hidden" 
  },
});
