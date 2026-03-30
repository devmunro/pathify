import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { THEME } from "@/constants/Theme";

export const ActivityHeader = () => {
  return (
    <View style={styles.header}>
      <Text style={styles.mainTitle}>Recent Journeys</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  header: { paddingHorizontal: 24, marginBottom: 20 },
  mainTitle: { 
    fontFamily: THEME.fonts.display,
    fontSize: 36, 
    color: THEME.primary, 
    letterSpacing: -1, 
    marginBottom: 24 
  },
});
