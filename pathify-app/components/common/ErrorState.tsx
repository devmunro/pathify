import React from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { THEME } from "@/constants/Theme";

interface ErrorStateProps {
  title?: string;
  message?: string;
  onRetry?: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
}

/**
 * Generic Error State component for displaying user-friendly error messages.
 * Includes a retry button if onRetry is provided.
 */
export function ErrorState({ 
  title = "Something went wrong", 
  message = "We're having trouble connecting to our services. Please try again later.", 
  onRetry,
  icon = "cloud-offline-outline"
}: ErrorStateProps) {
  return (
    <View style={styles.container}>
      <Ionicons name={icon} size={64} color={THEME.text_dim} style={styles.icon} />
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.message}>{message}</Text>
      
      {onRetry && (
        <TouchableOpacity style={styles.button} onPress={onRetry}>
          <Text style={styles.buttonText}>Try Again</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: THEME.spacing.xl,
    backgroundColor: THEME.surface,
  },
  icon: {
    marginBottom: THEME.spacing.lg,
  },
  title: {
    fontFamily: THEME.fonts.display,
    fontSize: 20,
    color: THEME.primary,
    marginBottom: THEME.spacing.sm,
    textAlign: "center",
  },
  message: {
    fontFamily: THEME.fonts.body,
    fontSize: 16,
    color: THEME.text_dim,
    textAlign: "center",
    marginBottom: THEME.spacing.xl,
    lineHeight: 22,
  },
  button: {
    backgroundColor: THEME.primary,
    paddingHorizontal: THEME.spacing.xl,
    paddingVertical: THEME.spacing.md,
    borderRadius: THEME.radius.full,
    elevation: 2,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  buttonText: {
    fontFamily: THEME.fonts.title,
    color: THEME.on_primary,
    fontSize: 16,
  },
});
