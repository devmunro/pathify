import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { THEME } from "../../constants/Theme";

export default function WebMapPlaceholder() {
  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.badge}>
        <Text style={styles.badgeText}>WEB VIEW</Text>
      </View>
      <Text style={styles.title}>Map Is Mobile-First</Text>
      <Text style={styles.body}>
        Pathify&apos;s full hiking map and recording experience runs in the mobile app. Live share links still work on
        the web, including route progress and cheers.
      </Text>

      <View style={styles.card}>
        <Ionicons name="trail-sign-outline" size={28} color={THEME.primary} />
        <Text style={styles.cardTitle}>Use Mobile For Hiking</Text>
        <Text style={styles.cardBody}>
          Open Pathify on your phone to plan routes, record hikes, and follow guided trails with live GPS tracking.
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: THEME.surface,
  },
  content: {
    padding: 24,
    paddingTop: 48,
    gap: 16,
  },
  badge: {
    alignSelf: "flex-start",
    backgroundColor: THEME.secondary_fixed,
    borderRadius: THEME.radius.full,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  badgeText: {
    fontFamily: THEME.fonts.title,
    fontSize: 10,
    fontWeight: "900",
    color: THEME.secondary,
    letterSpacing: 1,
  },
  title: {
    fontFamily: THEME.fonts.display,
    fontSize: 34,
    color: THEME.primary,
  },
  body: {
    fontFamily: THEME.fonts.body,
    fontSize: 15,
    lineHeight: 24,
    color: THEME.text_dim,
    maxWidth: 560,
  },
  card: {
    marginTop: 12,
    backgroundColor: THEME.surface_container_lowest,
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
    borderColor: THEME.surface_container,
    gap: 10,
    maxWidth: 560,
  },
  cardTitle: {
    fontFamily: THEME.fonts.title,
    fontSize: 18,
    fontWeight: "900",
    color: THEME.primary,
  },
  cardBody: {
    fontFamily: THEME.fonts.body,
    fontSize: 14,
    lineHeight: 22,
    color: THEME.on_surface,
  },
});
