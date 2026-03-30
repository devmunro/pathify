import React, { useEffect, useRef } from "react";
import { View, StyleSheet, TouchableOpacity, Text, Animated, Alert } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { THEME } from "../../constants/Theme";
import { ElevationSparkline } from "./ElevationSparkline";

interface MapControlsProps {
  /** Whether a hike is currently being recorded */
  isRecording: boolean;
  /** Whether the current recording is paused */
  isPaused: boolean;
  setIsPaused: (val: boolean) => void;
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
  isPlanning,
  setIsPlanning,
  isSnapToPath,
  setIsSnapToPath,
  showStatsBox,
  setShowStatsBox,
  mapBearing,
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
  elevationData,
  totalElevationGain,
  MapboxStyles,
  isStalled
}) => {
  const pulseAnim = useRef(new Animated.Value(1)).current;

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

  return (
    <>
      {status && (
        <View style={[styles.statusPill, { backgroundColor: status.color }]}>
          {isRecording && !isPaused && (
            <Animated.View 
              style={[
                styles.pulseDot, 
                { opacity: pulseAnim }
              ]} 
            />
          )}
          <Text style={styles.pillText}>{status.label}</Text>
        </View>
      )}

      {isStalled && (
        <View style={styles.stalledWarning}>
          <Ionicons name="location-outline" size={16} color={THEME.on_primary} />
          <Text style={styles.stalledText}>GPS STALLED / NO MOVEMENT</Text>
        </View>
      )}

      {(isRecording || isPlanning) && showStatsBox && (
        <View style={styles.statsOverlay}>
          <View style={styles.statItem}>
            <Text style={styles.statLabel}>DISTANCE</Text>
            <Text style={styles.statValue}>
              {(isPlanning ? planningStats.dist : (currentDistance / 1000)).toFixed(2)}km
            </Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            <Text style={styles.statLabel}>TIME</Text>
            <Text style={styles.statValue}>
              {isPlanning ? planningStats.time : formatTime(elapsedTime)}
            </Text>
          </View>
        </View>
      )}

      <View style={styles.topRightControls}>
        <TouchableOpacity style={styles.smallButton} onPress={resetNorth}>
          <View style={{ transform: [{ rotate: `${-mapBearing}deg` }], width: 24, height: 24, justifyContent: "center", alignItems: "center" }}>
            <View style={styles.northNeedle} />
            <View style={styles.southNeedle} />
          </View>
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.smallButton} 
          onPress={() => setMapStyle(mapStyle === MapboxStyles.Outdoors ? MapboxStyles.SatelliteStreet : MapboxStyles.Outdoors)}
        >
          <Ionicons name="layers" size={18} color={THEME.primary} />
        </TouchableOpacity>
        
        <TouchableOpacity style={styles.smallButton} onPress={centerOnUser}>
          <Ionicons name="locate" size={18} color={THEME.primary} />
        </TouchableOpacity>
        
        <TouchableOpacity 
          style={styles.smallButton} 
          onPress={() => setViewMode(viewMode === "2d" ? "3d" : "2d")}
        >
          <Ionicons name={viewMode === "2d" ? "map-outline" : "cube-outline"} size={18} color={THEME.primary} />
        </TouchableOpacity>
        
        {isRecording && (
          <>
            <TouchableOpacity style={styles.smallButton} onPress={() => setShowStatsBox(!showStatsBox)}>
              <Ionicons name={showStatsBox ? "eye-off" : "eye"} size={18} color={THEME.primary} />
            </TouchableOpacity>
            <TouchableOpacity 
              style={[styles.smallButton, { backgroundColor: THEME.error }]} 
              onLongPress={sendSOS} 
              delayLongPress={2000}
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
            <Text style={styles.guidedTitle}>Guided Hike Ready</Text>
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

        {isRecording && (
          <View style={styles.buttonRow}>
            <TouchableOpacity 
              style={[styles.button, { backgroundColor: isPaused ? THEME.success : THEME.secondary }]} 
              onPress={() => setIsPaused(!isPaused)}
            >
              <Text style={styles.buttonText}>{isPaused ? "Resume" : "Pause"}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.button, styles.stopBtn]} onPress={handleFinishPress}>
              <Text style={styles.buttonText}>Finish</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </>
  );
};

const styles = StyleSheet.create({
  statusPill: { 
    position: "absolute", 
    top: 140, 
    alignSelf: "center", 
    paddingHorizontal: 16, 
    paddingVertical: 10, 
    borderRadius: THEME.radius.full,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    shadowColor: THEME.on_surface,
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 4
  },
  pulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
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
    top: 190,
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
    top: 140, 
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
    top: 140, 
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
});
