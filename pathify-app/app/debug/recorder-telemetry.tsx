import { useCallback, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useHike } from "@/context/HikeContext";
import { useAuth } from "@/context/AuthContext";
import { THEME } from "@/constants/Theme";
import { getLocalStorageTelemetry, type LocalStorageTelemetry } from "@/utils/database/storageTelemetry";
import { formatAccuracy, formatStorageSize } from "@/utils/debugTelemetry";

export default function RecorderTelemetryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { recordingState, gpsTelemetry } = useHike();
  const { user } = useAuth();
  const [storage, setStorage] = useState<LocalStorageTelemetry>({
    available: false,
    databaseFileSizeBytes: null,
    pendingOutboxCount: null,
  });

  const refresh = useCallback(async () => {
    if (!user?.id) {
      setStorage({ available: false, databaseFileSizeBytes: null, pendingOutboxCount: null });
      return;
    }
    setStorage(await getLocalStorageTelemetry(user.id));
  }, [user?.id]);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh])
  );

  const rows = [
    ["Lifecycle", recordingState.lifecycle],
    ["GPS status", recordingState.operational.gps],
    ["Signal accuracy", formatAccuracy(gpsTelemetry.horizontalAccuracyM)],
    ["Last GPS receipt", gpsTelemetry.receivedAt ?? "Unavailable"],
    ["Connectivity", recordingState.operational.connectivity],
    ["Storage health", recordingState.operational.storage],
    ["SQLite database size", formatStorageSize(storage.databaseFileSizeBytes)],
    ["Pending outbox records", storage.pendingOutboxCount?.toString() ?? "Unavailable"],
    ["Live Share", recordingState.operational.share],
  ] as const;

  return (
    <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 24 }]} style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel="Go back" onPress={() => router.back()} style={styles.backButton}>
          <Ionicons color={THEME.primary} name="arrow-back" size={24} />
        </TouchableOpacity>
        <View>
          <Text style={styles.title}>Recorder telemetry</Text>
          <Text style={styles.subtitle}>On-device diagnostics — no route coordinates shown</Text>
        </View>
      </View>

      <View style={styles.card}>
        {rows.map(([label, value], index) => (
          <View key={label} style={[styles.row, index < rows.length - 1 && styles.divider]}>
            <Text style={styles.label}>{label}</Text>
            <Text style={styles.value}>{value}</Text>
          </View>
        ))}
      </View>

      <TouchableOpacity accessibilityLabel="Refresh recorder telemetry" onPress={() => void refresh()} style={styles.refreshButton}>
        <Ionicons color={THEME.on_primary} name="refresh" size={20} />
        <Text style={styles.refreshLabel}>Refresh diagnostics</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.surface },
  content: { paddingHorizontal: 20, paddingBottom: 40 },
  header: { flexDirection: "row", alignItems: "flex-start", gap: 12, marginBottom: 28 },
  backButton: { paddingTop: 2, paddingRight: 4 },
  title: { color: THEME.on_surface, fontFamily: THEME.fonts.display, fontSize: 24 },
  subtitle: { color: THEME.text_dim, fontFamily: THEME.fonts.body, fontSize: 13, marginTop: 6 },
  card: { backgroundColor: THEME.surface_container_lowest, borderRadius: THEME.radius.lg, paddingHorizontal: 16 },
  row: { minHeight: 58, justifyContent: "center" },
  divider: { borderBottomColor: THEME.outline_variant, borderBottomWidth: StyleSheet.hairlineWidth },
  label: { color: THEME.text_dim, fontFamily: THEME.fonts.body, fontSize: 12, textTransform: "uppercase", letterSpacing: 0.6 },
  value: { color: THEME.on_surface, fontFamily: THEME.fonts.title, fontSize: 16, marginTop: 4 },
  refreshButton: { alignItems: "center", backgroundColor: THEME.primary, borderRadius: THEME.radius.md, flexDirection: "row", gap: 8, justifyContent: "center", marginTop: 20, minHeight: 50 },
  refreshLabel: { color: THEME.on_primary, fontFamily: THEME.fonts.title, fontSize: 15 },
});
