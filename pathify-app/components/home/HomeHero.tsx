import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { THEME } from "@/constants/Theme";

interface HomeHeroProps {
  userName?: string;
}

export const HomeHero: React.FC<HomeHeroProps> = ({ userName }) => {
  return (
    <View style={styles.heroSection}>
      <Text style={styles.welcomeText}>Welcome back,</Text>
      <Text style={styles.explorerText}>{userName || "Explorer"}.</Text>
      <Text style={styles.subheadline}>
        The peaks are calling. Your next adventure is just a few steps away.
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  heroSection: {
    marginBottom: 32,
  },
  welcomeText: {
    fontFamily: THEME.fonts.display,
    fontSize: 48,
    color: THEME.primary,
    lineHeight: 48,
    letterSpacing: -1,
  },
  explorerText: {
    fontFamily: THEME.fonts.display,
    fontSize: 48,
    color: THEME.secondary,
    lineHeight: 48,
    letterSpacing: -1,
    marginTop: -4,
  },
  subheadline: {
    fontFamily: THEME.fonts.body,
    fontSize: 16,
    color: THEME.text_dim,
    marginTop: 16,
    lineHeight: 24,
    maxWidth: "80%",
  },
});
