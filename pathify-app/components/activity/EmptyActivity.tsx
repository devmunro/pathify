import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { THEME } from "@/constants/Theme";

export const EmptyActivity = () => {
  return (
    <View style={styles.empty}>
      <Ionicons name="map-outline" size={64} color={THEME.surface_container_high} />
      <Text style={styles.emptyText}>No journeys yet. Go explore!</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  empty: { flex: 1, alignItems: "center", justifyContent: "center", marginTop: 40 },
  emptyText: { fontFamily: THEME.fonts.body, marginTop: 10, color: THEME.text_dim, fontSize: 16 }
});
