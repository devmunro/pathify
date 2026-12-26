import React from "react";
import { AccountControls } from "@/components/AccountControls";
import { Platform, View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Linking, ScrollView, RefreshControl, Share } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { THEME } from "@/constants/Theme";
import { syncManager } from "../../utils/syncManager";
import { useToast } from "../../components/ToastProvider";
import { useFocusEffect, useRouter } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAuth } from "../../context/AuthContext";
import { logger } from "../../utils/logger";
import { refreshAppState } from "../../utils/appRefresh";
import type { SyncFailureItem, SyncQueueBreakdown } from "../../utils/syncManager";
import { useUnitPreferences } from "../../context/UnitPreferencesContext";

const EMPTY_SYNC_BREAKDOWN: SyncQueueBreakdown = {
  pending: 0,
  processing: 0,
  failed: 0,
  outstanding: 0,
};

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { logout, user } = useAuth();
  const { unitSystem, setUnitSystem } = useUnitPreferences();
  const ownerId = user?.id ?? null;
  const [pendingQueue, setPendingQueue] = React.useState<{
    ownerId: string | null;
    count: number;
    breakdown: SyncQueueBreakdown;
  }>({
    ownerId: null,
    count: 0,
    breakdown: EMPTY_SYNC_BREAKDOWN,
  });
  const pendingCount = pendingQueue.ownerId === ownerId ? pendingQueue.count : 0;
  const syncBreakdown = pendingQueue.ownerId === ownerId
    ? pendingQueue.breakdown
    : EMPTY_SYNC_BREAKDOWN;
  const [failedQueue, setFailedQueue] = React.useState<{
    ownerId: string | null;
    items: SyncFailureItem[];
  }>({ ownerId: null, items: [] });
  const failedItems = failedQueue.ownerId === ownerId ? failedQueue.items : [];
  const [failureActionId, setFailureActionId] = React.useState<string | null>(null);
  const [syncStorageUnavailableOwnerId, setSyncStorageUnavailableOwnerId] = React.useState<string | null>(null);
  const syncStorageUnavailable = syncStorageUnavailableOwnerId === ownerId;
  const [syncingOwnerId, setSyncingOwnerId] = React.useState<string | null>(null);
  const syncing = Boolean(ownerId && syncingOwnerId === ownerId);
  const [refreshingOwnerId, setRefreshingOwnerId] = React.useState<string | null>(null);
  const refreshing = Boolean(ownerId && refreshingOwnerId === ownerId);
  const [unitUpdate, setUnitUpdate] = React.useState<{
    ownerId: string;
    target: "metric" | "imperial";
  } | null>(null);
  const unitPreferenceUpdating = unitUpdate?.ownerId === ownerId;
  const activeOwnerId = React.useRef(ownerId);
  activeOwnerId.current = ownerId;
  const { showToast } = useToast();
  const privacyPolicyUrl = process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL?.trim();
  const termsUrl = process.env.EXPO_PUBLIC_TERMS_URL?.trim();

  const loadSettings = React.useCallback(async () => {
    // Other settings loads could go here
  }, []);

  const checkSyncQueue = React.useCallback(async (expectedOwnerId: string) => {
    try {
      const [breakdown, failures] = await Promise.all([
        syncManager.getQueueStatus(expectedOwnerId),
        syncManager.getFailures(expectedOwnerId),
      ]);
      if (activeOwnerId.current === expectedOwnerId) {
        setSyncStorageUnavailableOwnerId(null);
        setPendingQueue((current) =>
          current.ownerId === expectedOwnerId
            && current.count === breakdown.outstanding
            && current.breakdown.pending === breakdown.pending
            && current.breakdown.processing === breakdown.processing
            && current.breakdown.failed === breakdown.failed
            ? current
            : { ownerId: expectedOwnerId, count: breakdown.outstanding, breakdown }
        );
        setFailedQueue({ ownerId: expectedOwnerId, items: failures });
      }
    } catch (error) {
      logger.warn("Durable outbox status is unavailable", error);
      if (activeOwnerId.current === expectedOwnerId) {
        setSyncStorageUnavailableOwnerId(expectedOwnerId);
        setPendingQueue({
          ownerId: expectedOwnerId,
          count: 0,
          breakdown: EMPTY_SYNC_BREAKDOWN,
        });
        setFailedQueue({ ownerId: expectedOwnerId, items: [] });
      }
    }
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      if (ownerId) {
        void checkSyncQueue(ownerId);
      } else {
        setSyncStorageUnavailableOwnerId(null);
        setPendingQueue((current) =>
          current.ownerId === null && current.count === 0
            ? current
            : { ownerId: null, count: 0, breakdown: EMPTY_SYNC_BREAKDOWN }
        );
        setFailedQueue({ ownerId: null, items: [] });
      }
      void loadSettings();
    }, [checkSyncQueue, loadSettings, ownerId])
  );

  const handleSync = async () => {
    const expectedOwnerId = ownerId;
    if (!expectedOwnerId) {
      showToast("Sync failed: account changed", "error");
      return;
    }

    setSyncingOwnerId(expectedOwnerId);
    try {
      const result = await syncManager.processQueue(expectedOwnerId);
      if (activeOwnerId.current !== expectedOwnerId) return;
      await checkSyncQueue(expectedOwnerId);
      if (activeOwnerId.current !== expectedOwnerId) return;
      const message = result.status === "completed"
        ? `${result.synced} upload${result.synced === 1 ? "" : "s"} completed.`
        : result.status === "retry_scheduled"
          ? "Upload retry scheduled after a temporary connection failure."
          : result.status === "paused"
            ? "Uploads are waiting for the app to be active and online."
            : result.status === "blocked"
              ? result.reason === "unsupported_command"
                ? "Items are safely stored; their upload protocol is not available yet."
                : "Some stored uploads need attention before they can continue."
              : "Nothing is waiting to upload.";
      showToast(
        message,
        "info"
      );
    } catch {
      if (activeOwnerId.current === expectedOwnerId) {
        showToast("Sync failed. Check your connection.", "error");
      }
    } finally {
      setSyncingOwnerId((current) => current === expectedOwnerId ? null : current);
    }
  };

  const handleRetryFailure = async (failure: SyncFailureItem) => {
    const expectedOwnerId = ownerId;
    if (!expectedOwnerId || failureActionId) return;
    setFailureActionId(failure.id);
    try {
      const result = await syncManager.retryFailure(expectedOwnerId, failure.id);
      if (activeOwnerId.current !== expectedOwnerId) return;
      await checkSyncQueue(expectedOwnerId);
      if (activeOwnerId.current !== expectedOwnerId) return;
      showToast(
        result === "retried"
          ? "Upload queued for another safe attempt."
          : result === "unsupported"
            ? "This upload needs a newer supported protocol before it can retry."
            : "That failed upload is no longer waiting.",
        result === "retried" ? "success" : "info"
      );
    } catch (error) {
      logger.warn("Failed to retry durable outbox item", error);
      if (activeOwnerId.current === expectedOwnerId) {
        showToast("Could not queue that upload retry.", "error");
      }
    } finally {
      setFailureActionId((current) => current === failure.id ? null : current);
    }
  };

  const handleExportFailure = async (failure: SyncFailureItem) => {
    const expectedOwnerId = ownerId;
    if (!expectedOwnerId || failureActionId) return;
    setFailureActionId(failure.id);
    try {
      const message = await syncManager.getFailureExport(expectedOwnerId, failure.id);
      if (activeOwnerId.current !== expectedOwnerId) return;
      await Share.share({
        title: "Pathify failed upload",
        message,
      });
    } catch (error) {
      logger.warn("Failed to export durable outbox item", error);
      if (activeOwnerId.current === expectedOwnerId) {
        showToast("Could not export that failed upload.", "error");
      }
    } finally {
      setFailureActionId((current) => current === failure.id ? null : current);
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

  const handleUnitPreference = async (nextUnitSystem: "metric" | "imperial") => {
    const expectedOwnerId = ownerId;
    if (!expectedOwnerId || unitPreferenceUpdating || nextUnitSystem === unitSystem) return;

    setUnitUpdate({ ownerId: expectedOwnerId, target: nextUnitSystem });
    try {
      await setUnitSystem(nextUnitSystem);
      if (activeOwnerId.current === expectedOwnerId) {
        showToast(
          nextUnitSystem === "metric" ? "Metric units saved" : "Imperial units saved",
          "success"
        );
      }
    } catch (error) {
      logger.warn("Unit preference update failed", error);
      if (activeOwnerId.current === expectedOwnerId) {
        showToast("Could not save unit preference. Your previous setting is unchanged.", "error");
      }
    } finally {
      setUnitUpdate((current) => current?.ownerId === expectedOwnerId ? null : current);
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
    const expectedOwnerId = ownerId;
    if (!expectedOwnerId) return;

    setRefreshingOwnerId(expectedOwnerId);
    try {
      await refreshAppState(expectedOwnerId);
      if (activeOwnerId.current !== expectedOwnerId) return;
      await Promise.all([checkSyncQueue(expectedOwnerId), loadSettings()]);
    } finally {
      setRefreshingOwnerId((current) => current === expectedOwnerId ? null : current);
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

        {Platform.OS !== "web" && syncStorageUnavailable && (
          <View style={[styles.menuItem, styles.syncItem]}>
            <Ionicons name="warning-outline" size={24} color={THEME.error} />
            <View style={{ flex: 1, marginLeft: 15, gap: 2 }}>
              <Text style={[styles.menuText, { color: THEME.error, marginLeft: 0 }]}>
                Offline storage unavailable
              </Text>
              <Text style={styles.syncSubtext}>New offline changes cannot be saved safely.</Text>
            </View>
          </View>
        )}

        {pendingCount > 0 && !syncStorageUnavailable && (
          <View style={[styles.menuItem, styles.syncItem]}>
            <TouchableOpacity 
              style={{ flex: 1, flexDirection: "row", alignItems: "center" }} 
              onPress={handleSync}
              disabled={syncing}
            >
              <Ionicons
                name={syncBreakdown.failed > 0 ? "warning-outline" : "sync"}
                size={24}
                color={syncBreakdown.failed > 0 ? THEME.error : THEME.secondary}
              />
              <View style={{ flex: 1, marginLeft: 15, gap: 2 }}>
                <Text style={[
                  styles.menuText,
                  {
                    color: syncBreakdown.failed > 0 ? THEME.error : THEME.secondary,
                    marginLeft: 0,
                  },
                ]}>
                   {syncing
                     ? "Checking..."
                     : syncBreakdown.failed > 0
                       ? "Uploads Need Attention"
                       : "Uploads Waiting"}
                </Text>
                <Text style={styles.syncSubtext}>
                  {syncing
                    ? "Checking durable outbox status"
                    : `${syncBreakdown.pending} pending, ${syncBreakdown.processing} in progress, ${syncBreakdown.failed} failed`}
                </Text>
              </View>
              {syncing ? (
                <ActivityIndicator size="small" color={THEME.secondary} />
              ) : (
                <Ionicons name="cloud-offline-outline" size={20} color={THEME.secondary} />
              )}
            </TouchableOpacity>
          </View>
        )}

        {failedItems.map((failure) => {
          const isActing = failureActionId === failure.id;
          const failureLabel = failure.commandKind.replace(/_/g, " ");
          return (
            <View key={failure.id} style={styles.failureCard} testID={`sync-failure-${failure.id}`}>
              <View style={styles.failureHeader}>
                <Ionicons name="alert-circle-outline" size={20} color={THEME.error} />
                <Text style={styles.failureKind}>{failureLabel}</Text>
                <Text style={styles.failureAttempts}>
                  {failure.attemptCount} {failure.attemptCount === 1 ? "attempt" : "attempts"}
                </Text>
              </View>
              <Text style={styles.failureReason} numberOfLines={3}>
                {failure.retryable
                  ? failure.lastError.slice(0, 240)
                  : "Stored safely; this app version does not support its upload protocol yet."}
              </Text>
              <View style={styles.failureActions}>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`Export failed ${failureLabel} upload`}
                  style={styles.failureSecondaryAction}
                  disabled={Boolean(failureActionId)}
                  onPress={() => {
                    void handleExportFailure(failure);
                  }}
                >
                  <Ionicons name="share-outline" size={17} color={THEME.secondary} />
                  <Text style={styles.failureSecondaryText}>Export</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`Retry failed ${failureLabel} upload`}
                  accessibilityState={{ disabled: !failure.retryable || Boolean(failureActionId) }}
                  style={[
                    styles.failurePrimaryAction,
                    (!failure.retryable || Boolean(failureActionId)) && styles.disabledAction,
                  ]}
                  disabled={!failure.retryable || Boolean(failureActionId)}
                  onPress={() => {
                    void handleRetryFailure(failure);
                  }}
                >
                  {isActing ? (
                    <ActivityIndicator size="small" color={THEME.on_primary} />
                  ) : (
                    <Ionicons name="refresh-outline" size={17} color={THEME.on_primary} />
                  )}
                  <Text style={styles.failurePrimaryText}>
                    {failure.retryable ? "Retry" : "Unavailable"}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })}

        <Text style={styles.sectionTitle}>App Preferences</Text>

        <View style={styles.preferenceCard} accessibilityLabel="Measurement units">
          <View style={styles.preferenceHeader}>
            <Ionicons name="speedometer-outline" size={24} color={THEME.on_surface} />
            <View style={styles.preferenceHeaderCopy}>
              <Text style={styles.preferenceTitle}>Measurement Units</Text>
              <Text style={styles.preferenceDescription}>
                Choose how distance, elevation, and pace are displayed.
              </Text>
            </View>
            {unitPreferenceUpdating && (
              <ActivityIndicator
                testID="unit-preference-spinner"
                size="small"
                color={THEME.secondary}
              />
            )}
          </View>
          <View style={styles.unitChoices}>
            {([
              { value: "metric" as const, title: "Metric", detail: "Kilometres · metres" },
              { value: "imperial" as const, title: "Imperial", detail: "Miles · feet" },
            ]).map((choice) => {
              const selected = unitSystem === choice.value;
              return (
                <TouchableOpacity
                  key={choice.value}
                  accessibilityRole="radio"
                  accessibilityLabel={`Use ${choice.value} units`}
                  accessibilityHint={selected ? "Currently selected" : "Saves this unit preference to your account"}
                  accessibilityState={{
                    selected,
                    disabled: unitPreferenceUpdating,
                    busy: unitUpdate?.target === choice.value,
                  }}
                  disabled={unitPreferenceUpdating}
                  style={[
                    styles.unitChoice,
                    selected && styles.unitChoiceSelected,
                    unitPreferenceUpdating && styles.disabledAction,
                  ]}
                  onPress={() => {
                    void handleUnitPreference(choice.value);
                  }}
                >
                  <Ionicons
                    name={selected ? "radio-button-on" : "radio-button-off"}
                    size={20}
                    color={selected ? THEME.secondary : THEME.text_dim}
                  />
                  <View style={styles.unitChoiceCopy}>
                    <Text style={[styles.unitChoiceTitle, selected && styles.unitChoiceTitleSelected]}>
                      {choice.title}
                    </Text>
                    <Text style={styles.unitChoiceDetail}>{choice.detail}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
        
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
                Recorded hikes are kept in a durable on-device outbox. Saved routes and favorites currently require a connection; blocked legacy items remain on this device for review.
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

        {user?.id && <AccountControls key={user.id} owner={user.id} logout={handleLogout} />}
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
  preferenceCard: {
    backgroundColor: THEME.surface_container_low,
    borderRadius: THEME.radius.lg,
    borderWidth: 1,
    borderColor: THEME.outline_low,
    padding: 16,
    marginBottom: 10,
  },
  preferenceHeader: {
    flexDirection: "row",
    alignItems: "center",
  },
  preferenceHeaderCopy: {
    flex: 1,
    marginLeft: 12,
  },
  preferenceTitle: {
    fontFamily: THEME.fonts.title,
    fontSize: 16,
    fontWeight: "700",
    color: THEME.on_surface,
  },
  preferenceDescription: {
    fontFamily: THEME.fonts.body,
    fontSize: 12,
    lineHeight: 18,
    color: THEME.text_dim,
    marginTop: 2,
  },
  unitChoices: {
    flexDirection: "row",
    gap: 10,
    marginTop: 14,
  },
  unitChoice: {
    flex: 1,
    minHeight: 62,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: THEME.radius.md,
    borderWidth: 1,
    borderColor: THEME.outline_low,
    backgroundColor: THEME.surface_container_lowest,
  },
  unitChoiceSelected: {
    borderColor: THEME.secondary,
    backgroundColor: THEME.secondary_fixed,
  },
  unitChoiceCopy: {
    flex: 1,
    marginLeft: 8,
  },
  unitChoiceTitle: {
    fontFamily: THEME.fonts.title,
    fontSize: 13,
    fontWeight: "700",
    color: THEME.on_surface,
  },
  unitChoiceTitleSelected: {
    color: THEME.secondary,
  },
  unitChoiceDetail: {
    fontFamily: THEME.fonts.body,
    fontSize: 10,
    color: THEME.text_dim,
    marginTop: 2,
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
  },
  failureCard: {
    backgroundColor: THEME.surface_container_low,
    borderWidth: 1,
    borderColor: THEME.outline_low,
    borderRadius: THEME.radius.lg,
    padding: 16,
    marginBottom: 12,
  },
  failureHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  failureKind: {
    flex: 1,
    fontFamily: THEME.fonts.title,
    fontSize: 13,
    fontWeight: "800",
    color: THEME.on_surface,
    textTransform: "capitalize",
  },
  failureAttempts: {
    fontFamily: THEME.fonts.body,
    fontSize: 11,
    color: THEME.text_dim,
  },
  failureReason: {
    marginTop: 10,
    fontFamily: THEME.fonts.body,
    fontSize: 12,
    lineHeight: 18,
    color: THEME.text_dim,
  },
  failureActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 10,
    marginTop: 14,
  },
  failureSecondaryAction: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: THEME.radius.md,
    borderWidth: 1,
    borderColor: THEME.secondary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  failureSecondaryText: {
    fontFamily: THEME.fonts.title,
    fontWeight: "700",
    color: THEME.secondary,
  },
  failurePrimaryAction: {
    minHeight: 44,
    minWidth: 100,
    paddingHorizontal: 14,
    borderRadius: THEME.radius.md,
    backgroundColor: THEME.secondary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  failurePrimaryText: {
    fontFamily: THEME.fonts.title,
    fontWeight: "800",
    color: THEME.on_primary,
  },
  disabledAction: {
    opacity: 0.45,
  },
});
