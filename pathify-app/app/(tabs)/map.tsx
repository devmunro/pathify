import React, { useEffect, useState, useRef, useMemo } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { View, StyleSheet, TouchableOpacity, Text, Alert, ActivityIndicator, Share, Dimensions, Animated, Easing, ScrollView, Modal, TextInput } from "react-native";
// Removed BlurView as requested to avoid native module missing issues
import Mapbox, {
  MapView,
  Camera,
  ShapeSource,
  LineLayer,
  SymbolLayer,
  Terrain,
  RasterDemSource,
  SkyLayer,
  UserLocation,
  Atmosphere,
  HillshadeLayer,
  CircleLayer,
  FillExtrusionLayer,
} from "@rnmapbox/maps";
import * as Location from "expo-location";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

// Initialize Mapbox
const MAPBOX_TOKEN = process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN || "";
Mapbox.setAccessToken(MAPBOX_TOKEN);

const THEME = {
  primary: "#17340e",
  surface: "#fbf9f1",
  on_surface: "#1b1c17",
  secondary: "#805533",
  text_dim: "#73796e",
};

const initialCenter = [-2.103, 54.5582];

// Utilities
function getDistance(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371e3;
  const p1 = lat1 * Math.PI / 180;
  const p2 = lat2 * Math.PI / 180;
  const dp = (lat2 - lat1) * Math.PI / 180;
  const dl = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

const getEstimatedTime = (meters: number) => {
  const hours = (meters / 1000) / 4.5;
  const h = Math.floor(hours);
  const m = Math.round((hours - h) * 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
};

const formatTime = (seconds: number) => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `${h > 0 ? h + ":" : ""}${m < 10 && h > 0 ? "0" + m : m}:${s < 10 ? "0" + s : s}`;
};

const transformPath = (path: any) => {
  if (!path || !Array.isArray(path)) return [];
  return path.map((p: any) => Array.isArray(p) ? p : [p.lng, p.lat, p.alt || 0]);
};

export default function MapScreen() {
  const params = useLocalSearchParams();
  const [isStyleLoaded, setIsStyleLoaded] = useState(false);
  const [mapStyle, setMapStyle] = useState(Mapbox.StyleURL.Outdoors);
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isPlanning, setIsPlanning] = useState(false);
  const [isSnapToPath, setIsSnapToPath] = useState(true);
  const [isRouting, setIsRouting] = useState(false);
  const [viewMode, setViewMode] = useState<"2d" | "3d">("3d");
  const [showStatsBox, setShowStatsBox] = useState(true);
  const [mapBearing, setMapBearing] = useState(0);
  const [mapZoom, setMapZoom] = useState(14);
  const [mapCenter, setMapCenter] = useState<number[]>(initialCenter);
  const mapRef = useRef<Mapbox.MapView>(null);

  
  const [recordedRoute, setRecordedRoute] = useState<number[][]>([]);
  const [plannedRoute, setPlannedRoute] = useState<number[][]>([]);
  const [planningSegments, setPlanningSegments] = useState<number[][][]>([]);
  const [elevationData, setElevationData] = useState<number[]>([]);
  const [totalElevationGain, setTotalElevationGain] = useState(0);
  const [guidedRoute, setGuidedRoute] = useState<number[][] | null>(null);
  
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [hikeTitle, setHikeTitle] = useState("");
  const [hikeDescription, setHikeDescription] = useState("");
  const [hikeDifficulty, setHikeDifficulty] = useState(3);
  const [isSaving, setIsSaving] = useState(false);
  const [startTime, setStartTime] = useState<number | null>(null);
  const [elapsedTime, setElapsedTime] = useState(0);
  const [currentDistance, setCurrentDistance] = useState(0);

  const timerInterval = useRef<any>(null);
  const cameraRef = useRef<Camera>(null);
  const locationSubscription = useRef<any>(null);
  
  const lastLocation = useRef<number[] | null>(null);
  const emaLocation = useRef<number[] | null>(null);
  const ALPHA = 0.4;

  useEffect(() => {
    if (params.selectedRoute) {
      const parsed = JSON.parse(params.selectedRoute as string);
      setGuidedRoute(transformPath(parsed));
    }
    if (params.latitude && params.longitude) {
       const lng = parseFloat(params.longitude as string);
       const lat = parseFloat(params.latitude as string);
       if (cameraRef.current) cameraRef.current.setCamera({ centerCoordinate: [lng, lat], zoomLevel: 14.5, animationDuration: 1000 });
       if (params.autoStart === "true") startRecording();
    }
  }, [params.selectedRoute, params.latitude, params.longitude, params.autoStart]);

  useEffect(() => {
    if (isRecording && !isPaused) {
      timerInterval.current = setInterval(() => { if (startTime) setElapsedTime(Math.floor((Date.now() - startTime) / 1000)); }, 1000);
    } else { if (timerInterval.current) clearInterval(timerInterval.current); }
    return () => { if (timerInterval.current) clearInterval(timerInterval.current); };
  }, [isRecording, isPaused, startTime]);

  const planningStats = useMemo(() => {
    if (!isPlanning || plannedRoute.length < 2) return { dist: 0, time: "0m" };
    let d = 0;
    for (let i = 1; i < plannedRoute.length; i++) { d += getDistance(plannedRoute[i-1][1], plannedRoute[i-1][0], plannedRoute[i][1], plannedRoute[i][0]); }
    return { dist: d / 1000, time: getEstimatedTime(d) };
  }, [isPlanning, plannedRoute]);

  const startPoint = useMemo(() => {
    if (isPlanning && plannedRoute.length > 0) return plannedRoute[0];
    if (isRecording && recordedRoute.length > 0) return recordedRoute[0];
    return null;
  }, [isPlanning, plannedRoute, isRecording, recordedRoute]);

  const startRecording = async () => {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== "granted") return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setStartTime(Date.now());
    setIsRecording(true);
    locationSubscription.current = await Location.watchPositionAsync({ accuracy: Location.Accuracy.BestForNavigation, distanceInterval: 5, timeInterval: 3000 }, (loc) => {
      if (isPaused) return;
      const { longitude, latitude, altitude } = loc.coords;
      if (!emaLocation.current) emaLocation.current = [longitude, latitude, altitude || 0];
      else emaLocation.current = [(longitude*ALPHA)+(emaLocation.current[0]*(1-ALPHA)), (latitude*ALPHA)+(emaLocation.current[1]*(1-ALPHA)), ((altitude||0)*ALPHA)+(emaLocation.current[2]*(1-ALPHA))];
      const [currLng, currLat, currAlt] = emaLocation.current;
      if (lastLocation.current) {
        const d = getDistance(lastLocation.current[1], lastLocation.current[0], currLat, currLng);
        if (d > 5) { setCurrentDistance(p => p + d); setRecordedRoute(p => [...p, [currLng, currLat, currAlt]]); lastLocation.current = [currLng, currLat, currAlt]; }
      } else { lastLocation.current = [currLng, currLat, currAlt]; setRecordedRoute([[currLng, currLat, currAlt]]); }
    }) as any;
  };

  const centerOnUser = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const loc = await Location.getCurrentPositionAsync({});
    if (cameraRef.current) cameraRef.current.setCamera({ centerCoordinate: [loc.coords.longitude, loc.coords.latitude], zoomLevel: 15, animationDuration: 1000 });
  };

  const fetchSmartRoute = async (start: number[], end: number[]) => {
    setIsRouting(true);
    try {
      const query = `https://api.mapbox.com/directions/v5/mapbox/walking/${start[0]},${start[1]};${end[0]},${end[1]}?geometries=geojson&access_token=${MAPBOX_TOKEN}`;
      const response = await fetch(query);
      const json = await response.json();
      if (json.routes && json.routes.length > 0) return json.routes[0].geometry.coordinates;
    } catch (e) { console.error(e); } finally { setIsRouting(false); }
    return [end];
  };

  const onMapPress = async (feature: any) => {
    const coords = feature.geometry.coordinates;
    if (isPlanning) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      let newSegment: number[][] = [];
      if (plannedRoute.length > 0) {
        newSegment = isSnapToPath ? await fetchSmartRoute(plannedRoute[plannedRoute.length - 1], coords) : [plannedRoute[plannedRoute.length - 1], coords];
        setPlanningSegments((p) => [...p, newSegment]);
        setPlannedRoute((p) => [...p, ...newSegment]);
      } else { 
        newSegment = [coords];
        setPlanningSegments([[coords]]); 
        setPlannedRoute([coords]); 
      }
      
      // Fetch elevation for new segment points
      if (mapRef.current) {
        const samples = newSegment.filter((_, i) => i % 5 === 0 || i === newSegment.length - 1);
        const elevations = await Promise.all(samples.map(c => mapRef.current?.queryTerrainElevation([c[0], c[1]])));
        const validElevations = elevations.filter(e => e !== null) as number[];
        
        if (validElevations.length > 0) {
          setElevationData(prev => [...prev, ...validElevations]);
          // Calculate gain
          let gain = 0;
          const allElevs = [...elevationData, ...validElevations];
          for (let i = 1; i < allElevs.length; i++) {
            if (allElevs[i] > allElevs[i-1]) gain += allElevs[i] - allElevs[i-1];
          }
          setTotalElevationGain(gain);
        }
      }
    }
  };

  const undoPlanning = () => {
    if (planningSegments.length === 0) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const newSegments = [...planningSegments];
    const removedSegment = newSegments.pop();
    setPlanningSegments(newSegments);
    setPlannedRoute(newSegments.length === 0 ? [] : newSegments.flat());
    
    if (removedSegment) {
      const removedCount = Math.ceil(removedSegment.length / 5);
      setElevationData(prev => {
        const next = prev.slice(0, prev.length - removedCount);
        // Recalculate gain
        let gain = 0;
        for (let i = 1; i < next.length; i++) {
          if (next[i] > next[i-1]) gain += next[i] - next[i-1];
        }
        setTotalElevationGain(gain);
        return next;
      });
    }
  };

  const sendSOS = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    const loc = await Location.getCurrentPositionAsync({});
    const url = `https://www.google.com/maps/search/?api=1&query=${loc.coords.latitude},${loc.coords.longitude}`;
    await Share.share({ message: `SOS! My location is ${url}` });
  };

  const status = useMemo(() => {
    if (isPaused) return { label: "PAUSED", color: "#e67e22" };
    if (isRecording) return { label: "RECORDING", color: "#2ecc71" };
    if (isPlanning) return { label: "PLANNING", color: "#3498db" };
    if (guidedRoute) return { label: "GUIDED TOUR", color: "#f1c40f" };
    return null;
  }, [isPaused, isRecording, isPlanning, guidedRoute]);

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
        onDidFinishLoadingStyle={() => setIsStyleLoaded(true)} 
        onPress={onMapPress}
        onCameraChanged={(e) => {
          const { heading, zoom, center } = e.properties as any;
          setMapBearing(heading ?? 0);
          setMapZoom(zoom ?? 14);
          if (center) setMapCenter(center);
        }}



      >
        <Camera ref={cameraRef} defaultSettings={{ centerCoordinate: initialCenter, zoomLevel: 14, pitch: 45 }} followUserLocation={isRecording} followUserMode={Mapbox.UserTrackingMode.Follow} pitch={viewMode === "2d" ? 0 : 45} />
        {isStyleLoaded && (
          <>
            <UserLocation visible={true} animated={true} />
            <RasterDemSource id="mapbox-dem" url="mapbox://mapbox.mapbox-terrain-dem-v1" tileSize={512} />
            {viewMode === "3d" && <Terrain sourceID="mapbox-dem" style={{ exaggeration: 3.0 }} />}
            <Atmosphere style={{ color: "rgba(135, 206, 235, 0.8)", range: [2, 12], horizonBlend: 0.5, highColor: "rgba(10, 20, 40, 0.9)", spaceColor: "rgba(0,0,0,1)" }} />
            <SkyLayer id="sky-layer" style={{ skyType: "atmosphere", skyAtmosphereSunIntensity: 15 }} />
            <HillshadeLayer id="pathify-hillshade" sourceID="mapbox-dem" style={{ hillshadeExaggeration: 0.8 }} />
            
            {viewMode === "3d" && (
              <FillExtrusionLayer
                id="building-3d"
                sourceID="composite"
                sourceLayerID="building"
                minZoomLevel={14.5}
                maxZoomLevel={22}
                style={{
                  fillExtrusionColor: "#e0e0e0",
                  fillExtrusionHeight: ["get", "height"],
                  fillExtrusionBase: ["get", "min_height"],
                  fillExtrusionOpacity: 0.85,
                  fillExtrusionAmbientOcclusionIntensity: 0.4,
                }}
              />
            )}

            <ShapeSource id="guided-source" shape={{ type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: guidedRoute || [] } }] }}><LineLayer id="guided-line" style={{ lineColor: "#f1c40f", lineWidth: 6, lineOpacity: 0.8, lineCap: "round" }} /></ShapeSource>
            <ShapeSource id="recorded-source" shape={{ type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: recordedRoute } }] }}><LineLayer id="recorded-line" style={{ lineColor: "#3498db", lineWidth: 5, lineCap: "round" }} /></ShapeSource>
            <ShapeSource id="planned-source" shape={{ type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: plannedRoute } }] }}><LineLayer id="planned-line" style={{ lineColor: "#3498db", lineWidth: 5, lineDasharray: [2, 1], lineCap: "round" }} /></ShapeSource>
            
            <ShapeSource 
              id="waypoints-source" 
              shape={{ 
                type: "FeatureCollection" as const, 
                features: (planningSegments.map((seg, i) => ({
                  type: "Feature" as const,
                  id: `wp-${i}`,
                  properties: { index: i },
                  geometry: { type: "Point" as const, coordinates: seg[0] }
                })) as any[]).concat(planningSegments.length > 0 ? [{
                  type: "Feature" as const,
                  id: `wp-last`,
                  properties: { index: planningSegments.length },
                  geometry: { type: "Point" as const, coordinates: planningSegments[planningSegments.length - 1][planningSegments[planningSegments.length - 1].length - 1] }
                }] : [])
              }}
              onPress={(e) => {
                if (isPlanning) {
                  const idx = e.features[0].properties?.index;
                  if (idx !== undefined) {
                     Alert.alert("Remove Waypoint", "Remove this point and redraw the route?", [
                       { text: "Cancel", style: "cancel" },
                       { text: "Remove", style: "destructive", onPress: () => {
                         // Simple logic: if it's not the last one, it's harder. 
                         // For now, let's just allow undo via these markers too or specific removal.
                         Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
                         // For simplicity in this iteration, we'll just support 'undo' from markers.
                         if (idx === planningSegments.length) undoPlanning();
                       }}
                     ]);
                  }
                }
              }}
            >
              <CircleLayer id="wp-circles" style={{ circleColor: "white", circleRadius: 5, circleStrokeWidth: 2, circleStrokeColor: THEME.primary }} />
            </ShapeSource>

            {startPoint && (
              <ShapeSource id="start-point-source" shape={{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: startPoint } }}>
                <CircleLayer id="start-point" style={{ circleColor: "#2ecc71", circleRadius: 6, circleStrokeColor: "white", circleStrokeWidth: 2 }} />
              </ShapeSource>
            )}
          </>
        )}
      </MapView>

      {(() => {
        const latitude = mapCenter[1];
        const zoom = mapZoom;
        const metersPerPixel = (156543.03392 * Math.cos(latitude * Math.PI / 180)) / Math.pow(2, zoom);
        
        const scaleOptions = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
        const targetWidth = 100; // Increased max width for the scale bar

        
        let bestDistance = scaleOptions[0];
        for (const dist of scaleOptions) {
          if (dist / metersPerPixel <= targetWidth) {
            bestDistance = dist;
          } else {
            break;
          }
        }
        
        const barWidth = bestDistance / metersPerPixel;
        const label = bestDistance >= 1000 ? `${bestDistance / 1000}km` : `${bestDistance}m`;

        return (
          <View style={styles.customScaleBar}>
            <Text style={[styles.scaleText, { width: barWidth }]}>{label}</Text>
            <View style={[styles.scaleBracket, { width: barWidth }]} />
          </View>
        );
      })()}



      {status && <View style={[styles.statusPill, { backgroundColor: status.color }]}><Text style={styles.pillText}>{status.label}</Text></View>}

      {(isRecording || isPlanning) && showStatsBox && (
        <View style={styles.statsOverlay}>
          <View style={styles.statItem}><Text style={styles.statLabel}>DISTANCE</Text><Text style={styles.statValue}>{(isPlanning ? planningStats.dist : (currentDistance / 1000)).toFixed(2)}km</Text></View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}><Text style={styles.statLabel}>TIME</Text><Text style={styles.statValue}>{isPlanning ? planningStats.time : formatTime(elapsedTime)}</Text></View>
        </View>
      )}

      <View style={styles.topRightControls}>
        <TouchableOpacity style={styles.smallButton} onPress={() => { if (cameraRef.current) cameraRef.current.setCamera({ heading: 0, animationDuration: 500 }); }}>
           <View style={{ transform: [{ rotate: `${-mapBearing}deg` }], width: 24, height: 24, justifyContent: "center", alignItems: "center" }}>
              <View style={{ width: 0, height: 0, borderLeftWidth: 4, borderRightWidth: 4, borderBottomWidth: 10, borderLeftColor: "transparent", borderRightColor: "transparent", borderBottomColor: "#e74c3c" }} />
              <View style={{ width: 0, height: 0, borderLeftWidth: 4, borderRightWidth: 4, borderTopWidth: 10, borderLeftColor: "transparent", borderRightColor: "transparent", borderTopColor: "#bdc3c7" }} />
           </View>
        </TouchableOpacity>

        <TouchableOpacity style={styles.smallButton} onPress={() => setMapStyle(mapStyle === Mapbox.StyleURL.Outdoors ? Mapbox.StyleURL.SatelliteStreet : Mapbox.StyleURL.Outdoors)}><Ionicons name="layers" size={18} color="#2c3e50" /></TouchableOpacity>
        <TouchableOpacity style={styles.smallButton} onPress={centerOnUser}><Ionicons name="locate" size={18} color={THEME.primary} /></TouchableOpacity>
        <TouchableOpacity style={styles.smallButton} onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setViewMode(viewMode === "2d" ? "3d" : "2d"); }}><Ionicons name={viewMode === "2d" ? "map-outline" : "cube-outline" } size={18} color={THEME.primary} /></TouchableOpacity>
        {isRecording && (
          <>
            <TouchableOpacity style={styles.smallButton} onPress={() => setShowStatsBox(!showStatsBox)}><Ionicons name={showStatsBox ? "eye-off" : "eye"} size={18} color={THEME.primary} /></TouchableOpacity>
            <TouchableOpacity style={[styles.smallButton, { backgroundColor: "#e74c3c" }]} onLongPress={sendSOS} delayLongPress={2000}><Ionicons name="warning" size={18} color="white" /></TouchableOpacity>
          </>
        )}
      </View>

      <View style={styles.bottomControls}>
        {!isRecording && !isPlanning && !guidedRoute && (
          <View style={styles.buttonRow}>
            <TouchableOpacity style={[styles.button, styles.startBtn]} onPress={() => startRecording()}><Text style={styles.buttonText}>Record Hike</Text></TouchableOpacity>
            <TouchableOpacity style={[styles.button, styles.planBtn]} onPress={() => setIsPlanning(true)}><Text style={styles.buttonText}>Plan Route</Text></TouchableOpacity>
          </View>
        )}
        {isPlanning && (
          <View style={styles.planningControls}>
             <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 15 }}>
                <View>
                  <Text style={styles.premiumLabel}>PLANNING ROUTE</Text>
                  <Text style={styles.premiumDistance}>{(planningStats.dist).toFixed(2)} km</Text>
                </View>
                <TouchableOpacity onPress={() => setIsSnapToPath(!isSnapToPath)} style={styles.snapBadge}>
                   <Ionicons name={isSnapToPath ? "trail-sign" : "analytics-outline"} size={14} color="white" />
                   <Text style={styles.snapText}>{isSnapToPath ? "SNAP TO TRAIL" : "OFF-ROAD"}</Text>
                </TouchableOpacity>
             </View>

             {elevationData.length > 0 && (
               <View style={styles.elevationPreview}>
                 <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 5 }}>
                    <Text style={styles.eleLabel}>Elevation Gain</Text>
                    <Text style={styles.eleValue}>{totalElevationGain.toFixed(0)}m</Text>
                 </View>
                 <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.sparklineWrapper} contentContainerStyle={styles.sparklineContent}>
                    {elevationData.map((e, i) => (
                      <View key={i} style={[styles.sparkBar, { height: Math.max(2, (e - Math.min(...elevationData)) / (Math.max(...elevationData) - Math.min(...elevationData) + 1) * 30) }]} />
                    ))}
                 </ScrollView>
               </View>
             )}

             <View style={styles.buttonRow}>
                <TouchableOpacity style={[styles.premiumBtn, { backgroundColor: "#f1f2f6" }]} onPress={() => { setIsPlanning(false); setPlannedRoute([]); setElevationData([]); setTotalElevationGain(0); }}><Text style={[styles.premiumBtnText, { color: "#7f8c8d" }]}>Cancel</Text></TouchableOpacity>
                <TouchableOpacity style={[styles.premiumBtn, { backgroundColor: "#f1f2f6" }]} onPress={undoPlanning}><Ionicons name="arrow-undo" size={20} color={THEME.primary} /></TouchableOpacity>
                <TouchableOpacity style={[styles.premiumBtn, { backgroundColor: THEME.primary }]} onPress={() => setShowSaveModal(true)}><Text style={styles.premiumBtnText}>Save Route</Text></TouchableOpacity>
             </View>
          </View>
        )}

        <Modal visible={showSaveModal} animationType="slide" transparent>
          <View style={styles.modalBg}>
            <View style={[styles.modalContent, { backgroundColor: "rgba(255, 255, 255, 0.98)" }]}>
              <Text style={styles.modalTitle}>Save Your Hike</Text>
              
              <TextInput style={styles.input} placeholder="Hike Title" value={hikeTitle} onChangeText={setHikeTitle} placeholderTextColor="#95a5a6" />
              <TextInput style={[styles.input, { height: 80 }]} placeholder="Description" value={hikeDescription} onChangeText={setHikeDescription} multiline placeholderTextColor="#95a5a6" />
              
              <Text style={styles.label}>DIFFICULTY (1-5)</Text>
              <View style={{ flexDirection: "row", gap: 10, marginVertical: 10 }}>
                {[1,2,3,4,5].map(d => (
                  <TouchableOpacity key={d} onPress={() => setHikeDifficulty(d)} style={[styles.diffBtn, hikeDifficulty === d && { backgroundColor: THEME.primary }]}>
                    <Text style={[styles.diffText, hikeDifficulty === d && { color: "white" }]}>{d}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={styles.modalActions}>
                <TouchableOpacity style={[styles.premiumBtn, { backgroundColor: "#f1f2f6" }]} onPress={() => setShowSaveModal(false)}><Text style={[styles.premiumBtnText, { color: "#7f8c8d" }]}>Cancel</Text></TouchableOpacity>
                <TouchableOpacity style={[styles.premiumBtn, { backgroundColor: THEME.primary }]} disabled={isSaving} onPress={async () => {
                  if (!hikeTitle) return Alert.alert("Error", "Please enter a title.");
                  setIsSaving(true);
                  try {
                    const payload = {
                      title: hikeTitle,
                      description: hikeDescription,
                      difficulty: hikeDifficulty,
                      distance_km: planningStats.dist,
                      elevation_gain_m: totalElevationGain,
                      estimated_duration_minutes: Math.round(planningStats.dist * 13.3), // Roughly 4.5km/h
                      start_location: { type: "Point", coordinates: plannedRoute[0] },
                      path: plannedRoute.map((p, i) => ({ lat: p[1], lng: p[0], altitude: elevationData[Math.floor(i / (plannedRoute.length / elevationData.length))] || 0, timestamp: new Date().toISOString() })),
                    };
                    const token = await AsyncStorage.getItem("user_token");
                    const res = await fetch(`${process.env.EXPO_PUBLIC_API_URL}/hike/user-planned`, {
                      method: "POST",
                      headers: { 
                        "Content-Type": "application/json",
                        ...(token ? { "Authorization": `Bearer ${token}` } : {})
                      },
                      body: JSON.stringify(payload)
                    });
                    if (res.ok) {
                      Alert.alert("Success", "Hike saved to your collection.");
                      setShowSaveModal(false);
                      setIsPlanning(false);
                      setPlannedRoute([]);
                      setElevationData([]);
                      setTotalElevationGain(0);
                    } else { throw new Error("Failed to save"); }
                  } catch (e) { Alert.alert("Error", "Could not save hike."); } finally { setIsSaving(false); }
                }}>
                  {isSaving ? <ActivityIndicator color="white" /> : <Text style={styles.premiumBtnText}>Confirm Save</Text>}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
        {guidedRoute && !isRecording && (
          <View style={styles.planningControls}>
            <Text style={styles.planningText}>Guided Hike Ready</Text>
            <View style={styles.buttonRow}>
              <TouchableOpacity style={[styles.button, styles.discardBtn]} onPress={() => setGuidedRoute(null)}><Text style={styles.buttonText}>Cancel</Text></TouchableOpacity>
              <TouchableOpacity style={[styles.button, styles.startBtn]} onPress={() => startRecording()}><Text style={styles.buttonText}>Start Hike</Text></TouchableOpacity>
            </View>
          </View>
        )}
        {isRecording && (
          <View style={styles.buttonRow}>
            <TouchableOpacity style={[styles.button, { backgroundColor: isPaused ? "#2ecc71" : "#e67e22" }]} onPress={() => setIsPaused(!isPaused)}><Text style={styles.buttonText}>{isPaused ? "Resume" : "Pause"}</Text></TouchableOpacity>
            <TouchableOpacity style={[styles.button, styles.stopBtn]} onPress={() => setIsRecording(false)}><Text style={styles.buttonText}>Finish</Text></TouchableOpacity>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  map: { flex: 1 },
  customScaleBar: { position: "absolute", top: 180, left: 24, padding: 5, pointerEvents: "none", alignItems: "center" },
  scaleBracket: { height: 6, borderBottomWidth: 1.5, borderLeftWidth: 1.5, borderRightWidth: 1.5, borderColor: THEME.primary },
  scaleText: { fontSize: 10, color: THEME.primary, fontWeight: "bold", textAlign: "center", marginBottom: 2, textShadowColor: "white", textShadowOffset: { width: 1, height: 1 }, textShadowRadius: 1 },


  statsOverlay: { position: "absolute", top: 140, left: 20, right: 80, backgroundColor: "rgba(255,255,255,0.95)", borderRadius: 15, padding: 10, flexDirection: "row", justifyContent: "space-around", shadowOpacity: 0.1, shadowRadius: 10, elevation: 5 },
  statItem: { alignItems: "center" },
  statLabel: { fontSize: 7, color: "#7f8c8d", fontWeight: "bold" },
  statValue: { fontSize: 12, fontWeight: "bold", color: "#2c3e50" },
  statDivider: { width: 1, height: "100%", backgroundColor: "#f1f2f6" },
  statusPill: { position: "absolute", top: 140, alignSelf: "center", paddingHorizontal: 15, paddingVertical: 5, borderRadius: 20 },
  pillText: { color: "white", fontSize: 10, fontWeight: "bold" },
  topRightControls: { position: "absolute", top: 140, right: 20, gap: 10 }, 
  bottomControls: { position: "absolute", bottom: 40, left: 20, right: 20 },
  buttonRow: { flexDirection: "row", justifyContent: "space-between", gap: 10 },
  planningControls: { backgroundColor: "rgba(255,255,255,0.92)", padding: 15, borderRadius: 25, gap: 12, borderWidth: 1, borderColor: "rgba(0,0,0,0.05)" },
  planningText: { fontSize: 10, fontWeight: "bold", color: "#3498db" },
  button: { flex: 1, height: 50, borderRadius: 15, justifyContent: "center", alignItems: "center" },
  startBtn: { backgroundColor: "#2ecc71" },
  planBtn: { backgroundColor: "#3498db" },
  stopBtn: { backgroundColor: "#e74c3c" },
  saveBtn: { backgroundColor: "#2ecc71" },
  discardBtn: { backgroundColor: "#95a5a6" },
  buttonText: { color: "white", fontWeight: "bold", fontSize: 14 },
  smallButton: { backgroundColor: "white", width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center", shadowOpacity: 0.1, shadowRadius: 5, elevation: 2 },
  
  // Premium Planning UI
  premiumLabel: { fontSize: 8, fontWeight: "900", color: THEME.primary, letterSpacing: 1, opacity: 0.6 },
  premiumDistance: { fontSize: 24, fontWeight: "bold", color: THEME.on_surface },
  snapBadge: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: THEME.primary, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12 },
  snapText: { color: "white", fontSize: 9, fontWeight: "bold" },
  elevationPreview: { backgroundColor: "rgba(0,0,0,0.03)", borderRadius: 15, padding: 12, marginBottom: 15 },
  eleLabel: { fontSize: 10, color: THEME.text_dim, fontWeight: "600" },
  eleValue: { fontSize: 12, color: THEME.on_surface, fontWeight: "bold" },
  sparklineWrapper: { height: 30, marginTop: 10 },
  sparklineContent: { flexDirection: "row", alignItems: "flex-end", paddingRight: 20 },
  sparkBar: { width: 3, backgroundColor: THEME.primary, borderRadius: 1, marginRight: 2, opacity: 0.8 },
  premiumBtn: { flex: 1, height: 48, borderRadius: 16, justifyContent: "center", alignItems: "center" },
  premiumBtnText: { color: "white", fontWeight: "700", fontSize: 13 },

  modalBg: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "center", padding: 20 },
  modalContent: { borderRadius: 30, padding: 25, overflow: "hidden" },
  modalTitle: { fontSize: 24, fontWeight: "bold", color: THEME.on_surface, marginBottom: 20 },
  input: { backgroundColor: "rgba(0,0,0,0.05)", borderRadius: 15, padding: 15, marginBottom: 15, color: THEME.on_surface, fontSize: 16 },
  label: { fontSize: 10, fontWeight: "bold", color: THEME.text_dim, marginTop: 10 },
  diffBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: "#f1f2f6", justifyContent: "center", alignItems: "center" },
  diffText: { fontWeight: "bold", color: THEME.on_surface },
  modalActions: { flexDirection: "row", gap: 15, marginTop: 25 },
});
