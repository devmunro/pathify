import React, { useState, useEffect, useRef } from "react";
import { View, Text, StyleSheet, Animated, TouchableOpacity, AppState } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { THEME } from "../constants/Theme";
import { syncManager } from "../utils/syncManager";
import type { SyncQueueBreakdown } from "../utils/syncManager";
import { checkBackendReachability } from "../utils/reachability";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, usePathname } from "expo-router";
import { useAuth } from "../context/AuthContext";

const EMPTY_SYNC_BREAKDOWN: SyncQueueBreakdown = {
  pending: 0,
  processing: 0,
  failed: 0,
  outstanding: 0,
};

/**
 * A notification banner that shows when there are pending items to sync or the device is offline.
 */
export const OfflineBanner: React.FC = () => {
  const { isAuthenticated, isHydrating, user } = useAuth();
  const ownerId = user?.id ?? null;
  const [pendingQueue, setPendingQueue] = useState<{
    ownerId: string | null;
    count: number;
    breakdown: SyncQueueBreakdown;
  }>({
    ownerId: null,
    count: 0,
    breakdown: EMPTY_SYNC_BREAKDOWN,
  });
  const pendingCount = pendingQueue.ownerId === ownerId ? pendingQueue.count : 0;
  const failedCount = pendingQueue.ownerId === ownerId ? pendingQueue.breakdown.failed : 0;
  const [outboxUnavailableOwnerId, setOutboxUnavailableOwnerId] = useState<string | null>(null);
  const outboxUnavailable = outboxUnavailableOwnerId === ownerId;
  const [isOffline, setIsOffline] = useState(false);
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const failedReachabilityChecks = useRef(0);
  const offlineGraceUntil = useRef(0);
  const previousOwnerId = useRef<string | null>(null);
  const activeOwnerId = useRef(ownerId);
  activeOwnerId.current = ownerId;
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (ownerId && ownerId !== previousOwnerId.current) {
      failedReachabilityChecks.current = 0;
      offlineGraceUntil.current = Date.now() + 8_000;
      setIsOffline(false);
      fadeAnim.setValue(0);
    }

    if (!ownerId) {
      failedReachabilityChecks.current = 0;
      offlineGraceUntil.current = 0;
    }

    previousOwnerId.current = ownerId;
  }, [fadeAnim, ownerId]);

  useEffect(() => {
    let cancelled = false;
    const expectedOwnerId = ownerId;

    const checkStatus = async (
      nextBreakdown?: SyncQueueBreakdown,
      forceReachability = false
    ) => {
      if (isHydrating || !isAuthenticated || !expectedOwnerId) {
        setPendingQueue({ ownerId: null, count: 0, breakdown: EMPTY_SYNC_BREAKDOWN });
        setOutboxUnavailableOwnerId(null);
        setIsOffline(false);
        fadeAnim.setValue(0);
        return;
      }

      const [reachabilityResult, statusResult] = await Promise.allSettled([
        checkBackendReachability(forceReachability),
        nextBreakdown
          ? Promise.resolve(nextBreakdown)
          : syncManager.getQueueStatus(expectedOwnerId),
      ]);

      if (cancelled || activeOwnerId.current !== expectedOwnerId) {
        return;
      }

      const isBackendReachable = reachabilityResult.status === "fulfilled"
        && reachabilityResult.value;
      const countUnavailable = statusResult.status === "rejected";
      const breakdown = statusResult.status === "fulfilled"
        ? statusResult.value
        : EMPTY_SYNC_BREAKDOWN;
      const count = breakdown.outstanding;

      if (isBackendReachable) {
        failedReachabilityChecks.current = 0;
      } else {
        failedReachabilityChecks.current += 1;
      }

      const isWithinLoginGrace = Date.now() < offlineGraceUntil.current;
      const nextOffline = !isWithinLoginGrace && failedReachabilityChecks.current >= 2;
      setPendingQueue({ ownerId: expectedOwnerId, count, breakdown });
      setOutboxUnavailableOwnerId(countUnavailable ? expectedOwnerId : null);
      setIsOffline(nextOffline);

      const shouldShow = count > 0 || nextOffline || countUnavailable;
      Animated.timing(fadeAnim, {
        toValue: shouldShow ? 1 : 0,
        duration: 500,
        useNativeDriver: true,
      }).start();
    };

    if (!expectedOwnerId) {
      void checkStatus();
      return () => {
        cancelled = true;
      };
    }

    const enteringAppSurface = !pathname.startsWith("/auth");
    void checkStatus(undefined, enteringAppSurface);
    if (enteringAppSurface) {
      // The worker itself rechecks foreground, reachability, and owner scope.
      // Calling here covers initial-online pending work without relying on a
      // pull-to-refresh or recorder lifecycle transition.
      void syncManager.processQueue(expectedOwnerId).catch(() => undefined);
    }
    const stopReachabilityMonitor = syncManager.watchReachability(expectedOwnerId);
    const unsubscribe = syncManager.subscribe((notification) => {
      if (notification.ownerId !== expectedOwnerId) return;
      void checkStatus(notification.breakdown);
    });
    const appStateSubscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void checkStatus(undefined, true);
        void syncManager.processQueue(expectedOwnerId).catch(() => undefined);
      }
    });
    return () => {
      cancelled = true;
      stopReachabilityMonitor();
      unsubscribe();
      appStateSubscription.remove();
    };
  }, [fadeAnim, isAuthenticated, isHydrating, ownerId, pathname]);

  // Hide banner on Auth screens - Must be after all hooks
  if (pathname.startsWith("/auth") || isHydrating || !isAuthenticated) {
    return null;
  }

  const showBanner = pendingCount > 0 || isOffline || outboxUnavailable;
  if (!showBanner) return null;

  const handlePress = () => {
    if (!isOffline && !outboxUnavailable && pendingCount > 0) {
      router.push("/(tabs)/settings");
    }
  };

  const Content = (
    <Animated.View style={[
      styles.container, 
      { opacity: fadeAnim, top: insets.top + 8 },
      isOffline || outboxUnavailable ? styles.offlineContainer : styles.syncContainer
    ]}>
      <View style={styles.content}>
        <Ionicons
          name={outboxUnavailable ? "warning-outline" : isOffline ? "wifi-outline" : "cloud-offline-outline"}
          size={18} 
          color={THEME.on_primary} 
        />
        <Text style={styles.text}>
          {outboxUnavailable
            ? "Offline storage unavailable"
            : isOffline
              ? "Working Offline"
              : failedCount > 0
                ? `${failedCount} ${failedCount === 1 ? "upload needs" : "uploads need"} attention`
                : `${pendingCount} ${pendingCount === 1 ? "upload waiting" : "uploads waiting"}`}
        </Text>
        {!isOffline && !outboxUnavailable && <Ionicons name="chevron-forward" size={14} color={THEME.on_primary} style={{ marginLeft: "auto" }} />}
      </View>
    </Animated.View>
  );

  if (!isOffline && !outboxUnavailable && pendingCount > 0) {
    return (
      <TouchableOpacity activeOpacity={0.9} onPress={handlePress} style={styles.touchable}>
        {Content}
      </TouchableOpacity>
    );
  }

  return Content;
};

const styles = StyleSheet.create({
  touchable: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 1000,
    alignItems: "center", // Center the touchable content
  },
  container: {
    position: "absolute",
    zIndex: 1000,
    alignSelf: "center",
    minWidth: 150,
  },
  content: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12, // Increased padding
    paddingHorizontal: 20,
    borderRadius: 25,
    minHeight: 48, // Added minHeight for better touch target and visibility
    gap: 10,
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 5,
  },
  offlineContainer: {
    backgroundColor: THEME.error,
  },
  syncContainer: {
    backgroundColor: THEME.secondary,
  },
  text: {
    color: THEME.on_primary,
    fontFamily: THEME.fonts.title,
    fontSize: 14, // Increased font size
    fontWeight: "900", // Extra bold
    textAlign: "center",
  },
});
