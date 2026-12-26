import React, { useEffect, useRef } from "react";
import { View, StyleSheet, TouchableOpacity, Text, Animated, Alert } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { THEME } from "../../constants/Theme";
import type { RecordingGpsTelemetry, RecordingState } from "../../types/recordingState";
import type { RoutePlanningState } from "../../hooks/useRoutePlanning";
import type { OffRouteGuidanceStatus } from "../../utils/routeGuidance";
import { ElevationSparkline } from "./ElevationSparkline";
import { RecordingOperationalStatus } from "./RecordingOperationalStatus";
import { useUnitFormatter } from "../../context/UnitPreferencesContext";

interface MapControlsProps {
  /** Whether a hike is currently being recorded */
  isRecording: boolean;
  /** Blocks mutually exclusive start/planning actions during recorder reconciliation or startup. */
  isRecorderBusy: boolean;
  /** Visible and accessible copy for the current busy state. */
  recorderBusyLabel: string;
  /** Whether the current recording is paused */
  isPaused: boolean;
  setIsPaused: (val: boolean) => void;
  /** Whether the controls are locked to prevent accidental touches */
  isLocked: boolean;
  setIsLocked: (val: boolean) => void;
  /** Whether the user is in route planning mode */
  isPlanning: boolean;
  setIsPlanning: (val: boolean) => void;
  /** Whether planning waypoints use the routing service or direct segments */
  isSnapToPath: boolean;
  setIsSnapToPath: (val: boolean) => void;
  /** Truthful lifecycle for the current route request/geometry. */
  routePlanningState: RoutePlanningState;
  routePlanningMessage: string;
  isRouting: boolean;
  canSaveRoute: boolean;
  /** Whether the statistics overlay is visible */
  showStatsBox: boolean;
  setShowStatsBox: (val: boolean) => void;
  /** Current map rotation bearing in degrees */
  mapBearing: number;
  /** Current device magnetic heading */
  deviceHeading: number;
  /** Current camera view mode (flat or tilted) */
  viewMode: "2d" | "3d";
  setViewMode: (val: "2d" | "3d") => void;
  /** Current Mapbox style URI */
  mapStyle: any;
  setMapStyle: (val: any) => void;
  /** Camera control: jump to user location */
  centerOnUser: () => void;
  /** Camera control: align map to North */
  resetNorth: () => void;
  /** Trigger recording start */
  startRecording: () => void;
  /** Stop recording and show summary */
  finishRecording: () => void;
  /** Undo last planning waypoint */
  undoPlanning: () => void;
  /** Save planned route to database */
  onSaveRoute: () => void;
  /** Exit planning mode without saving */
  onCancelPlanning: () => void;
  /** Live planning stats */
  planningStats: { dist: number; time: string; durationMinutes: number };
  /** Live recording distance in meters */
  currentDistance: number;
  /** Live recording duration in seconds */
  elapsedTime: number;
  /** Current status label and color */
  status: { label: string; color: string } | null;
  /** Active guided route metadata */
  guidedRoute: any;
  guidedRouteTitle?: string | null;
  guidedDistanceKm?: number;
  setGuidedRoute: (val: any) => void;
  /** Invalid or unrouted geometry must never start guidance. */
  canStartGuidedRoute: boolean;
  guidedRouteUnavailableReason: string;
  /** Guided route distance left in km */
  guidedRemainingDistanceKm?: number;
  /** Guided route completion percentage */
  guidedProgressPercent?: number;
  /** Distance from current user position to guided route in meters */
  guidedDistanceToRouteM?: number | null;
  /** Accuracy-aware status of the hiker relative to the expected route corridor. */
  guidanceStatus: OffRouteGuidanceStatus;
  guidanceStatusReason: string;
  shouldOfferRejoin: boolean;
  /** Recenter the camera on the trail context */
  recenterGuidedRoute?: () => void;
  /** Toggle live sharing for the active recording */
  onToggleLiveShare?: () => void;
  /** Whether the current recording is live shared */
  isLiveSharing?: boolean;
  /** Route elevation profile data */
  elevationData: number[];
  /** Total elevation gain in meters */
  totalElevationGain: number;
  /** Mapbox style configuration */
  MapboxStyles: any;
  /** Canonical lifecycle plus independent recorder health dimensions. */
  recordingState: RecordingState;
  /** Last accepted GPS fix and background capability. */
  gpsTelemetry: RecordingGpsTelemetry;
  /** A recovered tracking gap remains visible after recording resumes. */
  hasInterruptionNotice: boolean;
  /** Current recorder command failure, retained until the next retry. */
  commandError: string | null;
  /** Injected clock used to age the last reliable fix deterministically. */
  operationalNowMs: number;
}

/**
 * Interactive controls for the map screen, including recording, planning, and camera tools.
 */
export const MapControls: React.FC<MapControlsProps> = ({
  isRecording,
  isRecorderBusy,
  recorderBusyLabel,
  isPaused,
  setIsPaused,
  isLocked,
  setIsLocked,
  isPlanning,
  setIsPlanning,
  isSnapToPath,
  setIsSnapToPath,
  routePlanningState,
  routePlanningMessage,
  isRouting,
  canSaveRoute,
  showStatsBox,
  setShowStatsBox,
  mapBearing,
  deviceHeading,
  viewMode,
  setViewMode,
  mapStyle,
  setMapStyle,
  centerOnUser,
  resetNorth,
  startRecording,
  finishRecording,
  undoPlanning,
  onSaveRoute,
  onCancelPlanning,
  planningStats,
  currentDistance,
  elapsedTime,
  status,
  guidedRoute,
  guidedRouteTitle,
  guidedDistanceKm,
  setGuidedRoute,
  canStartGuidedRoute,
  guidedRouteUnavailableReason,
  guidedRemainingDistanceKm,
  guidedProgressPercent,
  guidedDistanceToRouteM,
  guidanceStatus,
  guidanceStatusReason,
  shouldOfferRejoin,
  recenterGuidedRoute,
  onToggleLiveShare,
  isLiveSharing,
  elevationData,
  totalElevationGain,
  MapboxStyles,
  recordingState,
  gpsTelemetry,
  hasInterruptionNotice,
  commandError,
  operationalNowMs,
}) => {
  const insets = useSafeAreaInsets();
  const formatter = useUnitFormatter();
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const floatingTop = insets.top + 88;
  const stalledTop = insets.top + 136;
  const recordingPanelBottom = insets.bottom + 28;
  const recordingControlsBottom = insets.bottom + 248;
  const operationalTop = isRecording ? floatingTop : stalledTop;
  const recordingHeaderClearance = showStatsBox ? 144 : 84;
  const guidedPanelClearance = guidedRoute
    ? 12 + 72
      + (guidedDistanceToRouteM !== null && guidedDistanceToRouteM !== undefined ? 24 : 0)
      + 72
    : 0;
  const operationalBottom = isRecording
    ? recordingPanelBottom + recordingHeaderClearance + guidedPanelClearance + 16
    : insets.bottom + 132;
  const guidanceStatusLabel = guidanceStatus === "on_route"
    ? "On Trail"
    : guidanceStatus === "off_route"
      ? "Off Trail"
      : guidanceStatus === "recovering"
        ? "Rejoining Trail"
        : guidanceStatus === "checking"
          ? "Checking Position"
          : "Trail Position Unknown";
  const guidanceStatusColor = guidanceStatus === "on_route"
    ? THEME.success
    : guidanceStatus === "off_route"
      ? THEME.error
      : guidanceStatus === "unknown"
        ? THEME.outline_variant
        : THEME.secondary;
  const guidanceStatusTextColor = guidanceStatus === "unknown"
    ? THEME.on_surface
    : THEME.on_primary;

  useEffect(() => {
    if (isRecording && !isPaused) {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 0.4,
            duration: 1000,
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 1000,
            useNativeDriver: true,
          }),
        ])
      ).start();
    } else {
      pulseAnim.setValue(1);
    }
  }, [isRecording, isPaused, pulseAnim]);

  const handleFinishPress = () => {
    Alert.alert(
      "Finish Hike?",
      "Are you sure you want to end your recording and see your results?",
      [
        { text: "Cancel", style: "cancel" },
        { 
          text: "Finish & Save", 
          style: "default",
          onPress: finishRecording 
        },
      ]
    );
  };

  const handleUnlock = () => {
    setIsLocked(false);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  return (
    <>

      <RecordingOperationalStatus
        recordingState={recordingState}
        gpsTelemetry={gpsTelemetry}
        hasInterruptionNotice={hasInterruptionNotice}
        commandError={commandError}
        nowMs={operationalNowMs}
        style={{ top: operationalTop, bottom: operationalBottom }}
      />

      {isRecording && (
        <View
          testID="recording-bottom-stack"
          style={[styles.recordingBottomStack, { bottom: recordingPanelBottom }]}
        >
          {guidedRoute && (
            <View testID="guided-recording-panel" style={styles.guidedTrackingPanel}>
              <View style={styles.guidedTrackingRow}>
                <Text style={styles.guidedTrackingLabel}>Trail Left</Text>
                <Text style={styles.guidedTrackingValue}>
                  {formatter.distanceKilometers(guidedRemainingDistanceKm ?? 0, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  }).text}
                </Text>
              </View>
              <View style={styles.guidedTrackingRow}>
                <Text style={styles.guidedTrackingLabel}>Progress</Text>
                <Text style={styles.guidedTrackingValue}>{Math.round(guidedProgressPercent || 0)}%</Text>
              </View>
              {guidedDistanceToRouteM !== null && guidedDistanceToRouteM !== undefined && (
                <View style={styles.guidedTrackingRow}>
                  <Text style={styles.guidedTrackingLabel}>Distance To Trail</Text>
                  <Text style={styles.guidedTrackingValue}>
                    {formatter.shortDistanceMeters(guidedDistanceToRouteM).text}
                  </Text>
                </View>
              )}
              <View
                testID="guided-route-status"
                style={styles.guidanceStatusContainer}
              >
                <View style={styles.offRouteRow}>
                  <View
                    style={[styles.offRouteBadge, { backgroundColor: guidanceStatusColor }]}
                    accessible
                    accessibilityRole="text"
                    accessibilityLiveRegion="polite"
                    accessibilityLabel={`Guidance status: ${guidanceStatusLabel}. ${guidanceStatusReason}`}
                  >
                    <Ionicons
                      name={guidanceStatus === "on_route" ? "checkmark-circle-outline" : "warning-outline"}
                      size={14}
                      color={guidanceStatusTextColor}
                    />
                    <Text style={[styles.offRouteText, { color: guidanceStatusTextColor }]}>
                      {guidanceStatusLabel}
                    </Text>
                  </View>
                  {shouldOfferRejoin && recenterGuidedRoute && (
                    <TouchableOpacity
                      style={styles.rejoinButton}
                      onPress={recenterGuidedRoute}
                      accessibilityRole="button"
                      accessibilityLabel="Show route rejoin context"
                      accessibilityHint={guidanceStatusReason}
                    >
                      <Ionicons name="map-outline" size={14} color={THEME.primary} />
                      <Text style={styles.rejoinButtonText}>Show Rejoin</Text>
                    </TouchableOpacity>
                  )}
                </View>
                <Text style={styles.guidanceStatusReason} numberOfLines={2}>
                  {guidanceStatusReason}
                </Text>
              </View>
            </View>
          )}
          <View
            testID="recording-header"
            style={[styles.topHeader, styles.recordingHeader, styles.recordingHeaderStacked]}
          >
          <View style={[styles.headerTopRow, !showStatsBox && styles.headerTopRowCompact]}>
            <View style={styles.headerLeft}>
              <View
                style={[styles.statusPillSmall, { backgroundColor: status?.color || THEME.success }]}
                accessible
                accessibilityRole="text"
                accessibilityLabel={`Hike lifecycle: ${status?.label ?? (isPaused ? "paused" : "recording")}`}
              >
                {!isPaused && (
                  <Animated.View 
                    style={[
                      styles.pulseDot, 
                      { opacity: pulseAnim }
                    ]} 
                  />
                )}
                <Text style={styles.pillTextSmall}>{status?.label ?? (isPaused ? "PAUSED" : "RECORDING")}</Text>
              </View>
            </View>
            <View style={styles.headerButtons}>
              {!isLocked && (
                <>
                  <TouchableOpacity 
                    style={[styles.headerBtn, { backgroundColor: isPaused ? THEME.success : THEME.secondary }]} 
                    onPress={() => setIsPaused(!isPaused)}
                    accessibilityRole="button"
                    accessibilityLabel={isPaused ? "Resume hike recording" : "Pause hike recording"}
                    accessibilityHint={isPaused
                      ? "Starts a new recorded segment after the pause"
                      : "Stops collecting route movement until you resume"}
                  >
                    <Ionicons name={isPaused ? "play" : "pause"} size={18} color={THEME.on_primary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.headerBtn, { backgroundColor: THEME.error }]}
                    onPress={handleFinishPress}
                    accessibilityRole="button"
                    accessibilityLabel="Finish hike recording"
                    accessibilityHint="Opens a confirmation before saving the local hike"
                  >
                    <Ionicons name="stop" size={18} color={THEME.on_primary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.headerBtn, { backgroundColor: isLiveSharing ? THEME.primary : THEME.surface_container_high }]}
                    onPress={onToggleLiveShare}
                    accessibilityRole="button"
                    accessibilityLabel={isLiveSharing ? "Stop Live Share" : "Start Live Share"}
                    accessibilityState={{ selected: Boolean(isLiveSharing) }}
                  >
                    <Ionicons
                      name={isLiveSharing ? "radio" : "share-social-outline"}
                      size={18}
                      color={isLiveSharing ? THEME.on_primary : THEME.primary}
                    />
                  </TouchableOpacity>
                </>
              )}
            </View>
          </View>
          {showStatsBox && (
            <View style={styles.headerStatsRow}>
              <View style={styles.mainStat}>
                <Text style={styles.headerStatLabel}>DISTANCE</Text>
                <Text style={styles.headerStatValue}>
                  {formatter.distanceMeters(currentDistance, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  }).value}
                  <Text style={styles.statUnit}>
                    {formatter.distanceMeters(currentDistance).unit}
                  </Text>
                </Text>
              </View>
              <View style={styles.statSeparator} />
              <View style={styles.mainStat}>
                <Text style={styles.headerStatLabel}>DURATION</Text>
                <Text style={styles.headerStatValue}>{formatter.elapsedTime(elapsedTime)}</Text>
              </View>
              {elevationData.length > 2 && (
                <>
                  <View style={styles.statSeparator} />
                  <View style={styles.elevationStat}>
                    <ElevationSparkline
                      elevationData={elevationData}
                      totalElevationGain={totalElevationGain}
                      hideHeader={true}
                    />
                  </View>
                </>
              )}
            </View>
          )}
          </View>
        </View>
      )}

      {!isRecording && status && (
        <View style={[styles.statusPill, { backgroundColor: status.color, top: floatingTop }]}>
          <Text style={styles.pillText}>{status.label}</Text>
        </View>
      )}

      {isPlanning && showStatsBox && (
        <View style={[styles.statsOverlay, { top: floatingTop }]}>
          <View style={styles.statItem}>
            <Text style={styles.statLabel}>DISTANCE</Text>
            <Text style={styles.statValue}>
              {formatter.distanceKilometers(planningStats.dist, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              }).text}
            </Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            <Text style={styles.statLabel}>TIME</Text>
            <Text style={styles.statValue}>
              {formatter.durationMinutes(planningStats.durationMinutes)}
            </Text>
          </View>
        </View>
      )}

      <View
        style={[
          styles.topRightControls,
          isRecording ? { bottom: recordingControlsBottom } : { top: floatingTop },
        ]}
      >
        <TouchableOpacity
          style={styles.smallButton}
          onPress={resetNorth}
          disabled={isLocked}
          accessibilityRole="button"
          accessibilityLabel="Reset map north"
          accessibilityState={{ disabled: isLocked }}
        >
          <View style={{ transform: [{ rotate: `${-mapBearing}deg` }], width: 24, height: 24, justifyContent: "center", alignItems: "center" }}>
            <View style={styles.northNeedle} />
            <View style={styles.southNeedle} />
          </View>
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.smallButton} 
          onPress={() => setMapStyle(mapStyle === MapboxStyles.Outdoors ? MapboxStyles.SatelliteStreet : MapboxStyles.Outdoors)}
          disabled={isLocked}
          accessibilityRole="button"
          accessibilityLabel="Change map style"
          accessibilityState={{ disabled: isLocked }}
        >
          <Ionicons name="layers" size={18} color={THEME.primary} />
        </TouchableOpacity>
        
        <TouchableOpacity
          style={styles.smallButton}
          onPress={centerOnUser}
          disabled={isLocked}
          accessibilityRole="button"
          accessibilityLabel="Center map on my location"
          accessibilityState={{ disabled: isLocked }}
        >
          <Ionicons name="locate" size={18} color={THEME.primary} />
        </TouchableOpacity>
        
        <TouchableOpacity 
          style={styles.smallButton} 
          onPress={() => setViewMode(viewMode === "2d" ? "3d" : "2d")}
          disabled={isLocked}
          accessibilityRole="button"
          accessibilityLabel={viewMode === "2d" ? "Switch map to 3D view" : "Switch map to 2D view"}
          accessibilityState={{ disabled: isLocked }}
        >
          <Ionicons name={viewMode === "2d" ? "map-outline" : "cube-outline"} size={18} color={THEME.primary} />
          <Text style={styles.viewModeText}>{viewMode.toUpperCase()}</Text>
        </TouchableOpacity>
        
        {isRecording && (
          <>
            <TouchableOpacity 
              style={[styles.smallButton, isLocked && { backgroundColor: THEME.primary }]} 
              onPress={() => {
                if (!isLocked) {
                  setIsLocked(true);
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                }
              }}
              onLongPress={() => {
                if (isLocked) handleUnlock();
              }}
              delayLongPress={1500}
              accessibilityRole="button"
              accessibilityLabel={isLocked ? "Recording controls locked" : "Lock recording controls"}
              accessibilityHint={isLocked
                ? "Double tap to unlock recording controls"
                : "Prevents accidental recorder actions"}
              accessibilityState={{ selected: isLocked }}
              onAccessibilityTap={() => {
                if (isLocked) handleUnlock();
                else setIsLocked(true);
              }}
            >
              <Ionicons 
                name={isLocked ? "lock-closed" : "lock-open-outline"} 
                size={18} 
                color={isLocked ? THEME.on_primary : THEME.primary} 
              />
              {isLocked && <Text style={[styles.viewModeText, { color: THEME.on_primary }]}>HOLD</Text>}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.smallButton}
              onPress={() => setShowStatsBox(!showStatsBox)}
              disabled={isLocked}
              accessibilityRole="button"
              accessibilityLabel={showStatsBox ? "Hide recording statistics" : "Show recording statistics"}
              accessibilityState={{ disabled: isLocked, expanded: showStatsBox }}
            >
              <Ionicons name={showStatsBox ? "eye-off" : "eye"} size={18} color={THEME.primary} />
            </TouchableOpacity>
          </>
        )}
      </View>

      <View style={styles.bottomControls}>
        {!isRecording && !isPlanning && !guidedRoute && (
          <View style={styles.buttonRow}>
            <TouchableOpacity
              style={[styles.button, styles.startBtn, isRecorderBusy && styles.disabledButton]}
              onPress={startRecording}
              disabled={isRecorderBusy}
              accessibilityRole="button"
              accessibilityLabel={isRecorderBusy ? recorderBusyLabel : "Record a hike"}
              accessibilityHint="Checks GPS and local storage before recording begins"
              accessibilityState={{ disabled: isRecorderBusy }}
            >
              <Text style={styles.buttonText}>{isRecorderBusy ? recorderBusyLabel : "Record Hike"}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.button, styles.planBtn, isRecorderBusy && styles.disabledButton]}
              onPress={() => setIsPlanning(true)}
              disabled={isRecorderBusy}
              accessibilityRole="button"
              accessibilityLabel={isRecorderBusy ? `${recorderBusyLabel}; route planning unavailable` : "Plan a route"}
              accessibilityState={{ disabled: isRecorderBusy }}
            >
              <Text style={styles.buttonText}>{isRecorderBusy ? "Please Wait" : "Plan Route"}</Text>
            </TouchableOpacity>
          </View>
        )}

        {isPlanning && (
          <View style={styles.planningPanel}>
            <View style={styles.planningHeader}>
              <View>
                <Text style={[styles.premiumLabel, { color: THEME.primary }]}>PLANNING ROUTE</Text>
                <Text style={[styles.premiumDistance, { color: THEME.on_surface }]}>
                  {formatter.distanceKilometers(planningStats.dist, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  }).text}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setIsSnapToPath(!isSnapToPath)}
                style={[styles.snapBadge, { backgroundColor: THEME.primary }]}
                accessibilityRole="switch"
                accessibilityLabel="Use online walking routing"
                accessibilityState={{ checked: isSnapToPath }}
              >
                <Ionicons name={isSnapToPath ? "trail-sign" : "analytics-outline"} size={14} color={THEME.on_primary} />
                <Text style={styles.snapText}>{isSnapToPath ? "WALKING ROUTE" : "DIRECT / UNROUTED"}</Text>
              </TouchableOpacity>
            </View>

            <Text
              testID="route-planning-message"
              style={[
                styles.routePlanningMessage,
                (routePlanningState === "unavailable" || routePlanningState === "direct_unrouted")
                  && styles.routePlanningWarning,
              ]}
              accessibilityRole="text"
              accessibilityLiveRegion="polite"
            >
              {routePlanningMessage}
            </Text>

            {elevationData.length > 0 && (
              <View style={styles.elevationInPanel}>
                <ElevationSparkline 
                  elevationData={elevationData} 
                  totalElevationGain={totalElevationGain} 
                />
              </View>
            )}

            <View style={styles.buttonRow}>
              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={onCancelPlanning}
                accessibilityRole="button"
                accessibilityLabel="Cancel route planning"
              >
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={undoPlanning}
                accessibilityRole="button"
                accessibilityLabel="Undo last waypoint"
              >
                <Ionicons name="arrow-undo" size={20} color={THEME.primary} />
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.primaryBtn,
                  { backgroundColor: THEME.primary },
                  (!canSaveRoute || isRouting) && styles.disabledButton,
                ]}
                onPress={onSaveRoute}
                disabled={!canSaveRoute || isRouting}
                accessibilityRole="button"
                accessibilityLabel={isRouting
                  ? "Calculating walking route"
                  : canSaveRoute ? "Save planned route" : "Save planned route unavailable"}
                accessibilityHint={!canSaveRoute
                  ? routePlanningMessage
                  : undefined}
                accessibilityState={{ disabled: !canSaveRoute || isRouting }}
              >
                <Text style={styles.primaryBtnText}>{isRouting ? "Routing…" : "Save Route"}</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {guidedRoute && !isRecording && (
          <View style={styles.planningPanel}>
            <Text numberOfLines={2} style={styles.guidedTitle}>
              {guidedRouteTitle?.trim() || "Route preview"}
            </Text>
            <View style={styles.guidedInfoRow}>
              <View style={styles.guidedInfoPill}>
                <Ionicons name="trail-sign-outline" size={14} color={THEME.primary} />
                <Text style={styles.guidedInfoText}>
                  {!canStartGuidedRoute ? guidedRouteUnavailableReason :
                    guidedDistanceKm == null ? "Distance unavailable" :
                    formatter.distanceKilometers(guidedDistanceKm, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  }).text + " total"}
                </Text>
              </View>
            </View>
            <View style={styles.buttonRow}>
              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={() => setGuidedRoute(null)}
                accessibilityRole="button"
                accessibilityLabel="Cancel guided hike"
              >
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.button,
                  { backgroundColor: THEME.success },
                  (isRecorderBusy || !canStartGuidedRoute) && styles.disabledButton,
                ]}
                onPress={startRecording}
                disabled={isRecorderBusy || !canStartGuidedRoute}
                accessibilityRole="button"
                accessibilityLabel={isRecorderBusy
                  ? recorderBusyLabel
                  : canStartGuidedRoute ? "Start guided hike" : "Start guided hike unavailable"}
                accessibilityHint={!canStartGuidedRoute ? guidedRouteUnavailableReason : undefined}
                accessibilityState={{ disabled: isRecorderBusy || !canStartGuidedRoute }}
              >
                <Text style={styles.buttonText}>
                  {isRecorderBusy ? recorderBusyLabel : canStartGuidedRoute ? "Start Hike" : "Route Unavailable"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

      </View>
    </>
  );
};

const styles = StyleSheet.create({
  lockOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(23, 52, 14, 0.92)", // Organic Forest Dark
    zIndex: 9999,
    justifyContent: "center",
    alignItems: "center",
  },
  lockContent: {
    alignItems: "center",
    padding: 40,
  },
  lockTitle: {
    fontFamily: THEME.fonts.display,
    fontSize: 32,
    color: "white",
    letterSpacing: 1,
    marginBottom: 8,
  },
  lockSubtitle: {
    fontFamily: THEME.fonts.body,
    fontSize: 14,
    color: THEME.outline_variant,
    textAlign: "center",
    marginBottom: 60,
  },
  unlockBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: THEME.surface,
    paddingHorizontal: 24,
    paddingVertical: 16,
    borderRadius: THEME.radius.full,
    elevation: 10,
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 10,
  },
  unlockText: {
    fontFamily: THEME.fonts.title,
    fontSize: 14,
    fontWeight: "900",
    color: THEME.primary,
  },
  unlockPulse: {
    shadowColor: THEME.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.5,
    shadowRadius: 10,
    elevation: 5,
  },
  statusPill: { 
    position: "absolute", 
    alignSelf: "center", 
    paddingHorizontal: 16, 
    paddingVertical: 10, 
    borderRadius: THEME.radius.full,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(23, 52, 14, 0.9)", // Solid brand color fallback
    shadowColor: THEME.on_surface,
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 4
  },
  topHeader: {
    position: "absolute",
    left: 20,
    right: 20,
    backgroundColor: "rgba(255, 255, 255, 0.95)",
    borderRadius: THEME.radius.lg,
    padding: 16,
    shadowColor: "#000",
    shadowOpacity: 0.1,
    shadowRadius: 15,
    elevation: 10,
    borderWidth: 1,
    borderColor: THEME.outline_variant,
    zIndex: 30,
  },
  recordingHeader: {
    left: 16,
    right: 16,
  },
  recordingBottomStack: {
    position: "absolute",
    left: 16,
    right: 16,
    gap: 12,
    zIndex: 30,
  },
  recordingHeaderStacked: {
    position: "relative",
    left: 0,
    right: 0,
  },
  headerTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  headerTopRowCompact: {
    marginBottom: 0,
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  statusPillSmall: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: THEME.radius.full,
  },
  pillTextSmall: {
    color: THEME.on_primary,
    fontSize: 10,
    fontFamily: THEME.fonts.title,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  headerButtons: {
    flexDirection: "row",
    gap: 8,
  },
  headerBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
    elevation: 2,
  },
  headerStatsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderTopWidth: 1,
    borderTopColor: THEME.outline_variant,
    paddingTop: 16,
  },
  mainStat: {
    flex: 1,
    alignItems: "flex-start",
  },
  headerStatLabel: {
    fontSize: 8,
    color: THEME.text_dim,
    fontFamily: THEME.fonts.title,
    fontWeight: "bold",
    marginBottom: 2,
  },
  headerStatValue: {
    fontSize: 20,
    color: THEME.primary,
    fontFamily: THEME.fonts.display,
  },
  statUnit: {
    fontSize: 12,
    color: THEME.text_dim,
  },
  statSeparator: {
    width: 1,
    height: 24,
    backgroundColor: THEME.outline_variant,
    marginHorizontal: 12,
  },
  elevationStat: {
    flex: 1.5,
  },
  viewModeText: {
    fontSize: 8,
    fontWeight: "bold",
    color: THEME.primary,
    marginTop: 2,
  },
  pulseDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: THEME.on_primary,
  },
  pillText: { 
    color: THEME.on_primary, 
    fontSize: 12, 
    fontFamily: THEME.fonts.title,
    fontWeight: "900",
    letterSpacing: 0.8,
    textTransform: "uppercase"
  },
  statsOverlay: { 
    position: "absolute", 
    left: 20, 
    right: 80, 
    backgroundColor: THEME.surface_container_lowest, 
    borderRadius: THEME.radius.lg, 
    padding: 12, 
    flexDirection: "row", 
    justifyContent: "space-around", 
    shadowColor: THEME.on_surface,
    shadowOpacity: 0.1, 
    shadowRadius: 12, 
    elevation: 6 
  },
  statItem: { alignItems: "center" },
  statLabel: { 
    fontSize: 8, 
    color: THEME.text_dim, 
    fontFamily: THEME.fonts.title,
    fontWeight: "bold",
    textTransform: "uppercase"
  },
  statValue: { 
    fontSize: 16, 
    fontFamily: THEME.fonts.display,
    color: THEME.primary 
  },
  statDivider: { 
    width: 1, 
    height: "80%", 
    backgroundColor: THEME.outline_variant,
    alignSelf: "center"
  },
  topRightControls: { 
    position: "absolute", 
    right: 20, 
    gap: 12 
  },
  smallButton: { 
    backgroundColor: THEME.surface_container_lowest, 
    width: 48, 
    height: 48, 
    borderRadius: 24, 
    justifyContent: "center", 
    alignItems: "center", 
    shadowColor: THEME.on_surface,
    shadowOpacity: 0.1, 
    shadowRadius: 6, 
    elevation: 3 
  },
  northNeedle: { 
    width: 0, 
    height: 0, 
    borderLeftWidth: 4, 
    borderRightWidth: 4, 
    borderBottomWidth: 10, 
    borderLeftColor: "transparent", 
    borderRightColor: "transparent", 
    borderBottomColor: THEME.error 
  },
  southNeedle: { 
    width: 0, 
    height: 0, 
    borderLeftWidth: 4, 
    borderRightWidth: 4, 
    borderTopWidth: 10, 
    borderLeftColor: "transparent", 
    borderRightColor: "transparent", 
    borderTopColor: THEME.outline_variant 
  },
  bottomControls: { 
    position: "absolute", 
    bottom: 40, 
    left: 20, 
    right: 20 
  },
  buttonRow: { 
    flexDirection: "row", 
    justifyContent: "space-between", 
    gap: 12 
  },
  button: { 
    flex: 1, 
    height: 54, 
    borderRadius: THEME.radius.lg, 
    justifyContent: "center", 
    alignItems: "center",
    elevation: 4,
    shadowColor: THEME.on_surface,
    shadowOpacity: 0.1,
    shadowRadius: 8
  },
  startBtn: { backgroundColor: THEME.success },
  planBtn: { backgroundColor: THEME.primary },
  disabledButton: { opacity: 0.55 },
  stopBtn: { backgroundColor: THEME.error },
  discardBtn: { backgroundColor: THEME.outline_variant },
  buttonText: { 
    color: THEME.on_primary, 
    fontFamily: THEME.fonts.title,
    fontWeight: "900", 
    fontSize: 14, 
    letterSpacing: 0.5 
  },
  
  planningPanel: { 
    backgroundColor: THEME.surface_container_lowest, 
    padding: 16, 
    borderRadius: THEME.radius.lg * 2, 
    gap: 12, 
    borderWidth: 1, 
    borderColor: THEME.outline_variant,
    shadowColor: THEME.on_surface,
    shadowOpacity: 0.1,
    shadowRadius: 15,
    elevation: 10
  },
  elevationInPanel: {
    marginBottom: 8,
    backgroundColor: THEME.surface_container,
    borderRadius: THEME.radius.md,
    padding: 12,
  },
  planningHeader: { 
    flexDirection: "row", 
    justifyContent: "space-between", 
    alignItems: "center", 
    marginBottom: 8 
  },
  premiumLabel: { 
    fontSize: 10, 
    fontFamily: THEME.fonts.title,
    fontWeight: "900", 
    letterSpacing: 1.2, 
    opacity: 0.6,
    textTransform: "uppercase"
  },
  premiumDistance: { 
    fontSize: 28, 
    fontFamily: THEME.fonts.display,
    color: THEME.primary
  },
  snapBadge: { 
    flexDirection: "row", 
    alignItems: "center", 
    gap: 6, 
    paddingHorizontal: 12, 
    paddingVertical: 8, 
    borderRadius: THEME.radius.full 
  },
  snapText: { 
    color: THEME.on_primary, 
    fontSize: 10, 
    fontFamily: THEME.fonts.title,
    fontWeight: "bold" 
  },
  primaryBtn: { 
    flex: 1, 
    height: 52, 
    borderRadius: THEME.radius.md, 
    justifyContent: "center", 
    alignItems: "center",
    elevation: 2
  },
  primaryBtnText: { 
    color: THEME.on_primary, 
    fontFamily: THEME.fonts.title,
    fontWeight: "700", 
    fontSize: 14 
  },
  secondaryBtn: { 
    flex: 1, 
    height: 52, 
    borderRadius: THEME.radius.md, 
    justifyContent: "center", 
    alignItems: "center", 
    backgroundColor: THEME.surface_container_high 
  },
  secondaryBtnText: { 
    color: THEME.text_dim, 
    fontFamily: THEME.fonts.title,
    fontWeight: "700", 
    fontSize: 14 
  },
  guidedTitle: { 
    fontSize: 12, 
    fontFamily: THEME.fonts.title,
    fontWeight: "bold", 
    color: THEME.primary,
    textAlign: "center",
    marginBottom: 8,
    textTransform: "uppercase"
  },
  routePlanningMessage: {
    color: THEME.text_dim,
    fontFamily: THEME.fonts.body,
    fontSize: 12,
    lineHeight: 17,
  },
  routePlanningWarning: {
    color: THEME.error,
  },
  guidedInfoRow: {
    flexDirection: "row",
    justifyContent: "center",
    marginBottom: 12,
  },
  guidedInfoPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: THEME.surface_container_high,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: THEME.radius.full,
  },
  guidedInfoText: {
    fontFamily: THEME.fonts.title,
    fontSize: 11,
    fontWeight: "700",
    color: THEME.primary,
  },
  guidedTrackingPanel: {
    marginTop: 12,
    backgroundColor: "rgba(255,255,255,0.96)",
    padding: 12,
    borderRadius: THEME.radius.lg,
    borderWidth: 1,
    borderColor: THEME.outline_variant,
    gap: 8,
  },
  guidedTrackingRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  guidedTrackingLabel: {
    fontFamily: THEME.fonts.title,
    fontSize: 10,
    fontWeight: "800",
    color: THEME.text_dim,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  guidedTrackingValue: {
    fontFamily: THEME.fonts.title,
    fontSize: 13,
    fontWeight: "800",
    color: THEME.primary,
  },
  offRouteBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: THEME.radius.full,
  },
  offRouteText: {
    fontFamily: THEME.fonts.title,
    fontSize: 10,
    fontWeight: "900",
    color: THEME.on_primary,
    textTransform: "uppercase",
  },
  offRouteRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  guidanceStatusContainer: {
    marginTop: 4,
    gap: 4,
  },
  guidanceStatusReason: {
    color: THEME.text_dim,
    fontFamily: THEME.fonts.body,
    fontSize: 10,
    lineHeight: 13,
  },
  rejoinButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: THEME.surface_container_high,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: THEME.radius.full,
    borderWidth: 1,
    borderColor: THEME.outline_variant,
  },
  rejoinButtonText: {
    fontFamily: THEME.fonts.title,
    fontSize: 10,
    fontWeight: "800",
    color: THEME.primary,
    textTransform: "uppercase",
  },
});
