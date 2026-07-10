import React, { useEffect, useRef } from "react";
import { View, StyleSheet, TouchableOpacity, Text, Animated, Alert } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { THEME } from "../../constants/Theme";
import { ElevationSparkline } from "./ElevationSparkline";

interface MapControlsProps {
  /** Whether a hike is currently being recorded */
  isRecording: boolean;
  /** Whether the current recording is paused */
  isPaused: boolean;
  setIsPaused: (val: boolean) => void;
  /** Whether the controls are locked to prevent accidental touches */
  isLocked: boolean;
  setIsLocked: (val: boolean) => void;
  /** Whether the user is in route planning mode */
  isPlanning: boolean;
  setIsPlanning: (val: boolean) => void;
  /** Whether planning waypoints should snap to trails */
  isSnapToPath: boolean;
  setIsSnapToPath: (val: boolean) => void;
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
  /** Emergency SOS trigger */
  sendSOS: () => void;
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
  planningStats: { dist: number; time: string };
  /** Live recording distance in meters */
  currentDistance: number;
  /** Live recording duration in seconds */
  elapsedTime: number;
  /** Time formatting utility */
  formatTime: (sec: number) => string;
  /** Current status label and color */
  status: { label: string; color: string } | null;
  /** Active guided route metadata */
  guidedRoute: any;
  setGuidedRoute: (val: any) => void;
  /** Guided route distance left in km */
  guidedRemainingDistanceKm?: number;
  /** Guided route completion percentage */
  guidedProgressPercent?: number;
  /** Distance from current user position to guided route in meters */
  guidedDistanceToRouteM?: number | null;
  /** Whether guided tracking currently thinks the hiker is off route */
  isOffRoute?: boolean;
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
  /** Whether the recording is likely stalled (no updates > 20s) */
  isStalled?: boolean;
}

/**
 * Interactive controls for the map screen, including recording, planning, and camera tools.
 */
export const MapControls: React.FC<MapControlsProps> = ({
  isRecording,
  isPaused,
  setIsPaused,
  isLocked,
  setIsLocked,
  isPlanning,
  setIsPlanning,
  isSnapToPath,
  setIsSnapToPath,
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
  sendSOS,
  startRecording,
  finishRecording,
  undoPlanning,
  onSaveRoute,
  onCancelPlanning,
  planningStats,
  currentDistance,
  elapsedTime,
  formatTime,
  status,
  guidedRoute,
  setGuidedRoute,
  guidedRemainingDistanceKm,
  guidedProgressPercent,
  guidedDistanceToRouteM,
  isOffRoute,
  recenterGuidedRoute,
  onToggleLiveShare,
  isLiveSharing,
  elevationData,
  totalElevationGain,
  MapboxStyles,
  isStalled
}) => {
  const insets = useSafeAreaInsets();
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const floatingTop = insets.top + 88;
  const stalledTop = insets.top + 136;
  const recordingPanelBottom = insets.bottom + 28;
  const recordingControlsBottom = insets.bottom + 248;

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
  }, [isRecording, isPaused]);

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

      {isRecording && showStatsBox && (
        <View style={[styles.topHeader, styles.recordingHeader, { bottom: recordingPanelBottom }]}>
          <View style={styles.headerTopRow}>
            <View style={styles.headerLeft}>
              <View style={[styles.statusPillSmall, { backgroundColor: status?.color || THEME.success }]}>
                {!isPaused && (
                  <Animated.View 
                    style={[
                      styles.pulseDot, 
                      { opacity: pulseAnim }
                    ]} 
                  />
                )}
                <Text style={styles.pillTextSmall}>{isPaused ? "PAUSED" : "RECORDING"}</Text>
              </View>
              <View style={styles.weatherItem}>
                <Ionicons name="sunny-outline" size={14} color={THEME.primary} />
                <Text style={styles.weatherText}>18°C • Clear</Text>
              </View>
            </View>
            <View style={styles.headerButtons}>
              {!isLocked && (
                <>
                  <TouchableOpacity 
                    style={[styles.headerBtn, { backgroundColor: isPaused ? THEME.success : THEME.secondary }]} 
                    onPress={() => setIsPaused(!isPaused)}
                  >
                    <Ionicons name={isPaused ? "play" : "pause"} size={18} color={THEME.on_primary} />
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.headerBtn, { backgroundColor: THEME.error }]} onPress={handleFinishPress}>
                    <Ionicons name="stop" size={18} color={THEME.on_primary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.headerBtn, { backgroundColor: isLiveSharing ? THEME.primary : THEME.surface_container_high }]}
                    onPress={onToggleLiveShare}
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
          <View style={styles.headerStatsRow}>
            <View style={styles.mainStat}>
              <Text style={styles.headerStatLabel}>DISTANCE</Text>
              <Text style={styles.headerStatValue}>{(currentDistance / 1000).toFixed(2)}<Text style={styles.statUnit}>km</Text></Text>
            </View>
            <View style={styles.statSeparator} />
            <View style={styles.mainStat}>
              <Text style={styles.headerStatLabel}>DURATION</Text>
              <Text style={styles.headerStatValue}>{formatTime(elapsedTime)}</Text>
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
        </View>
      )}

      {!isRecording && status && (
        <View style={[styles.statusPill, { backgroundColor: status.color, top: floatingTop }]}>
          <Text style={styles.pillText}>{status.label}</Text>
        </View>
      )}

      {isStalled && (
        <View style={[styles.stalledWarning, { top: stalledTop }]}>
          <Ionicons name="location-outline" size={16} color={THEME.on_primary} />
          <Text style={styles.stalledText}>GPS STALLED / NO MOVEMENT</Text>
        </View>
      )}

      {isPlanning && showStatsBox && (
        <View style={[styles.statsOverlay, { top: floatingTop }]}>
          <View style={styles.statItem}>
            <Text style={styles.statLabel}>DISTANCE</Text>
            <Text style={styles.statValue}>
              {planningStats.dist.toFixed(2)}km
            </Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            <Text style={styles.statLabel}>TIME</Text>
            <Text style={styles.statValue}>
              {planningStats.time}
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
        <TouchableOpacity style={styles.smallButton} onPress={resetNorth} disabled={isLocked}>
          <View style={{ transform: [{ rotate: `${-mapBearing}deg` }], width: 24, height: 24, justifyContent: "center", alignItems: "center" }}>
            <View style={styles.northNeedle} />
            <View style={styles.southNeedle} />
          </View>
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.smallButton} 
          onPress={() => setMapStyle(mapStyle === MapboxStyles.Outdoors ? MapboxStyles.SatelliteStreet : MapboxStyles.Outdoors)}
          disabled={isLocked}
        >
          <Ionicons name="layers" size={18} color={THEME.primary} />
        </TouchableOpacity>
        
        <TouchableOpacity style={styles.smallButton} onPress={centerOnUser} disabled={isLocked}>
          <Ionicons name="locate" size={18} color={THEME.primary} />
        </TouchableOpacity>
        
        <TouchableOpacity 
          style={styles.smallButton} 
          onPress={() => setViewMode(viewMode === "2d" ? "3d" : "2d")}
          disabled={isLocked}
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
            >
              <Ionicons 
                name={isLocked ? "lock-closed" : "lock-open-outline"} 
                size={18} 
                color={isLocked ? THEME.on_primary : THEME.primary} 
              />
              {isLocked && <Text style={[styles.viewModeText, { color: THEME.on_primary }]}>HOLD</Text>}
            </TouchableOpacity>

            <TouchableOpacity style={styles.smallButton} onPress={() => setShowStatsBox(!showStatsBox)} disabled={isLocked}>
              <Ionicons name={showStatsBox ? "eye-off" : "eye"} size={18} color={THEME.primary} />
            </TouchableOpacity>
            <TouchableOpacity 
              style={[styles.smallButton, { backgroundColor: THEME.error }]} 
              onLongPress={sendSOS} 
              delayLongPress={2000}
              disabled={isLocked}
            >
              <Ionicons name="warning" size={18} color={THEME.on_primary} />
            </TouchableOpacity>
          </>
        )}
      </View>

      <View style={styles.bottomControls}>
        {!isRecording && !isPlanning && !guidedRoute && (
          <View style={styles.buttonRow}>
            <TouchableOpacity style={[styles.button, styles.startBtn]} onPress={startRecording}>
              <Text style={styles.buttonText}>Record Hike</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.button, styles.planBtn]} onPress={() => setIsPlanning(true)}>
              <Text style={styles.buttonText}>Plan Route</Text>
            </TouchableOpacity>
          </View>
        )}

        {isPlanning && (
          <View style={styles.planningPanel}>
            <View style={styles.planningHeader}>
              <View>
                <Text style={[styles.premiumLabel, { color: THEME.primary }]}>PLANNING ROUTE</Text>
                <Text style={[styles.premiumDistance, { color: THEME.on_surface }]}>{(planningStats.dist).toFixed(2)} km</Text>
              </View>
              <TouchableOpacity onPress={() => setIsSnapToPath(!isSnapToPath)} style={[styles.snapBadge, { backgroundColor: THEME.primary }]}>
                <Ionicons name={isSnapToPath ? "trail-sign" : "analytics-outline"} size={14} color={THEME.on_primary} />
                <Text style={styles.snapText}>{isSnapToPath ? "SNAP TO TRAIL" : "OFF-ROAD"}</Text>
              </TouchableOpacity>
            </View>

            {elevationData.length > 0 && (
              <View style={styles.elevationInPanel}>
                <ElevationSparkline 
                  elevationData={elevationData} 
                  totalElevationGain={totalElevationGain} 
                />
              </View>
            )}

            <View style={styles.buttonRow}>
              <TouchableOpacity style={styles.secondaryBtn} onPress={onCancelPlanning}>
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.secondaryBtn} onPress={undoPlanning}>
                <Ionicons name="arrow-undo" size={20} color={THEME.primary} />
              </TouchableOpacity>
              <TouchableOpacity style={[styles.primaryBtn, { backgroundColor: THEME.primary }]} onPress={onSaveRoute}>
                <Text style={styles.primaryBtnText}>Save Route</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {guidedRoute && !isRecording && (
          <View style={styles.planningPanel}>
            <Text style={styles.guidedTitle}>Trail Preview Ready</Text>
            <View style={styles.guidedInfoRow}>
              <View style={styles.guidedInfoPill}>
                <Ionicons name="trail-sign-outline" size={14} color={THEME.primary} />
                <Text style={styles.guidedInfoText}>
                  {(guidedRemainingDistanceKm || 0).toFixed(2)} km route
                </Text>
              </View>
            </View>
            <View style={styles.buttonRow}>
              <TouchableOpacity style={styles.secondaryBtn} onPress={() => setGuidedRoute(null)}>
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.button, { backgroundColor: THEME.success }]} onPress={startRecording}>
                <Text style={styles.buttonText}>Start Hike</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {guidedRoute && isRecording && (
          <View style={styles.guidedTrackingPanel}>
            <View style={styles.guidedTrackingRow}>
              <Text style={styles.guidedTrackingLabel}>Trail Left</Text>
              <Text style={styles.guidedTrackingValue}>
                {(guidedRemainingDistanceKm || 0).toFixed(2)} km
              </Text>
            </View>
            <View style={styles.guidedTrackingRow}>
              <Text style={styles.guidedTrackingLabel}>Progress</Text>
              <Text style={styles.guidedTrackingValue}>{Math.round(guidedProgressPercent || 0)}%</Text>
            </View>
            {guidedDistanceToRouteM !== null && guidedDistanceToRouteM !== undefined && (
              <View style={styles.guidedTrackingRow}>
                <Text style={styles.guidedTrackingLabel}>Distance To Trail</Text>
                <Text style={styles.guidedTrackingValue}>{Math.round(guidedDistanceToRouteM)} m</Text>
              </View>
            )}
            {isOffRoute && (
              <View style={styles.offRouteRow}>
                <View style={styles.offRouteBadge}>
                  <Ionicons name="warning-outline" size={14} color={THEME.on_primary} />
                  <Text style={styles.offRouteText}>Off Trail</Text>
                </View>
                {recenterGuidedRoute && (
                  <TouchableOpacity style={styles.rejoinButton} onPress={recenterGuidedRoute}>
                    <Ionicons name="map-outline" size={14} color={THEME.primary} />
                    <Text style={styles.rejoinButtonText}>Back To Trail</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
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
  },
  recordingHeader: {
    left: 16,
    right: 16,
  },
  headerTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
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
  weatherItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  weatherText: {
    fontSize: 11,
    color: THEME.text_dim,
    fontFamily: THEME.fonts.title,
    fontWeight: "600",
  },
  headerButtons: {
    flexDirection: "row",
    gap: 8,
  },
  headerBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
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
  stalledWarning: {
    position: "absolute",
    alignSelf: "center",
    backgroundColor: THEME.error,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: THEME.radius.full,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    shadowColor: THEME.error,
    shadowOpacity: 0.3,
    shadowRadius: 5,
    elevation: 5,
  },
  stalledText: {
    color: THEME.on_primary,
    fontSize: 10,
    fontFamily: THEME.fonts.title,
    fontWeight: "800",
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
    marginTop: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: THEME.error,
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
    marginTop: 4,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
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
