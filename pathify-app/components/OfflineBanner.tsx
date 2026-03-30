import React, { useState, useEffect } from "react";
import { View, Text, StyleSheet, Animated, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { THEME } from "../constants/Theme";
import { syncManager } from "../utils/syncManager";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, usePathname } from "expo-router";

/**
 * A notification banner that shows when there are pending items to sync or the device is offline.
 */
export const OfflineBanner: React.FC = () => {
  const [pendingCount, setPendingCount] = useState(0);
  const [isOffline, setIsOffline] = useState(false);
  const fadeAnim = new Animated.Value(0);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pathname = usePathname();

  const checkConnectivity = async () => {
    try {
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
      await checkConnectivity();
      const count = await syncManager.getQueueCount();
      setPendingCount(count);
      
      const shouldShow = count > 0 || isOffline;
      Animated.timing(fadeAnim, {
        toValue: shouldShow ? 1 : 0,
        duration: 500,
        useNativeDriver: true,
      }).start();
    };

    const interval = setInterval(checkStatus, 5000);
    checkStatus();
    return () => clearInterval(interval);
  }, [isOffline]);

  // Hide banner on Auth screens - Must be after all hooks
  if (pathname.startsWith("/auth")) {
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
          {isOffline ? "Working Offline" : `${pendingCount} ${pendingCount === 1 ? "hike" : "hikes"} pending sync`}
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
