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
import { useLocalSearchParams, useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useToast } from "../../components/ToastProvider";
import { SaveHikeModal } from "../../components/map/SaveHikeModal";
import { MapControls } from "../../components/map/MapControls";
import { MapViewLayer } from "../../components/map/MapViewLayer";
import { PlanningLayer } from "../../components/map/PlanningLayer";
import { RecordingLayer } from "../../components/map/RecordingLayer";
import { GuidedRouteLayer } from "../../components/map/GuidedRouteLayer";
import { useHikeRecording } from "../../hooks/useHikeRecording";
import { useRoutePlanning } from "../../hooks/useRoutePlanning";
import { useMapRouteSelection } from "../../hooks/useMapRouteSelection";
import { useAuth } from "../../context/AuthContext";
import { useUnitFormatter } from "../../context/UnitPreferencesContext";
import {
  getDistance,
  getRouteBounds,
} from "../../utils/geo";
import { THEME } from "@/constants/Theme";
import { logger } from "@/utils/logger";
import { api, PathifyError, PUBLIC_SHARE_BASE_URL } from "@/utils/api";
import {
  recorderGpsFailureForCenterResult,
  type RecorderCenterResult,
} from "@/utils/recording/startPreflight";
import type { RoutePoint } from "@/types/domain";
import {
  routeGeometryCanGuide,
  validateRouteGeometry,
} from "@/utils/routeGeometry";
import {
  buildRouteDistanceModel,
  evaluateGuidanceTrack,
  initialOffRouteGuidanceState,
  splitRouteAtProgress,
  type GuidanceObservation,
} from "@/utils/routeGuidance";
import { buildLiveSharePatch } from "@/utils/liveSharePayload";

const initialCenter = [-2.103, 54.5582];

function singleSearchParam(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function coordinateSearchParam(value: unknown, minimum: number, maximum: number): number | null {
  const raw = singleSearchParam(value);
  if (raw === null || raw.length === 0) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= minimum && parsed <= maximum ? parsed : null;
}

function RecordingKeepAwake() {
  useKeepAwake("pathify-recording", { suppressDeactivateWarnings: true });
  return null;
}

export default function MapScreen() {
  const params = useLocalSearchParams();
  const router = useRouter();
  const safeAreaInsets = useSafeAreaInsets();
  const { showToast } = useToast();
  const { user } = useAuth();
  const formatter = useUnitFormatter();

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
    isRouting,
    routePlanningState,
    routePlanningMessage,
    routeValidation,
    routeGeometryMode,
    routeGeometrySource,
    canSaveRoute,
    plannedRoute,
    planningWaypoints,
    elevationData,
    totalElevationGain: planningElevationGain,
    planningStats,
    addWaypoint,
    undoPlanning,
    resetPlanning,
  } = useRoutePlanning(mapRef);

  const [guidedRoute, setGuidedRoute] = useState<number[][] | null>(null);
  const [guidedRouteTitle, setGuidedRouteTitle] = useState<string | null>(null);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [hikeTitle, setHikeTitle] = useState("");
  const [hikeDescription, setHikeDescription] = useState("");
  const [hikeDifficulty, setHikeDifficulty] = useState(3);
  const [isSaving, setIsSaving] = useState(false);
  const [liveShareId, setLiveShareId] = useState<string | null>(null);
  const [isLiveSharing, setIsLiveSharing] = useState(false);
  const guidedRouteValidation = useMemo(() => validateRouteGeometry(guidedRoute, {
    mode: "stored",
    source: "local_route_snapshot",
  }), [guidedRoute]);
  const canStartGuidedRoute = routeGeometryCanGuide(guidedRouteValidation);
  const guidedRouteUnavailableReason = guidedRouteValidation.valid
    ? ""
    : guidedRouteValidation.message;
  const liveShareSnapshotRef = useRef<{
    route: number[][];
    distanceKm: number;
    elevationGainM: number;
  }>({
    route: [],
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

  const handleCenterOnUserPress = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void centerOnUser();
  }, [centerOnUser]);

  useEffect(() => {
    liveShareSnapshotRef.current = {
      route: canonicalRecordedRoute,
      distanceKm: boundDistanceM / 1000,
      elevationGainM: boundElevationGainM,
    };
  }, [boundDistanceM, boundElevationGainM, canonicalRecordedRoute]);

  const startGuidedRecording = useCallback(async () => {
    if (!guidedRouteValidation.valid || !routeGeometryCanGuide(guidedRouteValidation)) {
      showToast(guidedRouteValidation.valid
        ? "This route cannot be used for guidance."
        : guidedRouteValidation.message, "error");
      return;
    }
    await contextStart();
  }, [contextStart, guidedRouteValidation, showToast]);

  const handleStartRecording = useCallback(async () => {
    if (guidedRoute) {
      if (!guidedRouteValidation.valid || !routeGeometryCanGuide(guidedRouteValidation)) {
        showToast(guidedRouteValidation.valid
          ? "This route cannot be used for guidance."
          : guidedRouteValidation.message, "error");
        return;
      }
      const validatedGuidedRoute = guidedRouteValidation.coordinates;
      const [startLng, startLat] = validatedGuidedRoute[0];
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
          `You are approximately ${formatter.shortDistanceMeters(dist).text} from the trailhead. Start from your current location, or view the marked trailhead before walking there.`,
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
  }, [
    centerOnUser,
    contextStart,
    formatter,
    guidedRoute,
    guidedRouteValidation,
    reportStartPreflightFailure,
    showToast,
    startGuidedRecording,
  ]);

  useFocusEffect(
    useCallback(() => {
      void SystemUI.setBackgroundColorAsync(THEME.surface);

      return () => {
        void SystemUI.setBackgroundColorAsync(THEME.surface);
      };
    }, [])
  );

  const centerOnUserRef = useRef(centerOnUser);
  centerOnUserRef.current = centerOnUser;

  const routeSelection = useMapRouteSelection({
    ownerId: user?.id,
    routeIdParam: params.routeId,
    onRoute: (route) => {
      const coordinates = route.path.map((point) => [
        point.lng,
        point.lat,
        point.altitude ?? 0,
      ]);
      const validation = validateRouteGeometry(coordinates, {
        mode: "stored",
        source: "local_route_snapshot",
      });
      if (!validation.valid || !routeGeometryCanGuide(validation)) {
        setGuidedRoute(null);
        setGuidedRouteTitle(null);
        showToast(validation.valid
          ? "This route cannot be used for guidance."
          : validation.message, "error");
        router.setParams({ routeId: undefined });
        return;
      }
      setGuidedRoute(validation.coordinates);
      setGuidedRouteTitle(route.title);
      fitCameraToRoute(validation.coordinates);
    },
    onUnavailable: (reason) => {
      setGuidedRoute(null);
      setGuidedRouteTitle(null);
      const message = reason === "missing"
        ? "This route is not available for this account on this device. Open it again from Home or Saved Routes."
        : reason === "stale"
          ? "This route link is out of date on this device. Open the route again to refresh it."
          : reason === "invalid_param"
            ? "This route link is invalid. Open the route again from Home or Saved Routes."
            : "This route could not be loaded safely. Open it again from Home or Saved Routes.";
      showToast(message, "error");
      router.setParams({ routeId: undefined });
    },
  });

  const launchLatitude = coordinateSearchParam(params.latitude, -90, 90);
  const launchLongitude = coordinateSearchParam(params.longitude, -180, 180);
  const hasLaunchCoordinates = launchLatitude !== null && launchLongitude !== null;
  const mapLaunchKey = routeSelection.hasRouteSelection
    ? null
    : hasLaunchCoordinates
      ? `coordinate:${launchLatitude}:${launchLongitude}`
      : "center-on-user";
  const handledMapLaunchRef = useRef<string | null>(null);

  useEffect(() => {
    if (mapLaunchKey === null || handledMapLaunchRef.current === mapLaunchKey) return;
    handledMapLaunchRef.current = mapLaunchKey;

    if (hasLaunchCoordinates) {
      cameraRef.current?.setCamera({
        centerCoordinate: [launchLongitude, launchLatitude],
        animationDuration: 1000,
      });
      setCurrentZoom(18);
      return;
    }

    void centerOnUserRef.current();
  }, [hasLaunchCoordinates, launchLatitude, launchLongitude, mapLaunchKey]);

  const guidedRouteModel = useMemo(() => (
    guidedRoute ? buildRouteDistanceModel(guidedRoute) : null
  ), [guidedRoute]);
  const guidanceObservations = useMemo<GuidanceObservation[]>(() => {
    if (!isRecording) return [];
    let observations: GuidanceObservation[];
    if (recordingPoints.length > 0) {
      observations = recordingPoints.map((point) => ({
        lng: point.lng,
        lat: point.lat,
        horizontalAccuracyMeters: point.horizontal_accuracy_m,
        accepted: point.accepted === true,
      }));
    } else {
      observations = canonicalRecordedRoute.map((point, index) => ({
        lng: point[0],
        lat: point[1],
        horizontalAccuracyMeters: index === canonicalRecordedRoute.length - 1
          ? gpsTelemetry.horizontalAccuracyM
          : null,
        accepted: true,
      }));
    }
    if (
      recordingState.lifecycle !== "recording"
      || recordingState.operational.gps !== "good"
    ) {
      observations.push({
        lng: 0,
        lat: 0,
        horizontalAccuracyMeters: null,
        accepted: false,
      });
    }
    return observations;
  }, [
    canonicalRecordedRoute,
    gpsTelemetry.horizontalAccuracyM,
    isRecording,
    recordingPoints,
    recordingState.lifecycle,
    recordingState.operational.gps,
  ]);
  const guidanceTrack = useMemo(() => {
    if (!guidedRouteModel?.valid || !isRecording) {
      return { progress: null, offRoute: initialOffRouteGuidanceState() };
    }
    return evaluateGuidanceTrack(guidedRouteModel.model, guidanceObservations);
  }, [guidanceObservations, guidedRouteModel, isRecording]);
  const guidedRouteProgress = guidanceTrack.progress;

  const { completedRoute: completedGuidedRoute, remainingRoute: remainingGuidedRoute } = useMemo(
    () => guidedRouteModel?.valid
      ? splitRouteAtProgress(guidedRouteModel.model, guidedRouteProgress)
      : { completedRoute: null, remainingRoute: null },
    [guidedRouteModel, guidedRouteProgress]
  );

  const guidedDistanceToRoute = guidanceTrack.offRoute.status === "unknown"
    ? null
    : guidanceTrack.offRoute.distanceToRouteMeters;
  const guidedRemainingDistanceKm = guidedRouteProgress
    ? guidedRouteProgress.remainingDistanceMeters / 1000
    : guidedRouteModel?.valid ? guidedRouteModel.model.totalDistanceMeters / 1000 : 0;
  const guidedProgressPercent = (guidedRouteProgress?.progressFraction ?? 0) * 100;

  const shouldFollowGuidedRoute = Boolean(guidedRoute && isRecording && !isLocked);

  const recenterGuidedRoute = useCallback(() => {
    const latestPoint = canonicalRecordedRoute[canonicalRecordedRoute.length - 1];
    if (
      guidanceTrack.offRoute.shouldOfferRejoin
      && latestPoint
      && guidedRouteProgress
    ) {
      fitCameraToRoute([
        [latestPoint[0], latestPoint[1]],
        guidedRouteProgress.nearestExpectedPoint,
      ]);
      return;
    }
    if (remainingGuidedRoute && remainingGuidedRoute.length > 1) {
      fitCameraToRoute(remainingGuidedRoute);
      return;
    }

    if (guidedRoute && guidedRoute.length > 1) {
      fitCameraToRoute(guidedRoute);
    }
  }, [
    canonicalRecordedRoute,
    fitCameraToRoute,
    guidanceTrack.offRoute.shouldOfferRejoin,
    guidedRoute,
    guidedRouteProgress,
    remainingGuidedRoute,
  ]);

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
        title: guidedRouteTitle ?? "Live Hike",
        start_time: new Date().toISOString(),
        planned_route: toRoutePoints(guidedRoute),
        terrain_tags: [],
      });
      setLiveShareId(payload.share_id);
      const shareLink = payload.share_url?.startsWith("https://")
        ? payload.share_url
        : PUBLIC_SHARE_BASE_URL.startsWith("https://")
          ? `${PUBLIC_SHARE_BASE_URL}/live/${payload.share_id}`
          : null;
      if (!shareLink) {
        await api.hikes.stopLiveShare(payload.share_id);
        setLiveShareId(null);
        setIsLiveSharing(false);
        updateOperationalState({ share: "ended" });
        showToast("A public sharing link is unavailable. Sharing stopped.", "error");
        return;
      }
      setIsLiveSharing(true);
      updateOperationalState({ share: "active" });
      await NativeShare.share({
        message: `Follow my hike and send a cheer on Pathify: ${shareLink}`,
      });
      showToast("Live sharing started.", "success");
    } catch (error) {
      logger.error("Failed to start live sharing", error);
      updateOperationalState({ share: "error" });
      showToast("Could not start live sharing.", "error");
    }
  }, [guidedRoute, guidedRouteTitle, isLiveSharing, isRecording, liveShareId, showToast, toRoutePoints, updateOperationalState]);

  useEffect(() => {
    if (!isLiveSharing || !liveShareId || !isRecording) return;
    let disposed = false;
    let pending = false;
    let count = 0;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        const session = await api.hikes.getLiveShare(liveShareId);
        if (disposed) return;
        if (!session.is_live) {
          setIsLiveSharing(false);
          setLiveShareId(null);
          updateOperationalState({ share: "ended" });
        } else if (session.cheer_count > count) {
          count = session.cheer_count;
          showToast(`${count} ${count === 1 ? "cheer" : "cheers"} for your hike!`, "success");
        }
      } catch (error) {
        if (!disposed && error instanceof PathifyError && [404, 410].includes(error.status ?? 0)) {
          setIsLiveSharing(false);
          setLiveShareId(null);
          updateOperationalState({ share: "ended" });
          showToast("The live link is no longer available.", "info");
        }
      } finally {
        pending = false;
      }
    };
    const timer = setInterval(refresh, 15000);
    return () => { disposed = true; clearInterval(timer); };
  }, [isLiveSharing, liveShareId, isRecording, showToast, updateOperationalState]);

  useEffect(() => {
    if (!isLiveSharing || !liveShareId || !isRecording) return;

    const intervalId = setInterval(() => {
      const snapshot = liveShareSnapshotRef.current;
      const route = snapshot.route;
      // Never present an old fix as newly observed on a timer tick.
      if (typeof route.at(-1)?.[3] !== "string") return;
      const patch = buildLiveSharePatch(
        toRoutePoints(route.slice(-2)),
        snapshot.distanceKm,
        snapshot.elevationGainM
      );
      if (!patch) return;
      void api.hikes.updateLiveShare(liveShareId, patch).catch((error) => {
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
        logoEnabled={true}
        logoPosition={{ top: safeAreaInsets.top + 8, left: 8 }}
        attributionEnabled={true}
        attributionPosition={{ top: safeAreaInsets.top + 8, right: 8 }}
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
          followUserLocation={
            (!hasLaunchCoordinates && !routeSelection.hasRouteSelection) || shouldFollowGuidedRoute
          }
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
            <PlanningLayer
              isPlanning={isPlanning}
              plannedRoute={plannedRoute}
              planningWaypoints={planningWaypoints}
              routeGeometryMode={routeGeometryMode}
            />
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
        isRouting={isRouting}
        routePlanningState={routePlanningState}
        routePlanningMessage={routePlanningMessage}
        canSaveRoute={canSaveRoute}
        showStatsBox={showStatsBox}
        setShowStatsBox={setShowStatsBox}
        mapBearing={mapBearing}
        deviceHeading={deviceHeading}
        viewMode={viewMode}
        setViewMode={setViewMode}
        mapStyle={mapStyle}
        setMapStyle={setMapStyle}
        centerOnUser={handleCenterOnUserPress}
        resetNorth={() => {
          if (cameraRef.current) {
            cameraRef.current.setCamera({ heading: 0, animationDuration: 500 });
            setMapBearing(0);
          }
        }}
        startRecording={handleStartRecording}
        finishRecording={() => finishRecording(recordingElevationGain)}
        undoPlanning={undoPlanning}
        onSaveRoute={() => {
          if (!canSaveRoute || !routeValidation.valid) {
            showToast(routePlanningMessage, "error");
            return;
          }
          setShowSaveModal(true);
        }}
        onCancelPlanning={onCancelPlanning}
        planningStats={planningStats}
        currentDistance={boundDistanceM}
        elapsedTime={boundElapsedTimeS}
        status={status}
        guidedRoute={guidedRoute}
        guidedRouteTitle={guidedRouteTitle}
        guidedDistanceKm={guidedRouteValidation.valid ? guidedRouteValidation.distanceMeters / 1000 : undefined}
        canStartGuidedRoute={canStartGuidedRoute}
        guidedRouteUnavailableReason={guidedRouteUnavailableReason}
        setGuidedRoute={(route: number[][] | null) => {
          setGuidedRoute(route);
          if (!route) {
            setGuidedRouteTitle(null);
            router.setParams({ routeId: undefined });
          }
        }}
        guidedRemainingDistanceKm={guidedRoute ? guidedRemainingDistanceKm : 0}
        guidedProgressPercent={guidedProgressPercent}
        guidedDistanceToRouteM={guidedDistanceToRoute}
        guidanceStatus={guidanceTrack.offRoute.status}
        guidanceStatusReason={formatter.guidanceReason(guidanceTrack.offRoute)}
        shouldOfferRejoin={guidanceTrack.offRoute.shouldOfferRejoin}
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
        totalElevationGain={planningElevationGain}
        plannedRoute={plannedRoute}
        planningWaypoints={planningWaypoints}
        routeGeometryMode={routeGeometryMode}
        routeGeometrySource={routeGeometrySource}
        elevationData={elevationData}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.surface },
  map: { flex: 1 },
});
