import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Dimensions,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { useToast } from "@/components/ToastProvider";
import { THEME } from "@/constants/Theme";
import { useAuth } from "@/context/AuthContext";
import { useHike } from "@/context/HikeContext";
import { useUnitFormatter } from "@/context/UnitPreferencesContext";
import type { HikeLifecycle } from "@/types/contracts/v1";
import { getRecordingRepository } from "@/utils/database/recordingDatabase";
import type { LocalHikeSnapshot } from "@/utils/database/recordingRepository";
import { logger } from "@/utils/logger";

const { width, height } = Dimensions.get("window");
const DEFAULT_TITLE = "Afternoon Adventure";
const MAX_LOCAL_HIKE_ID_LENGTH = 128;
const REVIEWABLE_LIFECYCLES: readonly HikeLifecycle[] = ["completed_local"];

type FinishLoadState =
  | { status: "loading"; key: string | null }
  | { status: "not_found"; key: string | null }
  | { status: "wrong_lifecycle"; key: string; lifecycle: HikeLifecycle }
  | { status: "error"; key: string }
  | { status: "ready"; key: string; snapshot: LocalHikeSnapshot };

function normalizeHikeId(raw: string | string[] | undefined): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_LOCAL_HIKE_ID_LENGTH) return null;
  return raw.trim() === raw && raw.trim().length > 0 ? raw : null;
}

function FinishStatus({
  title,
  message,
  loading = false,
  actionLabel,
  onAction,
}: {
  title: string;
  message: string;
  loading?: boolean;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.statusContainer}>
      <Stack.Screen options={{ title: "Finish Journey" }} />
      {loading && <ActivityIndicator testID="finish-loading" size="large" color={THEME.primary} />}
      <Text style={styles.statusTitle}>{title}</Text>
      <Text style={styles.statusMessage}>{message}</Text>
      {actionLabel && onAction && (
        <TouchableOpacity style={styles.statusButton} onPress={onAction}>
          <Text style={styles.statusButtonText}>{actionLabel}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

/** Loads and reviews one durable local completion addressed only by its local ID. */
export default function FinishHike() {
  const params = useLocalSearchParams();
  const router = useRouter();
  const { showToast } = useToast();
  const { isHydrating, user } = useAuth();
  const { acknowledgeCompletionReview } = useHike();
  const formatter = useUnitFormatter();
  const hikeId = normalizeHikeId(params.hikeId);
  const loadKey = hikeId && user?.id ? JSON.stringify([user.id, hikeId]) : null;
  const latestLoadKeyRef = useRef(loadKey);
  const mountedRef = useRef(true);
  const commandInFlightRef = useRef(false);
  latestLoadKeyRef.current = loadKey;

  const [loadState, setLoadState] = useState<FinishLoadState>({ status: "loading", key: null });
  const [retryEpoch, setRetryEpoch] = useState(0);
  const [isClosing, setIsClosing] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (isHydrating) return;
    if (!hikeId || !user?.id || !loadKey) {
      setLoadState({ status: "not_found", key: null });
      return;
    }

    let cancelled = false;
    const ownerId = user.id;
    setLoadState({ status: "loading", key: loadKey });

    void (async () => {
      try {
        const repository = await getRecordingRepository();
        if (!repository) throw new Error("Durable hike storage is unavailable on this platform.");
        const snapshot = await repository.getOwnedHikeSnapshot(hikeId, ownerId);
        if (cancelled) return;
        if (!snapshot || snapshot.hike.owner_id !== ownerId) {
          setLoadState({ status: "not_found", key: loadKey });
          return;
        }
        if (!REVIEWABLE_LIFECYCLES.includes(snapshot.hike.lifecycle)) {
          setLoadState({ status: "wrong_lifecycle", key: loadKey, lifecycle: snapshot.hike.lifecycle });
          return;
        }

        setLoadState({ status: "ready", key: loadKey, snapshot });
      } catch (error) {
        if (cancelled) return;
        logger.error("Failed to load durable completed hike", error);
        setLoadState({ status: "error", key: loadKey });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [hikeId, isHydrating, loadKey, retryEpoch, user?.id]);

  if (isHydrating) {
    return (
      <FinishStatus
        title="Loading hike"
        message="Checking your Pathify session..."
        loading
      />
    );
  }

  if (!hikeId) {
    return (
      <FinishStatus
        title="Invalid hike link"
        message="This finish link does not contain a valid local hike ID."
        actionLabel="Back to Map"
        onAction={() => router.replace("/(tabs)/map")}
      />
    );
  }

  if (!user?.id) {
    return (
      <FinishStatus
        title="Hike unavailable"
        message="Sign in to review this completed hike."
        actionLabel="Sign In"
        onAction={() => router.replace("/auth/signin")}
      />
    );
  }

  const currentState = loadState.key === loadKey
    ? loadState
    : { status: "loading", key: loadKey } as const;

  if (currentState.status === "loading") {
    return (
      <FinishStatus
        title="Loading hike"
        message="Reading your completed hike from this device..."
        loading
      />
    );
  }

  if (currentState.status === "not_found") {
    return (
      <FinishStatus
        title="Hike unavailable"
        message="This completed hike was not found for the signed-in account."
        actionLabel="Back to Map"
        onAction={() => router.replace("/(tabs)/map")}
      />
    );
  }

  if (currentState.status === "wrong_lifecycle") {
    return (
      <FinishStatus
        title="Hike is not ready"
        message="Only a locally completed hike can be reviewed from this screen."
        actionLabel="Back to Map"
        onAction={() => router.replace("/(tabs)/map")}
      />
    );
  }

  if (currentState.status === "error") {
    return (
      <FinishStatus
        title="Could not load hike"
        message="Your completed hike remains on this device. Try loading it again."
        actionLabel="Try Again"
        onAction={() => setRetryEpoch((current) => current + 1)}
      />
    );
  }

  const snapshot = currentState.snapshot;
  const acceptedPoints = snapshot.points.filter((point) => point.accepted === true);
  const distanceMeters = snapshot.hike.metrics.distance_m;
  const distanceKm = distanceMeters / 1000;
  const durationSec = snapshot.hike.metrics.elapsed_time_s;
  const elevationGain = snapshot.hike.metrics.elevation_gain_m;
  const distance = formatter.distanceMeters(distanceMeters, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const elevation = formatter.elevationMeters(elevationGain);
  const averagePace = formatter.pace(distanceMeters, durationSec);
  const isPathValid = acceptedPoints.length >= 2 && distanceKm > 0.01;

  const handleCloseLocalReview = async () => {
    if (commandInFlightRef.current) return;
    const commandKey = loadKey;
    if (!commandKey || latestLoadKeyRef.current !== commandKey) return;
    commandInFlightRef.current = true;
    setIsClosing(true);
    try {
      const acknowledged = await acknowledgeCompletionReview(snapshot.hike.client_hike_id);
      if (!mountedRef.current || latestLoadKeyRef.current !== commandKey) return;
      if (!acknowledged) {
        showToast("The local review could not be closed. Your hike remains on this device.", "error");
        return;
      }
      router.replace("/(tabs)/map");
    } finally {
      commandInFlightRef.current = false;
      if (mountedRef.current) setIsClosing(false);
    }
  };

  const handleReviewLater = () => {
    if (commandInFlightRef.current) return;
    router.replace("/(tabs)/map");
  };

  const StatCard = ({ icon, label, value, subValue }: {
    icon: React.ComponentProps<typeof Ionicons>["name"];
    label: string;
    value: string;
    subValue?: string;
  }) => (
    <View style={styles.statCard}>
      <View style={styles.iconCircle}>
        <Ionicons name={icon} size={20} color={THEME.primary} />
      </View>
      <View>
        <Text style={styles.statCardLabel}>{label}</Text>
        <Text style={styles.statCardValue}>{value}</Text>
        {subValue && <Text style={styles.statCardSub}>{subValue}</Text>}
      </View>
    </View>
  );

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={styles.container}
    >
      <Stack.Screen options={{
        title: "Finish Journey",
        headerTransparent: true,
        headerLeft: () => (
          <TouchableOpacity
            onPress={() => {
              if (!commandInFlightRef.current) router.back();
            }}
            style={[styles.backButton, isClosing && styles.disabledAction]}
            disabled={isClosing}
          >
            <Ionicons name="arrow-back" size={24} color={THEME.surface_container_lowest} />
          </TouchableOpacity>
        ),
        headerTitleStyle: { color: THEME.surface_container_lowest, fontFamily: THEME.fonts.title },
      }} />

      <ScrollView showsVerticalScrollIndicator={false}>
        <View style={styles.cover} />
        <View style={styles.content}>
          <View style={styles.header}>
            <Text style={styles.subtitle}>GREAT WORK!</Text>
            <Text style={styles.title}>Hike Complete</Text>
          </View>

          <View style={styles.summarySection}>
            <Text style={styles.label}>HIKE TITLE</Text>
            <Text style={styles.summaryValue}>{snapshot.hike.title.trim() || DEFAULT_TITLE}</Text>
            <Text style={styles.label}>NOTES (OPTIONAL)</Text>
            <Text style={styles.summaryValue}>{snapshot.hike.notes?.trim() || "No notes recorded"}</Text>
          </View>

          {!isPathValid && (
            <View style={styles.warningCard}>
              <View style={styles.warningHeader}>
                <Ionicons name="warning-outline" size={24} color={THEME.error} />
                <Text style={styles.warningTitle}>Insufficient Data</Text>
              </View>
              <Text style={styles.warningText}>
                We recorded fewer than {formatter.shortDistanceMeters(10).text} of accepted movement. This completion will still remain on your device.
              </Text>
            </View>
          )}

          <View style={styles.mainStats}>
            <View style={styles.mainStat}>
              <Text style={styles.mainStatVal}>{distance.value}</Text>
              <Text style={styles.mainStatLab}>{distance.longUnit.toUpperCase()}</Text>
            </View>
            <View style={styles.divider} />
            <View style={styles.mainStat}>
              <Text style={styles.mainStatVal}>{formatter.durationSeconds(durationSec)}</Text>
              <Text style={styles.mainStatLab}>DURATION</Text>
            </View>
            <View style={styles.divider} />
            <View style={styles.mainStat}>
              <Text style={styles.mainStatVal}>{elevation.value}</Text>
              <Text style={styles.mainStatLab}>{elevation.unit.toUpperCase()} UP</Text>
            </View>
          </View>

          <View style={styles.statsGrid}>
            <StatCard
              icon="speedometer-outline"
              label="AVERAGE PACE"
              value={averagePace.value}
              subValue={averagePace.value === "N/A" ? undefined : averagePace.unit}
            />
          </View>

          <TouchableOpacity
            style={[styles.saveButton, isClosing && styles.disabledAction]}
            onPress={handleCloseLocalReview}
            disabled={isClosing}
          >
            <Text style={styles.saveButtonText}>
              {isClosing ? "Closing Review..." : "Keep on Device & Close Review"}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.reviewLaterButton, isClosing && styles.disabledAction]}
            onPress={handleReviewLater}
            disabled={isClosing}
          >
            <Text style={styles.reviewLaterButtonText}>Review Later</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.surface },
  statusContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
    backgroundColor: THEME.surface,
  },
  statusTitle: {
    marginTop: 20,
    fontFamily: THEME.fonts.display,
    fontSize: 28,
    color: THEME.primary,
    textAlign: "center",
  },
  statusMessage: {
    marginTop: 12,
    fontFamily: THEME.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    color: THEME.text_dim,
    textAlign: "center",
  },
  statusButton: {
    marginTop: 24,
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: THEME.radius.md,
    backgroundColor: THEME.primary,
  },
  statusButtonText: {
    fontFamily: THEME.fonts.title,
    fontWeight: "800",
    color: THEME.surface_container_lowest,
  },
  backButton: {
    marginLeft: 16,
    backgroundColor: THEME.scrim,
    padding: 8,
    borderRadius: 24,
    marginTop: 40,
  },
  cover: { width: "100%", height: 220, backgroundColor: THEME.primary },
  content: {
    padding: 24,
    backgroundColor: THEME.surface,
    marginTop: -40,
    borderTopLeftRadius: 40,
    borderTopRightRadius: 40,
    minHeight: height - 200,
  },
  header: { marginBottom: 24 },
  subtitle: {
    fontFamily: THEME.fonts.title,
    fontSize: 10,
    fontWeight: "900",
    color: THEME.secondary,
    letterSpacing: 2,
  },
  title: {
    fontFamily: THEME.fonts.display,
    fontSize: 32,
    color: THEME.primary,
    letterSpacing: -1,
  },
  summarySection: { marginBottom: 32 },
  label: {
    fontFamily: THEME.fonts.title,
    fontSize: 10,
    fontWeight: "800",
    color: THEME.text_dim,
    letterSpacing: 1,
    marginBottom: 8,
  },
  summaryValue: {
    fontFamily: THEME.fonts.body,
    backgroundColor: THEME.surface_container_lowest,
    borderRadius: THEME.radius.md,
    padding: 16,
    fontSize: 16,
    fontWeight: "600",
    color: THEME.on_surface,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: THEME.surface_container,
  },
  mainStats: {
    flexDirection: "row",
    justifyContent: "space-between",
    backgroundColor: THEME.surface_container_lowest,
    padding: 24,
    borderRadius: 32,
    marginBottom: 32,
    shadowColor: THEME.on_surface,
    shadowOpacity: 0.08,
    shadowRadius: 15,
    elevation: 3,
  },
  mainStat: { alignItems: "center", flex: 1 },
  mainStatVal: { fontFamily: THEME.fonts.display, fontSize: 24, color: THEME.primary },
  mainStatLab: {
    fontFamily: THEME.fonts.title,
    fontSize: 9,
    fontWeight: "700",
    color: THEME.text_dim,
    marginTop: 4,
    letterSpacing: 1,
  },
  divider: { width: 1, height: "100%", backgroundColor: THEME.surface_container },
  statsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 32,
  },
  statCard: {
    width: (width - 60) / 2,
    backgroundColor: THEME.surface_container_lowest,
    padding: 16,
    borderRadius: 24,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderColor: THEME.surface_container,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: THEME.surface,
    justifyContent: "center",
    alignItems: "center",
  },
  statCardLabel: {
    fontFamily: THEME.fonts.title,
    fontSize: 8,
    fontWeight: "700",
    color: THEME.text_dim,
    letterSpacing: 0.5,
  },
  statCardValue: {
    fontFamily: THEME.fonts.title,
    fontSize: 16,
    fontWeight: "800",
    color: THEME.on_surface,
    marginTop: 2,
  },
  statCardSub: { fontFamily: THEME.fonts.body, fontSize: 9, color: THEME.text_dim, marginTop: 1 },
  saveButton: {
    backgroundColor: THEME.primary,
    paddingVertical: 20,
    borderRadius: 20,
    alignItems: "center",
    marginBottom: 16,
    shadowColor: THEME.primary,
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 5,
  },
  saveButtonText: {
    fontFamily: THEME.fonts.title,
    color: THEME.surface_container_lowest,
    fontSize: 16,
    fontWeight: "900",
  },
  reviewLaterButton: { paddingVertical: 16, borderRadius: 20, alignItems: "center", marginBottom: 40 },
  reviewLaterButtonText: {
    fontFamily: THEME.fonts.title,
    color: THEME.text_dim,
    fontSize: 14,
    fontWeight: "700",
  },
  disabledAction: { opacity: 0.5 },
  warningCard: {
    backgroundColor: "#fff0f0",
    padding: 20,
    borderRadius: 24,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: THEME.error,
  },
  warningHeader: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 8 },
  warningTitle: {
    fontFamily: THEME.fonts.title,
    fontSize: 16,
    fontWeight: "900",
    color: THEME.error,
  },
  warningText: {
    fontFamily: THEME.fonts.body,
    fontSize: 13,
    color: THEME.error,
    lineHeight: 20,
    opacity: 0.8,
  },
});
