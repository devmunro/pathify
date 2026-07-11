import "maplibre-gl/dist/maplibre-gl.css";

import React from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import MapLibreMap, { Layer, MapRef, Marker, NavigationControl, Source } from "react-map-gl/maplibre";
import type { LngLatBoundsLike } from "maplibre-gl";
import { THEME } from "../../constants/Theme";
import { PathifyError } from "../../utils/api";
import { transformPath } from "../../utils/geo";
import type { LiveSession } from "../../types/domain";

const MAP_STYLE = "https://demotiles.maplibre.org/style.json";
const API_BASE = process.env.EXPO_PUBLIC_API_URL?.trim() || "";

function getBounds(points: number[][]): LngLatBoundsLike | null {
  if (points.length === 0) return null;

  let minLng = points[0][0];
  let maxLng = points[0][0];
  let minLat = points[0][1];
  let maxLat = points[0][1];

  for (const [lng, lat] of points) {
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  }

  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ] as LngLatBoundsLike;
}

async function fetchPublicLiveShare(shareId: string): Promise<LiveSession> {
  if (!API_BASE) {
    throw new PathifyError("Missing public API URL for live share.", 0, "CONFIG");
  }

  const response = await fetch(`${API_BASE}/hike/live/${shareId}`, {
    headers: { "Content-Type": "application/json" },
  });

  if (!response.ok) {
    throw new PathifyError("Live hike not found", response.status, response.status === 404 ? "SERVER" : "NETWORK");
  }

  return (await response.json()) as LiveSession;
}

async function postPublicCheer(shareId: string): Promise<{ status: string; cheer_count: number }> {
  if (!API_BASE) {
    throw new PathifyError("Missing public API URL for live share.", 0, "CONFIG");
  }

  const response = await fetch(`${API_BASE}/hike/live/${shareId}/cheer`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });

  if (!response.ok) {
    throw new PathifyError("Unable to send cheer", response.status, response.status === 429 ? "SERVER" : "NETWORK");
  }

  return (await response.json()) as { status: string; cheer_count: number };
}

export default function LiveShareScreenWeb() {
  const { shareId } = useLocalSearchParams();
  const [liveSession, setLiveSession] = React.useState<LiveSession | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const mapRef = React.useRef<MapRef>(null);

  const loadSession = React.useCallback(async () => {
    if (!shareId || typeof shareId !== "string") return;
    try {
      const session = await fetchPublicLiveShare(shareId);
      setLiveSession(session);
      setErrorMessage(null);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Unable to load live hike");
      setLiveSession(null);
    }
  }, [shareId]);

  React.useEffect(() => {
    void loadSession().finally(() => setLoading(false));
  }, [loadSession]);

  React.useEffect(() => {
    if (!shareId || typeof shareId !== "string") return;
    const intervalId = setInterval(() => {
      void loadSession();
    }, 8000);
    return () => clearInterval(intervalId);
  }, [loadSession, shareId]);

  const plannedRoute = React.useMemo(() => transformPath(liveSession?.planned_route ?? []), [liveSession?.planned_route]);
  const livePath = React.useMemo(() => transformPath(liveSession?.path ?? []), [liveSession?.path]);
  const latestPoint = livePath.length > 0 ? livePath[livePath.length - 1] : null;

  const routeBounds = React.useMemo(() => {
    const combinedPoints = [...plannedRoute, ...livePath];
    return getBounds(combinedPoints);
  }, [plannedRoute, livePath]);

  React.useEffect(() => {
    if (!routeBounds || !mapRef.current) return;

    mapRef.current.fitBounds(routeBounds, {
      padding: 60,
      duration: 1200,
    });
  }, [routeBounds]);

  const plannedRouteGeoJson = React.useMemo(
    () => ({
      type: "FeatureCollection",
      features: plannedRoute.length > 1
        ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: plannedRoute } }]
        : [],
    }),
    [plannedRoute]
  );

  const liveRouteGeoJson = React.useMemo(
    () => ({
      type: "FeatureCollection",
      features: livePath.length > 1
        ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: livePath } }]
        : [],
    }),
    [livePath]
  );

  const handleCheer = async () => {
    if (!shareId || typeof shareId !== "string") return;
    const response = await postPublicCheer(shareId);
    setLiveSession((session) => (session ? { ...session, cheer_count: response.cheer_count } : session));
  };


  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await loadSession();
    } finally {
      setRefreshing(false);
    }
  };

  if (loading) {
    return (
      <View style={[styles.container, styles.centered]}>
        <ActivityIndicator size="large" color={THEME.primary} />
      </View>
    );
  }

  if (!liveSession) {
    return (
      <View style={[styles.container, styles.centered]}>
        <Text style={styles.title}>Live hike not found</Text>
        {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void handleRefresh()} tintColor={THEME.primary} />}
    >
      <Text style={styles.kicker}>{liveSession.is_live ? "LIVE HIKE" : "HIKE ENDED"}</Text>
      <Text style={styles.title}>{liveSession.title}</Text>

      <View style={styles.mapShell}>
        <MapLibreMap
          ref={mapRef}
          initialViewState={{
            longitude: latestPoint?.[0] ?? -2.103,
            latitude: latestPoint?.[1] ?? 54.5582,
            zoom: 13,
          }}
          mapStyle={MAP_STYLE}
          style={styles.map}
        >
          <NavigationControl position="top-right" />

          {plannedRoute.length > 1 && (
            <Source id="planned-route" type="geojson" data={plannedRouteGeoJson as any}>
              <Layer
                id="planned-route-line"
                type="line"
                paint={{
                  "line-color": THEME.secondary,
                  "line-width": 4,
                  "line-opacity": 0.8,
                  "line-dasharray": [1.6, 1.6],
                }}
              />
            </Source>
          )}

          {livePath.length > 1 && (
            <Source id="live-route" type="geojson" data={liveRouteGeoJson as any}>
              <Layer
                id="live-route-line"
                type="line"
                paint={{
                  "line-color": THEME.primary,
                  "line-width": 5,
                  "line-opacity": 0.92,
                }}
              />
            </Source>
          )}

          {latestPoint && (
            <Marker longitude={latestPoint[0]} latitude={latestPoint[1]} anchor="center">
              <View style={styles.liveMarker}>
                <View style={styles.liveMarkerDot} />
              </View>
            </Marker>
          )}
        </MapLibreMap>
      </View>

      <View style={styles.statsRow}>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>DISTANCE</Text>
          <Text style={styles.statValue}>{liveSession.distance_km.toFixed(2)} km</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>ELEVATION</Text>
          <Text style={styles.statValue}>{Math.round(liveSession.elevation_gain_m)} m</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>CHEERS</Text>
          <Text style={styles.statValue}>{liveSession.cheer_count}</Text>
        </View>
      </View>

      <TouchableOpacity style={styles.cheerButton} onPress={() => void handleCheer()}>
        <Ionicons name="megaphone-outline" size={18} color={THEME.on_primary} />
        <Text style={styles.cheerButtonText}>Send Cheer</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.surface },
  centered: { justifyContent: "center", alignItems: "center" },
  content: { padding: 20, paddingBottom: 60 },
  kicker: {
    fontFamily: THEME.fonts.title,
    color: THEME.secondary,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1,
    marginBottom: 8,
    marginTop: 30,
  },
  title: {
    fontFamily: THEME.fonts.display,
    color: THEME.primary,
    fontSize: 30,
    marginBottom: 16,
  },
  errorText: {
    fontFamily: THEME.fonts.body,
    color: THEME.text_dim,
    fontSize: 14,
    maxWidth: 420,
    textAlign: "center",
  },
  mapShell: {
    overflow: "hidden",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: THEME.outline_variant,
    marginBottom: 16,
  },
  map: { height: 420, width: "100%" },
  statsRow: { flexDirection: "row", gap: 10, marginBottom: 16 },
  statCard: {
    flex: 1,
    backgroundColor: THEME.surface_container_lowest,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: THEME.surface_container,
  },
  statLabel: {
    fontFamily: THEME.fonts.title,
    fontSize: 9,
    color: THEME.text_dim,
    fontWeight: "800",
    letterSpacing: 0.7,
  },
  statValue: {
    fontFamily: THEME.fonts.title,
    fontSize: 16,
    color: THEME.primary,
    fontWeight: "800",
    marginTop: 4,
  },
  cheerButton: {
    backgroundColor: THEME.primary,
    borderRadius: 18,
    paddingVertical: 16,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  cheerButtonText: {
    color: THEME.on_primary,
    fontFamily: THEME.fonts.title,
    fontWeight: "900",
    fontSize: 14,
  },
  liveMarker: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: THEME.surface_container_lowest,
    borderWidth: 3,
    borderColor: THEME.primary,
    justifyContent: "center",
    alignItems: "center",
    boxShadow: "0 6px 14px rgba(0,0,0,0.16)",
  },
  liveMarkerDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: THEME.primary,
  },
});
