import React, { useEffect, useState, useRef, useMemo, useCallback } from "react";
import { View, StyleSheet, Alert } from "react-native";
import Mapbox, {
  MapView,
  Camera,
  ShapeSource,
  LineLayer,
  Terrain,
  RasterDemSource,
  SkyLayer,
  UserLocation,
  LocationPuck,
  Atmosphere,
  HillshadeLayer,
  CircleLayer,
  FillExtrusionLayer,
} from "@rnmapbox/maps";
import * as Location from "expo-location";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useFocusEffect } from "expo-router";
import { useToast } from "../../components/ToastProvider";

// Sub-components
import { SaveHikeModal } from "../../components/map/SaveHikeModal";
import { MapControls } from "../../components/map/MapControls";
import { MapViewLayer } from "../../components/map/MapViewLayer";
import { PlanningLayer } from "../../components/map/PlanningLayer";
import { RecordingLayer } from "../../components/map/RecordingLayer";
import { GuidedRouteLayer } from "../../components/map/GuidedRouteLayer";

// Hooks
import { useHikeRecording } from "../../hooks/useHikeRecording";
import { useRoutePlanning } from "../../hooks/useRoutePlanning";

// Utilities
import { transformPath, formatTime, getDistance } from "../../utils/geo";
import { THEME } from "@/constants/Theme";
import { logger } from "@/utils/logger";

// Initialize Mapbox
const MAPBOX_TOKEN = process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN || "";
Mapbox.setAccessToken(MAPBOX_TOKEN);

const initialCenter = [-2.103, 54.5582];

/**
 * Core Map interface for Pathify.
 * Orchestrates recording, planning, and guided navigation layers via specialized hooks.
 */
export default function MapScreen() {
  const params = useLocalSearchParams();
  const { showToast } = useToast();
  
  // Local UI State
  const [isStyleLoaded, setIsStyleLoaded] = useState(false);
  const [mapStyle, setMapStyle] = useState(Mapbox.StyleURL.Outdoors);
  const [viewMode, setViewMode] = useState<"2d" | "3d">("3d");
  const [showStatsBox, setShowStatsBox] = useState(true);
  const [mapBearing, setMapBearing] = useState(0);
  
  const mapRef = useRef<Mapbox.MapView>(null);
  const cameraRef = useRef<Camera>(null);
  
  const [deviceHeading, setDeviceHeading] = useState(0);
  const [currentZoom, setCurrentZoom] = useState(18);
  const [hasForegroundLocation, setHasForegroundLocation] = useState(false);

  useEffect(() => {
    let subscription: any;
    const startHeadingWatch = async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      setHasForegroundLocation(status === "granted");
      if (status !== 'granted') return;
      subscription = await Location.watchHeadingAsync((data) => {
        setDeviceHeading(data.magHeading);
      });
    };
    startHeadingWatch();
    return () => subscription?.remove();
  }, []);

  // Custom Hooks
  const {
    isRecording,
    isPaused,
    setIsPaused,
    isLocked,
    setIsLocked,
    recordedRoute,
    currentDistance,
    elapsedTime,
    totalElevationGain: recordingElevationGain,
    startRecording: contextStart,
    finishRecording,
    sendSOS,
    lastUpdateTime
  } = useHikeRecording();

  const {
    isPlanning,
    setIsPlanning,
    isSnapToPath,
    setIsSnapToPath,
    plannedRoute,
    planningSegments,
    elevationData,
    totalElevationGain: planningElevationGain,
    planningStats,
    addWaypoint,
    undoPlanning,
    resetPlanning
  } = useRoutePlanning(mapRef);

  const [guidedRoute, setGuidedRoute] = useState<number[][] | null>(null);
  const [showSaveModal, setShowSaveModal] = useState(false);
  
  // Hike metadata for Modal
  const [hikeTitle, setHikeTitle] = useState("");
  const [hikeDescription, setHikeDescription] = useState("");
  const [hikeDifficulty, setHikeDifficulty] = useState(3);
  const [isSaving, setIsSaving] = useState(false);

  const handleStartRecording = async () => {
    const centered = await centerOnUser();
    if (!centered) {
      return;
    }

    if (guidedRoute && guidedRoute.length > 0) {
      const loc = await Location.getCurrentPositionAsync({});
      const dist = getDistance(loc.coords.latitude, loc.coords.longitude, guidedRoute[0][1], guidedRoute[0][0]);
      
      if (dist > 50) {
        Alert.alert(
          "Distance Warning",
          `You are approximately ${Math.round(dist)}m away from the route start. Do you want to start anyway?`,
          [
            { text: "Cancel", style: "cancel" },
            { text: "Start Anyway", onPress: () => contextStart() }
          ]
        );
        return;
      }
    }
    contextStart();
  };

  const isStalled = useMemo(() => {
    if (!isRecording || isPaused) return false;
    return (Date.now() - lastUpdateTime) > 20000; // 20 seconds without movement > 5m
  }, [isRecording, isPaused, lastUpdateTime]);

  useFocusEffect(
    useCallback(() => {
      if (!params.latitude && !params.longitude) {
        centerOnUser();
      }
    }, [params.latitude, params.longitude])
  );

  useEffect(() => {
    if (params.selectedRoute) {
      const parsed = JSON.parse(params.selectedRoute as string);
      setGuidedRoute(transformPath(parsed));
    }
    if (params.latitude && params.longitude) {
       const lng = parseFloat(params.longitude as string);
       const lat = parseFloat(params.latitude as string);
       if (cameraRef.current) {
         cameraRef.current.setCamera({ 
           centerCoordinate: [lng, lat], 
           animationDuration: 1000 
         });
         setCurrentZoom(18);
       }
       if (params.autoStart === "true") handleStartRecording();
    } else {
      // If no specific coordinates provided, center on user
      centerOnUser();
    }
  }, [params.selectedRoute, params.latitude, params.longitude, params.autoStart]);

  const startPoint = useMemo(() => {
    if (isPlanning && plannedRoute.length > 0) return plannedRoute[0];
    if (isRecording && recordedRoute.length > 0) return recordedRoute[0];
    return null;
  }, [isPlanning, plannedRoute, isRecording, recordedRoute]);

  const centerOnUser = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      setHasForegroundLocation(status === "granted");
      if (status !== "granted") {
        showToast("Location permission is required to center the map and start recording.", "error");
        return false;
      }

      const enabled = await Location.hasServicesEnabledAsync();
      if (!enabled) {
        showToast("Turn on location services to center the map and record hikes.", "error");
        return false;
      }

    // First, try to snap to last known position for immediate response
      const lastLoc = await Location.getLastKnownPositionAsync({});
      if (lastLoc && cameraRef.current) {
        cameraRef.current.setCamera({ 
          centerCoordinate: [lastLoc.coords.longitude, lastLoc.coords.latitude], 
          animationDuration: 0 // Instant snap
        });
        setCurrentZoom(19);
      }

    // Then, get fresh position and animate smoothly
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      if (cameraRef.current) {
        cameraRef.current.setCamera({ 
          centerCoordinate: [loc.coords.longitude, loc.coords.latitude], 
          animationDuration: 1000 
        });
        setCurrentZoom(20);
      }
      return true;
    } catch (e) {
      logger.warn("Could not center map on user", e);
      showToast("Could not get your current GPS position yet. Try again in a moment.", "error");
      return false;
    }
  };

  const onMapPress = (feature: any) => {
    if (isPlanning) {
      addWaypoint(feature.geometry.coordinates);
    }
  };

  const status = useMemo(() => {
    if (isPaused) return { label: "PAUSED", color: THEME.secondary };
    if (isRecording) return { label: "RECORDING", color: THEME.success };
    if (isPlanning) return { label: "PLANNING", color: THEME.secondary }; // Uniform brand color
    if (guidedRoute) return { label: "GUIDED TOUR", color: THEME.secondary };
    return null;
  }, [isPaused, isRecording, isPlanning, guidedRoute]);

  const onCancelPlanning = () => {
    resetPlanning();
  };

  const [viewPitch, setViewPitch] = useState(0);

  useEffect(() => {
    // Sync pitch when viewMode changes manually
    if (viewMode === "2d") setViewPitch(0);
    else if (viewPitch < 45) setViewPitch(75); // Jump to 75 if switching to 3D from flat
  }, [viewMode]);

  return (
    <View style={styles.container}>
      <MapView 
        ref={mapRef}
        style={styles.map} 
        styleURL={mapStyle} 
        logoEnabled={false} 
        attributionEnabled={false} 
        compassEnabled={false} 
        scaleBarEnabled={false} 
        pitchEnabled={!isLocked && viewMode === "3d"} // Only allow pitch adjustment in 3D and if not locked
        onDidFinishLoadingStyle={() => setIsStyleLoaded(true)} 
        onPress={onMapPress}
        onCameraChanged={(e) => {
          const { heading, pitch } = e.properties as any;
          setMapBearing(heading ?? 0);
          if (pitch !== undefined) setViewPitch(pitch);
        }}
      >
        <Camera 
          ref={cameraRef} 
          defaultSettings={{ centerCoordinate: initialCenter, zoomLevel: 18, pitch: 0 }} 
          followUserLocation={!params.latitude && !params.longitude} 
          followUserMode={viewMode === "3d" ? Mapbox.UserTrackingMode.FollowWithHeading : Mapbox.UserTrackingMode.Follow} 
          followZoomLevel={currentZoom}
          pitch={viewPitch}
          animationDuration={1000} 
        />
        {isStyleLoaded && (
          <>
            <LocationPuck 
              puckBearingEnabled 
              puckBearing="heading" 
              pulsing={{ isEnabled: true }} 
            />
            <MapViewLayer viewMode={viewMode} />
            <GuidedRouteLayer guidedRoute={guidedRoute} />
            <RecordingLayer 
              isRecording={isRecording} 
              recordedRoute={recordedRoute} 
              startPoint={startPoint} 
            />
            <PlanningLayer 
              isPlanning={isPlanning} 
              plannedRoute={plannedRoute} 
              planningSegments={planningSegments} 
            />
          </>
        )}
      </MapView>

        <MapControls
        isRecording={isRecording}
        isPaused={isPaused}
        setIsPaused={setIsPaused}
        isLocked={isLocked}
        setIsLocked={setIsLocked}
        isPlanning={isPlanning}
        setIsPlanning={setIsPlanning}
        isSnapToPath={isSnapToPath}
        setIsSnapToPath={setIsSnapToPath}
        showStatsBox={showStatsBox}
        setShowStatsBox={setShowStatsBox}
        mapBearing={mapBearing}
        deviceHeading={deviceHeading}
        viewMode={viewMode}
        setViewMode={setViewMode}
        mapStyle={mapStyle}
        setMapStyle={setMapStyle}
        centerOnUser={centerOnUser}
        resetNorth={() => { 
          if (cameraRef.current) {
            cameraRef.current.setCamera({ heading: 0, animationDuration: 500 }); 
            setMapBearing(0);
          }
        }}
        sendSOS={sendSOS}
        startRecording={handleStartRecording}
        finishRecording={() => finishRecording(recordingElevationGain)}
        undoPlanning={undoPlanning}
        onSaveRoute={() => setShowSaveModal(true)}
        onCancelPlanning={onCancelPlanning}
        planningStats={planningStats}
        currentDistance={currentDistance}
        elapsedTime={elapsedTime}
        formatTime={formatTime}
        status={status}
        guidedRoute={guidedRoute}
        setGuidedRoute={setGuidedRoute}
        isStalled={isStalled}
        elevationData={isRecording ? recordedRoute.map(p => p[2]) : elevationData}
        totalElevationGain={isRecording ? recordingElevationGain : planningElevationGain}
        MapboxStyles={Mapbox.StyleURL}
        />

      <SaveHikeModal
        visible={showSaveModal}
        onClose={() => setShowSaveModal(false)}
        onSuccess={() => {
          showToast("Hike saved to your collection!", "success");
          setShowSaveModal(false);
          resetPlanning();
        }}
        hikeTitle={hikeTitle}
        setHikeTitle={setHikeTitle}
        hikeDescription={hikeDescription}
        setHikeDescription={setHikeDescription}
        hikeDifficulty={hikeDifficulty}
        setHikeDifficulty={setHikeDifficulty}
        isSaving={isSaving}
        setIsSaving={setIsSaving}
        planningStats={planningStats}
        totalElevationGain={planningElevationGain}
        plannedRoute={plannedRoute}
        elevationData={elevationData}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.surface },
  map: { flex: 1 },
});
