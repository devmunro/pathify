import { Ionicons } from "@expo/vector-icons";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

import { THEME } from "@/constants/Theme";

type AuthLoadingScreenProps = {
  label: string;
  title?: string;
  hint?: string;
};

export function AuthLoadingScreen({
  label,
  title = "Heading back to the trail",
  hint,
}: AuthLoadingScreenProps) {
  return (
    <View style={styles.loadingScreen}>
      <View style={styles.loadingOrbPrimary} />
      <View style={styles.loadingOrbSecondary} />
      <View style={styles.loadingCard}>
        <Ionicons name="trail-sign" size={36} color={THEME.primary_fixed} />
        <Text style={styles.loadingTitle}>{title}</Text>
        <View style={styles.loadingFooter}>
          <ActivityIndicator size="small" color={THEME.primary_fixed} />
          <Text accessibilityLiveRegion="polite" style={[styles.loadingCopy, { flexShrink: 1 }]}>{label}</Text>
        </View>
        {hint ? <Text style={styles.loadingHint}>{hint}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  loadingScreen: {
    flex: 1,
    backgroundColor: THEME.surface,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  loadingOrbPrimary: {
    position: "absolute",
    top: "18%",
    right: -32,
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: THEME.primary_fixed,
    opacity: 0.45,
  },
  loadingOrbSecondary: {
    position: "absolute",
    bottom: "14%",
    left: -48,
    width: 210,
    height: 210,
    borderRadius: 105,
    backgroundColor: THEME.secondary_fixed,
    opacity: 0.65,
  },
  loadingCard: {
    width: "100%",
    maxWidth: 360,
    backgroundColor: THEME.primary,
    borderRadius: 18,
    paddingHorizontal: 24,
    paddingVertical: 28,
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 8,
  },
  loadingTitle: {
    color: THEME.on_primary,
    fontFamily: THEME.fonts.display,
    fontSize: 30,
    lineHeight: 34,
    letterSpacing: -1,
  },
  loadingCopy: {
    color: "rgba(251, 249, 241, 0.82)",
    fontFamily: THEME.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    marginTop: 12,
  },
  loadingFooter: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 18,
  },
  loadingHint: {
    flex: 1,
    color: "rgba(251, 249, 241, 0.72)",
    fontFamily: THEME.fonts.body,
    fontSize: 13,
    lineHeight: 18,
  },
});
