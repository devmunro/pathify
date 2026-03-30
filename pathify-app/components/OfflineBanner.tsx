import React, { useState, useEffect } from "react";
import { View, Text, StyleSheet, Animated } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { THEME } from "../constants/Theme";
import { syncManager } from "../utils/syncManager";

/**
 * A notification banner that shows when there are pending items to sync or the device is offline.
 */
export const OfflineBanner: React.FC = () => {
  const [pendingCount, setPendingCount] = useState(0);
  const [isOffline, setIsOffline] = useState(false);
  const fadeAnim = new Animated.Value(0);

  const checkConnectivity = async () => {
    try {
      // Use a fast timeout for checking connectivity
      const controller = new AbortController();
      const id = setTimeout(() => controller.abort(), 3000);
      
      await fetch("https://www.google.com", { 
        method: 'HEAD', 
        mode: 'no-cors',
        signal: controller.signal 
      });
      clearTimeout(id);
      setIsOffline(false);
    } catch (e) {
      setIsOffline(true);
    }
  };

  useEffect(() => {
    const checkStatus = async () => {
      // 1. Check Connectivity
      await checkConnectivity();

      // 2. Check Pending Queue
      const count = await syncManager.getQueueCount();
      setPendingCount(count);
      
      const shouldShow = count > 0 || isOffline;
      Animated.timing(fadeAnim, {
        toValue: shouldShow ? 1 : 0,
        duration: 500,
        useNativeDriver: true,
      }).start();
    };

    // Check periodically
    const interval = setInterval(checkStatus, 5000);
    checkStatus();

    return () => clearInterval(interval);
  }, [isOffline]);

  const showBanner = pendingCount > 0 || isOffline;
  if (!showBanner) return null;

  return (
    <Animated.View style={[
      styles.container, 
      { opacity: fadeAnim },
      isOffline ? styles.offlineContainer : styles.syncContainer
    ]}>
      <View style={styles.content}>
        <Ionicons 
          name={isOffline ? "wifi-outline" : "cloud-offline-outline"} 
          size={16} 
          color={THEME.on_primary} 
        />
        <Text style={styles.text}>
          {isOffline ? "Working Offline" : `${pendingCount} ${pendingCount === 1 ? "hike" : "hikes"} pending sync`}
        </Text>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    top: 50,
    left: 20,
    right: 20,
    zIndex: 1000,
  },
  content: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
    borderRadius: 20,
    gap: 8,
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 5,
    elevation: 5,
  },
  offlineContainer: {
    backgroundColor: THEME.error,
    paddingHorizontal: 20,
  },
  syncContainer: {
    backgroundColor: THEME.secondary,
  },
  text: {
    color: THEME.on_primary,
    fontFamily: THEME.fonts.title,
    fontSize: 12,
    fontWeight: "700",
  },
});
