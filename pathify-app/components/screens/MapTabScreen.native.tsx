import React, { useEffect, useState, useRef, useMemo, useCallback } from "react";
import { View, StyleSheet, Alert, BackHandler, Share as NativeShare } from "react-native";
import { StatusBar } from "expo-status-bar";
import { useKeepAwake } from "expo-keep-awake";
import * as SystemUI from "expo-system-ui";
import Mapbox, {
  MapView,
  Camera,
  LocationPuck,
} from "@rnmapbox/maps";
import * as Location from "expo-location";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useFocusEffect } from "expo-router";
import { useToast } from "../../components/ToastProvider";
import { SaveHikeModal } from "../../components/map/SaveHikeModal";
import { MapControls } from "../../components/map/MapControls";
import { MapViewLayer } from "../../components/map/MapViewLayer";
import { PlanningLayer } from "../../components/map/PlanningLayer";
import { RecordingLayer } from "../../components/map/RecordingLayer";
import { GuidedRouteLayer } from "../../components/map/GuidedRouteLayer";
import { useHikeRecording } from "../../hooks/useHikeRecording";
import { useRoutePlanning } from "../../hooks/useRoutePlanning";
import {
  transformPath,
  formatTime,
  getDistance,
  getRouteBounds,
  findNearestRouteProgress,
  splitRouteByProgressPoint,
  getNearestRouteDistance,
  getPathDistanceMeters,
} from "../../utils/geo";
import { THEME } from "@/constants/Theme";
import { logger } from "@/utils/logger";
import { api, PUBLIC_SHARE_BASE_URL } from "@/utils/api";
import {
  recorderGpsFailureForCenterResult,
  type RecorderCenterResult,
} from "@/utils/recording/startPreflight";
import type { RoutePoint } from "@/types/domain";

const MAPBOX_TOKEN = process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN || "";
Mapbox.setAccessToken(MAPBOX_TOKEN);

const initialCenter = [-2.103, 54.5582];

function RecordingKeepAwake() {
  useKeepAwake("pathify-recording", { suppressDeactivateWarnings: true });
  return null;
}

export default function MapScreen() {
  const params = useLocalSearchParams();
  const { showToast } = useToast();

  const [isStyleLoaded, setIsStyleLoaded] = useState(false);
  const [mapStyle, setMapStyle] = useState(Mapbox.StyleURL.Outdoors);
  const [viewMode, setViewMode] = useState<"2d" | "3d">("3d");
  const [showStatsBox, setShowStatsBox] = useState(true);
  const [mapBearing, setMapBearing] = useState(0);

  const mapRef = useRef<Mapbox.MapView>(null);
  const cameraRef = useRef<Camera>(null);
  const lastCenteredCoordinateRef = useRef<{ latitude: number; longitude: number } | null>(null);

  const [deviceHeading, setDeviceHeading] = useState(0);
  const [currentZoom, setCurrentZoom] = useState(18);

  useEffect(() => {
    let subscription: { remove?: () => void } | undefined;
    const startHeadingWatch = async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") return;
      subscription = await Location.watchHeadingAsync((data) => {
        setDeviceHeading(data.magHeading);
      });
    };
    void startHeadingWatch();
    return () => subscription?.remove?.();
  }, []);

  const {
    isRecorderHydrating,
    isRecorderBusy,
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
    updateOperationalState,
    reportStartPreflightFailure,
    recordingHike,
    recordingPoints,
    recordingState,
    gpsTelemetry,
    hasInterruptionNotice,
    error: recordingCommandError,
  } = useHikeRecording();

  const canonicalRecordedRoute = useMemo<number[][]>(
    () => recordingPoints.length > 0
      ? recordingPoints.filter((point) => point.accepted === true).map((point) => [point.lng, point.lat, point.altitude ?? 0, point.observed_at as any])
      : recordedRoute,
    [recordedRoute, recordingPoints]
  );
  const boundMetrics = recordingHike?.metrics;
  const boundDistanceM = boundMetrics?.distance_m ?? currentDistance;
  const boundElapsedTimeS = elapsedTime;
  const boundElevationGainM = boundMetrics?.elevation_gain_m ?? recordingElevationGain;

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
    resetPlanning,
  } = useRoutePlanning(mapRef);

  const [guidedRoute, setGuidedRoute] = useState<number[][] | null>(null);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [hikeTitle, setHikeTitle] = useState("");
  const [hikeDescription, setHikeDescription] = useState("");
  const [hikeDifficulty, setHikeDifficulty] = useState(3);
  const [isSaving, setIsSaving] = useState(false);
  const [offRouteStrikeCount, setOffRouteStrikeCount] = useState(0);
  const [liveShareId, setLiveShareId] = useState<string | null>(null);
  const [isLiveSharing, setIsLiveSharing] = useState(false);
  const liveShareSnapshotRef = useRef<{
    route: number[][];
    plannedRoute: number[][] | null;
    distanceKm: number;
    elevationGainM: number;
  }>({
    route: [],
    plannedRoute: null,
    distanceKm: 0,
    elevationGainM: 0,
  });

  const fitCameraToRoute = useCallback((route: number[][]) => {
    if (!cameraRef.current || route.length === 0) return;

    const bounds = getRouteBounds(route);
    if (!bounds) return;

    cameraRef.current.fitBounds(
      [bounds.maxLng, bounds.maxLat],
      [bounds.minLng, bounds.minLat],
      [80, 40, 220, 40],
      900
    );
  }, []);

  const centerOnUser = useCallback(async (): Promise<RecorderCenterResult> => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    lastCenteredCoordinateRef.current = null;
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        if (isRecording) updateOperationalState({ gps: "permission_denied" });
        showToast("Location permission is required to center the map and start recording.", "error");
        return "permission_denied";
      }

      const enabled = await Location.hasServicesEnabledAsync();
      if (!enabled) {
        if (isRecording) updateOperationalState({ gps: "unavailable" });
        showToast("Turn on location services to center the map and record hikes.", "error");
        return "services_unavailable";
      }

      const lastLoc = await Location.getLastKnownPositionAsync({});
      if (lastLoc && cameraRef.current) {
        cameraRef.current.setCamera({
          centerCoordinate: [lastLoc.coords.longitude, lastLoc.coords.latitude],
          animationDuration: 0,
        });
        setCurrentZoom(19);
      }

      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      lastCenteredCoordinateRef.current = {
        latitude: loc.coords.latitude,
        longitude: loc.coords.longitude,
      };
      if (cameraRef.current) {
        cameraRef.current.setCamera({
          centerCoordinate: [loc.coords.longitude, loc.coords.latitude],
          animationDuration: 1000,
        });
        setCurrentZoom(20);
      }
      return "centered";
    } catch (e) {
      logger.warn("Could not center map on user", e);
      if (isRecording) updateOperationalState({ gps: "unavailable" });
      showToast("Could not get your current GPS position yet. Try again in a moment.", "error");
      return "position_unavailable";
    }
  }, [isRecording, showToast, updateOperationalState]);

  useEffect(() => {
    liveShareSnapshotRef.current = {
      route: canonicalRecordedRoute,
      plannedRoute: guidedRoute,
      distanceKm: boundDistanceM / 1000,
      elevationGainM: boundElevationGainM,
    };
  }, [boundDistanceM, boundElevationGainM, canonicalRecordedRoute, guidedRoute]);

  const startGuidedRecording = useCallback(async () => {
    if (!guidedRoute || guidedRoute.length === 0) return;
    await contextStart();
  }, [contextStart, guidedRoute]);

  const handleStartRecording = useCallback(async () => {
    if (guidedRoute && guidedRoute.length > 0) {
      const [startLng, startLat] = guidedRoute[0];
      if (cameraRef.current) {
        cameraRef.current.setCamera({
          centerCoordinate: [startLng, startLat],
          animationDuration: 1000,
        });
      }

      const centerResult = await centerOnUser();
      if (centerResult !== "centered") {
        const gpsFailure = recorderGpsFailureForCenterResult(centerResult);
        if (gpsFailure) reportStartPreflightFailure(gpsFailure);
        return;
      }

      const centeredCoordinate = lastCenteredCoordinateRef.current;
      if (!centeredCoordinate) {
        reportStartPreflightFailure("unavailable");
        return;
      }
      const dist = getDistance(
        centeredCoordinate.latitude,
        centeredCoordinate.longitude,
        startLat,
        startLng
      );

      if (dist > 50) {
        Alert.alert(
          "Start Guided Hike",
          `You are approximately ${Math.round(dist)}m from the trailhead. Start from your current location, or view the marked trailhead before walking there.`,
          [
            { text: "Cancel", style: "cancel" },
            {
              text: "Start Here",
              style: "default",
              onPress: () => {
                void startGuidedRecording();
              },
            },
            {
              text: "View Trailhead",
              style: "default",
              onPress: () => {
                cameraRef.current?.setCamera({
                  centerCoordinate: [startLng, startLat],
                  animationDuration: 1000,
                });
              },
            },
          ]
        );
        return;
      }
      await contextStart();
      return;
    }

    await contextStart();
  }, [centerOnUser, contextStart, guidedRoute, reportStartPreflightFailure, startGuidedRecording]);

  useFocusEffect(
    useCallback(() => {
      void SystemUI.setBackgroundColorAsync(THEME.surface);
      if (!params.latitude && !params.longitude) {
        void centerOnUser();
      }

      return () => {
        void SystemUI.setBackgroundColorAsync(THEME.surface);
      };
    }, [centerOnUser, params.latitude, params.longitude])
  );

  useEffect(() => {
    if (params.selectedRoute) {
      const parsed = JSON.parse(params.selectedRoute as string);
      const transformed = transformPath(parsed);
      setGuidedRoute(transformed);
      if (transformed.length > 0) {
        fitCameraToRoute(transformed);
      }
    }
    if (params.latitude && params.longitude) {
      const lng = parseFloat(params.longitude as string);
      const lat = parseFloat(params.latitude as string);
      if (cameraRef.current) {
        cameraRef.current.setCamera({
          centerCoordinate: [lng, lat],
          animationDuration: 1000,
        });
        setCurrentZoom(18);
      }
      if (params.autoStart === "true") {
        void handleStartRecording();
      }
    } else {
      void centerOnUser();
    }
  }, [centerOnUser, fitCameraToRoute, handleStartRecording, params.autoStart, params.latitude, params.longitude, params.selectedRoute]);

  const guidedRouteProgress = useMemo(() => {
    if (!guidedRoute || !isRecording || canonicalRecordedRoute.length === 0) return null;

    const latestPoint = canonicalRecordedRoute[canonicalRecordedRoute.length - 1];
    return findNearestRouteProgress(guidedRoute, latestPoint[0], latestPoint[1]);
  }, [canonicalRecordedRoute, guidedRoute, isRecording]);

  const { completedRoute: completedGuidedRoute, remainingRoute: remainingGuidedRoute } = useMemo(
    () => splitRouteByProgressPoint(guidedRoute ?? [], guidedRouteProgress),
    [guidedRouteProgress, guidedRoute]
  );

  const guidedDistanceToRoute = useMemo(() => {
    if (!guidedRoute || !isRecording || canonicalRecordedRoute.length === 0) return null;
    const latestPoint = canonicalRecordedRoute[canonicalRecordedRoute.length - 1];
    return getNearestRouteDistance(guidedRoute, latestPoint[0], latestPoint[1]);
  }, [canonicalRecordedRoute, guidedRoute, isRecording]);

  const guidedRemainingDistanceKm = useMemo(() => {
    if (!remainingGuidedRoute || remainingGuidedRoute.length < 2) return 0;
    return getPathDistanceMeters(remainingGuidedRoute) / 1000;
  }, [remainingGuidedRoute]);

  const guidedProgressPercent = useMemo(() => {
    if (!guidedRoute || guidedRoute.length < 2 || !guidedRouteProgress) return 0;
    return ((guidedRouteProgress.segmentIndex + guidedRouteProgress.segmentT) / (guidedRoute.length - 1)) * 100;
  }, [guidedRouteProgress, guidedRoute]);

  const shouldFollowGuidedRoute = Boolean(guidedRoute && isRecording && !isLocked);

  const recenterGuidedRoute = useCallback(() => {
    if (remainingGuidedRoute && remainingGuidedRoute.length > 1) {
      fitCameraToRoute(remainingGuidedRoute);
      return;
    }

    if (guidedRoute && guidedRoute.length > 1) {
      fitCameraToRoute(guidedRoute);
    }
  }, [fitCameraToRoute, guidedRoute, remainingGuidedRoute]);

  useEffect(() => {
    if (!guidedRoute || !isRecording || guidedDistanceToRoute === null) {
      setOffRouteStrikeCount(0);
      return;
    }

    if (guidedDistanceToRoute > 40) {
      setOffRouteStrikeCount((count) => Math.min(count + 1, 3));
      return;
    }

    setOffRouteStrikeCount(0);
  }, [guidedDistanceToRoute, guidedRoute, isRecording]);

  const isOffRoute = offRouteStrikeCount >= 2;

  const toRoutePoints = useCallback((path: number[][] | null): RoutePoint[] => {
    if (!path) return [];
    return path.map((point) => ({
      lng: point[0],
      lat: point[1],
      altitude: point[2] ?? null,
      timestamp: typeof point[3] === "string" ? point[3] : new Date().toISOString(),
    }));
  }, []);

  const handleToggleLiveShare = useCallback(async () => {
    if (!isRecording) return;

    if (isLiveSharing && liveShareId) {
      try {
        updateOperationalState({ share: "ending" });
        await api.hikes.stopLiveShare(liveShareId);
        setIsLiveSharing(false);
        setLiveShareId(null);
        updateOperationalState({ share: "ended" });
        showToast("Live sharing stopped.", "info");
      } catch (error) {
        logger.warn("Failed to stop live sharing", error);
        updateOperationalState({ share: "error" });
        showToast("Could not stop live sharing right now.", "error");
      }
      return;
    }

    try {
      updateOperationalState({ share: "starting" });
      const payload = await api.hikes.startLiveShare({
        title: typeof params.routeName === "string" ? params.routeName : "Live Hike",
        start_time: new Date().toISOString(),
        planned_route: toRoutePoints(guidedRoute),
        terrain_tags: [],
      });
      setLiveShareId(payload.share_id);
      setIsLiveSharing(true);
      updateOperationalState({ share: "active" });
      const shareLink = payload.share_url || (PUBLIC_SHARE_BASE_URL
        ? `${PUBLIC_SHARE_BASE_URL}/live/${payload.share_id}`
        : `pathify://live/${payload.share_id}`);
      await NativeShare.share({
        message: `Follow my live hike: ${shareLink}`,
      });
      showToast("Live sharing started.", "success");
    } catch (error) {
      logger.error("Failed to start live sharing", error);
      updateOperationalState({ share: "error" });
      showToast("Could not start live sharing.", "error");
    }
  }, [guidedRoute, isLiveSharing, isRecording, liveShareId, params.routeName, showToast, toRoutePoints, updateOperationalState]);

  useEffect(() => {
    if (!isLiveSharing || !liveShareId || !isRecording) return;

    const intervalId = setInterval(() => {
      const snapshot = liveShareSnapshotRef.current;
      const route = snapshot.route;
      if (route.length === 0) return;

      const latestPoint = route[route.length - 1];
      void api.hikes.updateLiveShare(liveShareId, {
        latest_point: {
          lng: latestPoint[0],
          lat: latestPoint[1],
          altitude: latestPoint[2] ?? null,
          timestamp: typeof latestPoint[3] === "string" ? latestPoint[3] : new Date().toISOString(),
        },
        path: toRoutePoints(route),
        planned_route: toRoutePoints(snapshot.plannedRoute),
        distance_km: snapshot.distanceKm,
        elevation_gain_m: snapshot.elevationGainM,
        is_live: true,
      }).catch((error) => {
        logger.warn("Failed to update live sharing snapshot", error);
      });
    }, 5000);

    return () => clearInterval(intervalId);
  }, [isLiveSharing, liveShareId, isRecording, toRoutePoints]);

  useEffect(() => {
    if (isRecording || !isLiveSharing || !liveShareId) return;

    void api.hikes.stopLiveShare(liveShareId).catch((error) => {
      logger.warn("Failed to auto-stop live sharing", error);
      updateOperationalState({ share: "error" });
    });
    setIsLiveSharing(false);
    setLiveShareId(null);
    updateOperationalState({ share: "ended" });
  }, [isLiveSharing, isRecording, liveShareId, updateOperationalState]);

  const startPoint = useMemo(() => {
    if (isPlanning && plannedRoute.length > 0) return plannedRoute[0];
    if (isRecording && canonicalRecordedRoute.length > 0) return canonicalRecordedRoute[0];
    return null;
  }, [canonicalRecordedRoute, isPlanning, plannedRoute, isRecording]);

  const onMapPress = (feature: { geometry: { coordinates: number[] } }) => {
    if (isPlanning) {
      addWaypoint(feature.geometry.coordinates);
    }
  };

  const status = useMemo(() => {
    if (isRecorderHydrating) return { label: "RESTORING", color: THEME.secondary };
    if (recordingState.lifecycle === "interrupted") {
      return { label: "INTERRUPTED", color: THEME.error };
    }
    if (isPaused) return { label: "PAUSED", color: THEME.secondary };
    if (isRecording) return { label: "RECORDING", color: THEME.success };
    if (isPlanning) return { label: "PLANNING", color: THEME.secondary };
    if (guidedRoute) return { label: "GUIDED TOUR", color: THEME.secondary };
    return null;
  }, [guidedRoute, isPaused, isPlanning, isRecorderHydrating, isRecording, recordingState.lifecycle]);

  const onCancelPlanning = () => {
    resetPlanning();
  };

  const [viewPitch, setViewPitch] = useState(0);

  useEffect(() => {
    if (viewMode === "2d") setViewPitch(0);
    else if (viewPitch < 45) setViewPitch(75);
  }, [viewMode, viewPitch]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!isRecording && !isLocked) {
        return false;
      }

      Alert.alert(
        isLocked ? "Map Locked" : "Recording in Progress",
        isLocked
          ? "Unlock the map before leaving this screen."
          : "Finish your hike before leaving the map.",
        [{ text: "OK", style: "cancel" }]
      );
      return true;
    });

    return () => subscription.remove();
  }, [isLocked, isRecording]);

  return (
    <View style={styles.container}>
      {recordingState.lifecycle === "recording" && !isRecorderHydrating ? <RecordingKeepAwake /> : null}
      <StatusBar style="dark" backgroundColor={THEME.surface} />
      <MapView
        ref={mapRef}
        style={styles.map}
        styleURL={mapStyle}
        surfaceView={false}
        logoEnabled={false}
        attributionEnabled={false}
        compassEnabled={false}
        scaleBarEnabled={false}
        pitchEnabled={!isLocked && viewMode === "3d"}
        onDidFinishLoadingStyle={() => setIsStyleLoaded(true)}
        onPress={onMapPress}
        onCameraChanged={(e) => {
          const { heading, pitch } = e.properties as { heading?: number; pitch?: number };
          setMapBearing(heading ?? 0);
          if (pitch !== undefined) setViewPitch(pitch);
        }}
      >
        <Camera
          ref={cameraRef}
          defaultSettings={{ centerCoordinate: initialCenter, zoomLevel: 18, pitch: 0 }}
          followUserLocation={(!params.latitude && !params.longitude) || shouldFollowGuidedRoute}
          followUserMode={viewMode === "3d" ? Mapbox.UserTrackingMode.FollowWithHeading : Mapbox.UserTrackingMode.Follow}
          followZoomLevel={shouldFollowGuidedRoute ? 16.5 : currentZoom}
          pitch={viewPitch}
          animationDuration={1000}
        />
        {isStyleLoaded && (
          <>
            <LocationPuck puckBearingEnabled puckBearing="heading" pulsing={{ isEnabled: true }} />
            <MapViewLayer viewMode={viewMode} />
            <GuidedRouteLayer
              previewRoute={guidedRoute}
              completedRoute={isRecording ? completedGuidedRoute : null}
              remainingRoute={isRecording ? remainingGuidedRoute : null}
            />
            <RecordingLayer isRecording={isRecording} recordedRoute={canonicalRecordedRoute} startPoint={startPoint} />
            <PlanningLayer isPlanning={isPlanning} plannedRoute={plannedRoute} planningSegments={planningSegments} />
          </>
        )}
      </MapView>

      <MapControls
        isRecording={isRecording}
        isRecorderBusy={isRecorderBusy}
        recorderBusyLabel={isRecorderHydrating
          ? "Restoring Recorder"
          : recordingState.lifecycle === "preparing" ? "Starting Recorder" : "Recorder Unavailable"}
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
        startRecording={handleStartRecording}
        finishRecording={() => finishRecording(recordingElevationGain)}
        undoPlanning={undoPlanning}
        onSaveRoute={() => setShowSaveModal(true)}
        onCancelPlanning={onCancelPlanning}
        planningStats={planningStats}
        currentDistance={boundDistanceM}
        elapsedTime={boundElapsedTimeS}
        formatTime={formatTime}
        status={status}
        guidedRoute={guidedRoute}
        setGuidedRoute={setGuidedRoute}
        guidedRemainingDistanceKm={guidedRoute ? guidedRemainingDistanceKm : 0}
        guidedProgressPercent={guidedProgressPercent}
        guidedDistanceToRouteM={guidedDistanceToRoute}
        isOffRoute={isOffRoute}
        recenterGuidedRoute={recenterGuidedRoute}
        onToggleLiveShare={handleToggleLiveShare}
        isLiveSharing={isLiveSharing}
        recordingState={recordingState}
        gpsTelemetry={gpsTelemetry}
        hasInterruptionNotice={hasInterruptionNotice}
        commandError={recordingCommandError}
        operationalNowMs={Date.now()}
        elevationData={isRecording ? canonicalRecordedRoute.map((p) => p[2]) : elevationData}
        totalElevationGain={isRecording ? boundElevationGainM : planningElevationGain}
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
