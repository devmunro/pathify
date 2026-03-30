import React from "react";
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { THEME } from "@/constants/Theme";
import { syncManager } from "../../utils/syncManager";
import { useToast } from "../../components/ToastProvider";
import { useFocusEffect, useRouter } from "expo-router";
import { api } from "../../utils/api";
import AsyncStorage from "@react-native-async-storage/async-storage";

export default function SettingsScreen() {
  const router = useRouter();
  const [pendingCount, setPendingCount] = React.useState(0);
  const [syncing, setSyncing] = React.useState(false);
  const { showToast } = useToast();

  const loadSettings = async () => {
    // Other settings loads could go here
  };

  const checkSyncQueue = async () => {
    const count = await syncManager.getQueueCount();
    setPendingCount(count);
  };

  useFocusEffect(
    React.useCallback(() => {
      checkSyncQueue();
      loadSettings();
    }, [])
  );

  const handleSync = async () => {
    // 1. Check Connectivity first
    let isOffline = false;
    try {
      const controller = new AbortController();
      const id = setTimeout(() => controller.abort(), 3000);
      await fetch("https://www.google.com", { method: 'HEAD', mode: 'no-cors', signal: controller.signal });
      clearTimeout(id);
    } catch (e) {
      isOffline = true;
    }

    if (isOffline) {
      showToast("Cannot sync while offline. Please connect to the internet.", "error");
      return;
    }

    setSyncing(true);
    try {
      await syncManager.processQueue();
      await checkSyncQueue();
      showToast("Sync completed!", "success");
    } catch (e) {
      showToast("Sync failed. Check your connection.", "error");
    } finally {
      setSyncing(false);
    }
  };

  const handleDeleteSync = async () => {
    try {
      await syncManager.clearQueue();
      await checkSyncQueue();
      showToast("Sync queue cleared", "success");
    } catch (e) {
      showToast("Failed to clear sync queue", "error");
    }
  };

  const handleLogout = async () => {
    try {
      await api.auth.logout();
      router.replace("/auth/signin");
    } catch (e) {
      showToast("Logout failed", "error");
    }
  };

  const handleClearCache = async () => {
    try {
      const keys = await AsyncStorage.getAllKeys();
      const cacheKeys = keys.filter(key => key.startsWith("pathify_cache_"));
      await AsyncStorage.multiRemove(cacheKeys);
      showToast("Cache cleared", "success");
    } catch (e) {
      showToast("Failed to clear cache", "error");
    }
  };


  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.avatarContainer}>
          <Ionicons name="settings-outline" size={100} color={THEME.primary} />
        </View>
        <Text style={styles.name}>Settings</Text>
        <Text style={styles.bio}>Manage your preferences and adventure data.</Text>
      </View>

      <View style={styles.section}>
        {pendingCount > 0 && (
          <View style={[styles.menuItem, styles.syncItem]}>
            <TouchableOpacity 
              style={{ flex: 1, flexDirection: "row", alignItems: "center" }} 
              onPress={handleSync}
              disabled={syncing}
            >
              <Ionicons name="sync" size={24} color={THEME.secondary} />
              <View style={{ flex: 1, marginLeft: 15, gap: 2 }}>
                <Text style={[styles.menuText, { color: THEME.secondary, marginLeft: 0 }]}>
                   {syncing ? "Syncing..." : "Pending Sync"}
                </Text>
                <Text style={styles.syncSubtext}>
                  {syncing ? "Uploading data to cloud" : `${pendingCount} items waiting to upload`}
                </Text>
              </View>
              {syncing ? (
                <ActivityIndicator size="small" color={THEME.secondary} />
              ) : (
                <Ionicons name="cloud-upload-outline" size={20} color={THEME.secondary} />
              )}
            </TouchableOpacity>
            
            {!syncing && (
              <TouchableOpacity 
                onPress={handleDeleteSync}
                style={{ marginLeft: 15, padding: 5 }}
              >
                <Ionicons name="trash-outline" size={20} color={THEME.error} />
              </TouchableOpacity>
            )}
          </View>
        )}

        <Text style={styles.sectionTitle}>App Preferences</Text>
        
        <TouchableOpacity style={styles.menuItem} onPress={() => showToast("Offline Map management coming soon!", "info")}>
          <Ionicons name="map-outline" size={24} color={THEME.on_surface} />
          <Text style={styles.menuText}>Offline Maps</Text>
          <Ionicons name="chevron-forward" size={20} color={THEME.text_dim} />
        </TouchableOpacity>

        <TouchableOpacity style={styles.menuItem} onPress={handleClearCache}>
          <Ionicons name="trash-outline" size={24} color={THEME.on_surface} />
          <Text style={styles.menuText}>Clear Cache</Text>
        </TouchableOpacity>

        <TouchableOpacity style={[styles.menuItem, { marginTop: 20, borderBottomWidth: 0 }]} onPress={handleLogout}>
          <Ionicons name="log-out-outline" size={24} color={THEME.error} />
          <Text style={[styles.menuText, { color: THEME.error }]}>Log Out</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { 
    flex: 1, 
    backgroundColor: THEME.surface, 
    paddingTop: 80 
  },
  header: { 
    alignItems: "center", 
    marginBottom: 40 
  },
  avatarContainer: { 
    marginBottom: 15 
  },
  name: { 
    fontFamily: THEME.fonts.display,
    fontSize: 28, 
    color: THEME.primary 
  },
  bio: { 
    fontFamily: THEME.fonts.body,
    fontSize: 16, 
    color: THEME.text_dim, 
    marginTop: 5 
  },
  section: { 
    paddingHorizontal: 24 
  },
  sectionTitle: {
    fontFamily: THEME.fonts.title,
    fontSize: 14,
    fontWeight: "700",
    color: THEME.text_dim,
    textTransform: "uppercase",
    letterSpacing: 1,
    marginBottom: 8,
    marginTop: 10,
  },
  menuItem: { 
    flexDirection: "row", 
    alignItems: "center", 
    paddingVertical: 18, 
    borderBottomWidth: 1, 
    borderBottomColor: THEME.surface_container 
  },
  menuText: { 
    fontFamily: THEME.fonts.title,
    fontSize: 16, 
    fontWeight: "600", 
    color: THEME.on_surface, 
    marginLeft: 15 
  },
  syncItem: {
    backgroundColor: THEME.surface_container_low,
    paddingHorizontal: 20,
    paddingVertical: 24, // Increased from 18 (inherited)
    borderRadius: THEME.radius.lg,
    marginBottom: 20,
    borderBottomWidth: 0,
    elevation: 2,
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowRadius: 10,
  },
  syncSubtext: {
    fontFamily: THEME.fonts.body,
    fontSize: 12,
    color: THEME.text_dim,
  }
});
