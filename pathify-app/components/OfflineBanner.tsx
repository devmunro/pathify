import React, { useState, useEffect, useRef } from "react";
import { View, Text, StyleSheet, Animated, TouchableOpacity, AppState } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { THEME } from "../constants/Theme";
import { syncManager } from "../utils/syncManager";
import { checkBackendReachability } from "../utils/reachability";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, usePathname } from "expo-router";
import { useAuth } from "../context/AuthContext";

/**
 * A notification banner that shows when there are pending items to sync or the device is offline.
 */
export const OfflineBanner: React.FC = () => {
  const { isAuthenticated, isHydrating } = useAuth();
  const [pendingCount, setPendingCount] = useState(0);
  const [isOffline, setIsOffline] = useState(false);
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const failedReachabilityChecks = useRef(0);
  const offlineGraceUntil = useRef(0);
  const wasAuthenticated = useRef(false);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (isAuthenticated && !wasAuthenticated.current) {
      failedReachabilityChecks.current = 0;
      offlineGraceUntil.current = Date.now() + 8_000;
      setIsOffline(false);
      fadeAnim.setValue(0);
    }

    if (!isAuthenticated) {
      failedReachabilityChecks.current = 0;
      offlineGraceUntil.current = 0;
    }

    wasAuthenticated.current = isAuthenticated;
  }, [fadeAnim, isAuthenticated]);

  useEffect(() => {
    const checkStatus = async (nextCount?: number, forceReachability = false) => {
      if (isHydrating || !isAuthenticated) {
        setPendingCount(0);
        setIsOffline(false);
        fadeAnim.setValue(0);
        return;
      }

      const [isBackendReachable, count] = await Promise.all([
        checkBackendReachability(forceReachability),
        typeof nextCount === "number" ? Promise.resolve(nextCount) : syncManager.getQueueCount(),
      ]);

      if (isBackendReachable) {
        failedReachabilityChecks.current = 0;
      } else {
        failedReachabilityChecks.current += 1;
      }

      const isWithinLoginGrace = Date.now() < offlineGraceUntil.current;
      const nextOffline = !isWithinLoginGrace && failedReachabilityChecks.current >= 2;
      setPendingCount(count);
      setIsOffline(nextOffline);

      const shouldShow = count > 0 || nextOffline;
      Animated.timing(fadeAnim, {
        toValue: shouldShow ? 1 : 0,
        duration: 500,
        useNativeDriver: true,
      }).start();
    };

    const enteringAppSurface = !pathname.startsWith("/auth");
    void checkStatus(undefined, enteringAppSurface);
    const unsubscribe = syncManager.subscribe((count) => {
      void checkStatus(count);
    });
    const appStateSubscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void checkStatus(undefined, true);
      }
    });
    return () => {
      unsubscribe();
      appStateSubscription.remove();
    };
  }, [fadeAnim, isAuthenticated, isHydrating, pathname]);

  // Hide banner on Auth screens - Must be after all hooks
  if (pathname.startsWith("/auth") || isHydrating || !isAuthenticated) {
    return null;
  }

  const showBanner = pendingCount > 0 || isOffline;
  if (!showBanner) return null;

  const handlePress = () => {
    if (!isOffline && pendingCount > 0) {
      router.push("/(tabs)/settings");
    }
  };

  const Content = (
    <Animated.View style={[
      styles.container, 
      { opacity: fadeAnim, top: insets.top + 8 },
      isOffline ? styles.offlineContainer : styles.syncContainer
    ]}>
      <View style={styles.content}>
        <Ionicons 
          name={isOffline ? "wifi-outline" : "cloud-offline-outline"} 
          size={18} 
          color={THEME.on_primary} 
        />
        <Text style={styles.text}>
          {isOffline ? "Working Offline" : `${pendingCount} ${pendingCount === 1 ? "item" : "items"} pending sync`}
        </Text>
        {!isOffline && <Ionicons name="chevron-forward" size={14} color={THEME.on_primary} style={{ marginLeft: "auto" }} />}
      </View>
    </Animated.View>
  );

  if (!isOffline && pendingCount > 0) {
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
