import React from "react";
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Linking, ScrollView, RefreshControl } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { THEME } from "@/constants/Theme";
import { syncManager } from "../../utils/syncManager";
import { useToast } from "../../components/ToastProvider";
import { useFocusEffect, useRouter } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAuth } from "../../context/AuthContext";
import { logger } from "../../utils/logger";
import { checkBackendReachability } from "../../utils/reachability";
import { refreshAppState } from "../../utils/appRefresh";

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { logout, user } = useAuth();
  const [pendingCount, setPendingCount] = React.useState(0);
  const [syncing, setSyncing] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);
  const { showToast } = useToast();
  const privacyPolicyUrl = process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL?.trim();
  const termsUrl = process.env.EXPO_PUBLIC_TERMS_URL?.trim();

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
    const isReachable = await checkBackendReachability(true);
    if (!isReachable) {
      showToast("Cannot sync while offline. Please connect to the internet.", "error");
      return;
    }

    setSyncing(true);
    try {
      await syncManager.processQueue();
      await checkSyncQueue();
      showToast("Sync completed!", "success");
    } catch {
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
    } catch {
      showToast("Failed to clear sync queue", "error");
    }
  };

  const handleLogout = async () => {
    try {
      await logout();
      router.replace("/");
    } catch (e) {
      logger.error("Logout failed", e);
      showToast("Logout failed", "error");
    }
  };

  const handleClearCache = async () => {
    try {
      const keys = await AsyncStorage.getAllKeys();
      const cacheKeys = keys.filter(key => key.startsWith("pathify_cache_"));
      await AsyncStorage.multiRemove(cacheKeys);
      showToast("Cache cleared", "success");
    } catch {
      showToast("Failed to clear cache", "error");
    }
  };

  const openExternalLink = async (url: string | undefined, fallbackLabel: string) => {
    if (!url) {
      showToast(`${fallbackLabel} URL is not configured yet`, "info");
      return;
    }

    const supported = await Linking.canOpenURL(url);
    if (!supported) {
      showToast(`Could not open ${fallbackLabel.toLowerCase()}`, "error");
      return;
    }

    await Linking.openURL(url);
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshAppState();
      await Promise.all([checkSyncQueue(), loadSettings()]);
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 40 }]}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            void handleRefresh();
          }}
          tintColor={THEME.primary}
        />
      }
    >
      <View style={styles.header}>
        <View style={styles.avatarContainer}>
          <Ionicons name="settings-outline" size={100} color={THEME.primary} />
        </View>
        <Text style={styles.name}>Settings</Text>
        <Text style={styles.bio}>Manage your preferences and adventure data.</Text>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Account</Text>

        <View style={styles.infoCard}>
          <View style={styles.infoRow}>
            <Ionicons name="person-circle-outline" size={22} color={THEME.primary} />
            <View style={styles.infoBody}>
              <Text style={styles.infoLabel}>Signed in as</Text>
              <Text style={styles.infoValue}>{user?.email ?? "Unknown account"}</Text>
            </View>
          </View>
          <View style={styles.infoDivider} />
          <View style={styles.infoRow}>
            <Ionicons name="shield-checkmark-outline" size={22} color={THEME.secondary} />
            <View style={styles.infoBody}>
              <Text style={styles.infoLabel}>Session status</Text>
              <Text style={styles.infoValue}>Secure session active on this device</Text>
            </View>
          </View>
          <View style={styles.infoDivider} />
          <View style={styles.infoRow}>
            <Ionicons name="logo-google" size={20} color={THEME.primary} />
            <View style={styles.infoBody}>
              <Text style={styles.infoLabel}>Sign-in method</Text>
              <Text style={styles.infoValue}>Google account access</Text>
            </View>
          </View>
        </View>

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
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Developer</Text>
        <TouchableOpacity style={styles.menuItem} onPress={() => router.push("/debug/recorder-telemetry" as never)}>
          <Ionicons name="pulse-outline" size={24} color={THEME.on_surface} />
          <Text style={styles.menuText}>Recorder Telemetry</Text>
          <Ionicons name="chevron-forward" size={20} color={THEME.text_dim} />
        </TouchableOpacity>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Privacy & Permissions</Text>

        <View style={styles.infoCard}>
          <View style={styles.infoRowTop}>
            <Ionicons name="location-outline" size={22} color={THEME.primary} />
            <View style={styles.infoBody}>
              <Text style={styles.infoLabel}>Location access</Text>
              <Text style={styles.infoCopy}>
                Pathify uses your location to center the map, find nearby hikes, and record your route while you are on the move.
              </Text>
            </View>
          </View>
          <View style={styles.infoDivider} />
          <View style={styles.infoRowTop}>
            <Ionicons name="navigate-circle-outline" size={22} color={THEME.secondary} />
            <View style={styles.infoBody}>
              <Text style={styles.infoLabel}>Background location</Text>
              <Text style={styles.infoCopy}>
                Background access is only there so long hikes can keep tracking accurately if you lock the screen or switch apps.
              </Text>
            </View>
          </View>
          <View style={styles.infoDivider} />
          <View style={styles.infoRowTop}>
            <Ionicons name="cloud-upload-outline" size={22} color={THEME.primary} />
            <View style={styles.infoBody}>
              <Text style={styles.infoLabel}>Sync behavior</Text>
              <Text style={styles.infoCopy}>
                Recorded hikes, saved routes, and favorites sync to your Pathify account when you are online. Pending offline items stay on this device until they upload.
              </Text>
            </View>
          </View>
        </View>

        <TouchableOpacity
          style={styles.menuItem}
          onPress={() => {
            void Linking.openSettings();
          }}
        >
          <Ionicons name="locate-outline" size={24} color={THEME.on_surface} />
          <Text style={styles.menuText}>Manage Location Permissions</Text>
          <Ionicons name="open-outline" size={18} color={THEME.text_dim} />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.menuItem}
          onPress={() => {
            void openExternalLink(privacyPolicyUrl, "Privacy Policy");
          }}
        >
          <Ionicons name="document-text-outline" size={24} color={THEME.on_surface} />
          <Text style={styles.menuText}>Privacy Policy</Text>
          <Ionicons name="open-outline" size={18} color={THEME.text_dim} />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.menuItem}
          onPress={() => {
            void openExternalLink(termsUrl, "Terms");
          }}
        >
          <Ionicons name="document-outline" size={24} color={THEME.on_surface} />
          <Text style={styles.menuText}>Terms of Use</Text>
          <Ionicons name="open-outline" size={18} color={THEME.text_dim} />
        </TouchableOpacity>

        <TouchableOpacity style={[styles.menuItem, { marginTop: 20, borderBottomWidth: 0 }]} onPress={handleLogout}>
          <Ionicons name="log-out-outline" size={24} color={THEME.error} />
          <Text style={[styles.menuText, { color: THEME.error }]}>Log Out</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { 
    flex: 1, 
    backgroundColor: THEME.surface,
  },
  content: {
    paddingBottom: 120,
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
    paddingHorizontal: 24,
    marginBottom: 24,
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
    borderBottomColor: THEME.surface_container,
    justifyContent: "space-between",
  },
  menuText: { 
    fontFamily: THEME.fonts.title,
    fontSize: 16, 
    fontWeight: "600", 
    color: THEME.on_surface, 
    marginLeft: 15,
    flex: 1,
  },
  infoCard: {
    backgroundColor: THEME.surface_container_low,
    borderRadius: THEME.radius.lg,
    paddingHorizontal: 18,
    paddingVertical: 18,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: THEME.outline_low,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  infoRowTop: {
    flexDirection: "row",
    alignItems: "flex-start",
  },
  infoBody: {
    flex: 1,
    marginLeft: 12,
  },
  infoLabel: {
    fontFamily: THEME.fonts.title,
    fontSize: 13,
    textTransform: "uppercase",
    letterSpacing: 0.8,
    color: THEME.text_dim,
  },
  infoValue: {
    fontFamily: THEME.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    color: THEME.on_surface,
    marginTop: 4,
  },
  infoCopy: {
    fontFamily: THEME.fonts.body,
    fontSize: 14,
    lineHeight: 21,
    color: THEME.on_surface,
    marginTop: 4,
  },
  infoDivider: {
    height: 1,
    backgroundColor: THEME.outline_low,
    marginVertical: 14,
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
