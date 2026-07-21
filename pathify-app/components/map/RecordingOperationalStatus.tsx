import React, { useMemo } from "react";
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { THEME } from "@/constants/Theme";
import type { RecordingGpsTelemetry, RecordingState } from "@/types/recordingState";
import {
  projectRecordingOperationalPresentation,
  type RecordingStatusSeverity,
} from "@/utils/recording/operationalStatus";

type RecordingOperationalStatusProps = {
  recordingState: RecordingState;
  gpsTelemetry: RecordingGpsTelemetry;
  hasInterruptionNotice: boolean;
  commandError: string | null;
  nowMs: number;
  style?: StyleProp<ViewStyle>;
};

const severityStyle = (severity: RecordingStatusSeverity) => {
  switch (severity) {
    case "critical":
      return { backgroundColor: THEME.hard, borderColor: THEME.hard_text, color: THEME.hard_text };
    case "warning":
      return { backgroundColor: THEME.moderate, borderColor: THEME.on_surface, color: THEME.on_surface };
    case "info":
      return { backgroundColor: THEME.secondary_fixed, borderColor: THEME.secondary, color: THEME.secondary };
    case "normal":
      return { backgroundColor: THEME.easy, borderColor: THEME.easy_text, color: THEME.easy_text };
  }
};

const compactTitle = (key: string, title: string): string => {
  switch (key) {
    case "interruption": return "Interruption detected";
    case "command": return "Action needs attention";
    case "background": return title.includes("limited") ? "Screen-off limited" : "Screen-off unverified";
    case "gps":
      if (title.includes("denied")) return "Location denied";
      if (title.includes("unavailable")) return "GPS unavailable";
      if (title.includes("degraded")) return "GPS degraded";
      if (title.includes("Finding")) return "Finding GPS";
      if (title.includes("not verified")) return "GPS not verified";
      return "GPS reliable";
    case "storage":
      if (title.includes("write failed")) return "Storage write failed";
      if (title.includes("unavailable")) return "Storage unavailable";
      if (title.includes("Checking")) return "Checking storage";
      if (title.includes("low")) return "Storage low";
      if (title.includes("available")) return "Storage available";
      return "Storage status unknown";
    default: return title;
  }
};

export function RecordingOperationalStatus({
  recordingState,
  gpsTelemetry,
  hasInterruptionNotice,
  commandError,
  nowMs,
  style,
}: RecordingOperationalStatusProps) {
  const presentation = useMemo(
    () => projectRecordingOperationalPresentation({
      recordingState,
      gpsTelemetry,
      hasInterruptionNotice,
      commandError,
      nowMs,
    }),
    [commandError, gpsTelemetry, hasInterruptionNotice, nowMs, recordingState]
  );

  if (!presentation.headline) return null;

  return (
    <View
      style={[styles.container, style]}
      testID="recording-operational-status"
      pointerEvents="none"
    >
      {presentation.indicators.slice(0, 1).map((indicator) => {
        const palette = severityStyle(indicator.severity);
        const critical = indicator.severity === "critical";
        const announceStatus = critical || indicator.severity === "warning";
        return (
          <View
            key={indicator.key}
            testID={`recording-operational-${indicator.key}`}
            style={[
              styles.indicator,
              { backgroundColor: palette.backgroundColor, borderColor: palette.borderColor },
              styles.headline,
            ]}
          >
            <Ionicons
              name={critical ? "warning" : indicator.severity === "normal" ? "checkmark-circle" : "information-circle"}
              size={17}
              color={palette.color}
              accessible={false}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            />
            <View style={styles.copy}>
              <Text
                style={[styles.title, { color: palette.color }]}
                accessible
                accessibilityRole={announceStatus ? "alert" : "text"}
                accessibilityLiveRegion={announceStatus
                  ? critical ? "assertive" : "polite"
                  : "none"}
                accessibilityLabel={indicator.title}
                numberOfLines={2}
              >
                {indicator.title}
              </Text>
              <Text
                style={styles.detail}
                accessible
                accessibilityRole="text"
                accessibilityLabel={indicator.detail}
                numberOfLines={2}
              >
                {indicator.detail}
              </Text>
            </View>
          </View>
        );
      })}
      {presentation.indicators.length > 1 && (
        <View style={styles.secondaryGrid} testID="recording-operational-secondary-grid">
          {presentation.indicators.slice(1).map((indicator) => {
            const palette = severityStyle(indicator.severity);
            const critical = indicator.severity === "critical";
            const announcesTransition = critical
              && ["storage", "interruption", "command"].includes(indicator.key);
            return (
              <View
                key={indicator.key}
                testID={`recording-operational-${indicator.key}`}
                style={[
                  styles.indicator,
                  styles.secondaryIndicator,
                  { backgroundColor: palette.backgroundColor, borderColor: palette.borderColor },
                ]}
              >
                <Ionicons
                  name={critical
                    ? "warning"
                    : indicator.severity === "normal" ? "checkmark-circle" : "information-circle"}
                  size={14}
                  color={palette.color}
                  accessible={false}
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                />
                <Text
                  style={[styles.title, styles.secondaryTitle, { color: palette.color }]}
                  accessible
                  accessibilityRole={announcesTransition ? "alert" : "text"}
                  accessibilityLiveRegion={announcesTransition ? "assertive" : "none"}
                  accessibilityLabel={`${indicator.title}. ${indicator.detail}`}
                  numberOfLines={1}
                >
                  {compactTitle(indicator.key, indicator.title)}
                </Text>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    left: 16,
    right: 16,
    zIndex: 20,
    gap: 6,
  },
  indicator: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: THEME.radius.lg,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
  },
  secondaryIndicator: {
    minHeight: 30,
    paddingVertical: 5,
    alignItems: "center",
    flexBasis: "48%",
    flexGrow: 1,
    paddingHorizontal: 8,
  },
  headline: {
    borderWidth: 2,
  },
  copy: {
    flex: 1,
  },
  title: {
    fontFamily: THEME.fonts.title,
    fontSize: 12,
    fontWeight: "800",
  },
  secondaryTitle: {
    fontSize: 10,
  },
  secondaryGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  detail: {
    marginTop: 2,
    fontFamily: THEME.fonts.body,
    fontSize: 11,
    lineHeight: 15,
    color: THEME.on_surface,
  },
});
