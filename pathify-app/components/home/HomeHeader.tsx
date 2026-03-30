import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { THEME } from "@/constants/Theme";

export const HomeHeader = () => {
  return (
    <View style={styles.headerTop}>
      <Text style={styles.logo}>pathify</Text>
      <TouchableOpacity onPress={() => router.push("/(tabs)/settings")}>
        <View style={styles.avatar}>
          <Ionicons name="settings-outline" size={24} color={THEME.on_surface} />
        </View>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  headerTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 32,
  },
  logo: {
    fontFamily: THEME.fonts.display,
    fontSize: 28,
    color: THEME.primary,
    letterSpacing: -1.5,
    textTransform: "lowercase",
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: THEME.surface_container_high,
    justifyContent: "center",
    alignItems: "center",
  },
});
