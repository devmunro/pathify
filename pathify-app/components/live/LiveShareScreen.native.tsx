import { isShareId, useLiveViewer } from "@/hooks/useLiveViewer";
import React from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import Mapbox, { Camera, CircleLayer, MapView, ShapeSource } from "@rnmapbox/maps";
import { Ionicons } from "@expo/vector-icons";
import { GuidedRouteLayer } from "../map/GuidedRouteLayer";
import { MapViewLayer } from "../map/MapViewLayer";
import { THEME } from "../../constants/Theme";
import { transformPath } from "../../utils/geo";

export default function LiveShareScreenNative() {
  const { shareId } = useLocalSearchParams();
  if (!isShareId(shareId)) {
    return <View style={styles.centered}><Text style={styles.title}>Invalid hike link</Text></View>;
  }
  return <LiveViewer key={shareId} shareId={shareId} />;
}

function LiveViewer({ shareId }: { shareId: string }) {
  const { sending, feedback, liveSession, loading, refreshing, errorMessage, closed,
    handleRefresh, handleCheer, status, fixTime } = useLiveViewer(shareId);
  const cameraRef = React.useRef<Camera>(null);

  const plannedRoute = transformPath(liveSession?.planned_route ?? []);
  const livePath = transformPath(liveSession?.path ?? []);
  const latestPoint = livePath.length > 0 ? livePath[livePath.length - 1] : null;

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
        <Text style={styles.title}>{closed ? "Sharing finished" : "Waiting for updates"}</Text>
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
      <Text style={styles.kicker}>{status}</Text>
      <Text style={styles.title}>{liveSession.title}</Text>

      {errorMessage && <Text accessibilityLiveRegion="polite" style={styles.errorText}>{errorMessage}</Text>}
      {Number.isFinite(fixTime) && <Text>Last GPS update {new Date(fixTime).toLocaleString()}</Text>}
      {(latestPoint || plannedRoute.length > 1) && <View style={styles.mapShell}>
        <MapView
          style={styles.map}
          styleURL={Mapbox.StyleURL.Outdoors}
          logoEnabled={true}
          logoPosition={{ top: 8, left: 8 }}
          attributionEnabled={true}
          attributionPosition={{ top: 8, right: 8 }}
        >
          <Camera
            ref={cameraRef}
            defaultSettings={{
              centerCoordinate: latestPoint ? [latestPoint[0], latestPoint[1]] : [-2.103, 54.5582],
              zoomLevel: 13,
              pitch: 0,
            }}
          />
          <MapViewLayer viewMode="2d" />
          <GuidedRouteLayer previewRoute={plannedRoute} />
          {livePath.length > 1 ? <GuidedRouteLayer previewRoute={livePath} completedRoute={livePath} /> : null}
          {latestPoint ? (
            <ShapeSource
              id="live-hiker-source"
              shape={{
                type: "FeatureCollection",
                features: [
                  {
                    type: "Feature",
                    properties: {},
                    geometry: { type: "Point", coordinates: [latestPoint[0], latestPoint[1]] },
                  },
                ],
              }}
            >
              <CircleLayer
                id="live-hiker-marker"
                style={{
                  circleRadius: 8,
                  circleColor: THEME.primary,
                  circleStrokeWidth: 3,
                  circleStrokeColor: THEME.surface_container_lowest,
                }}
              />
            </ShapeSource>
          ) : null}
        </MapView>
      </View>}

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

      {closed ? (
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>SHARING ENDED</Text>
          <Text>{liveSession.ended_at ? new Date(liveSession.ended_at).toLocaleString() : "Finished"}</Text>
          <Text>Location and route hidden</Text>
        </View>
      ) : <>
      <Text accessibilityLiveRegion="polite">{feedback}</Text>
      <TouchableOpacity accessibilityRole="button" disabled={sending || !!errorMessage} style={[styles.cheerButton, (sending || !!errorMessage) && { opacity: 0.6 }]} onPress={() => void handleCheer()}>
        <Ionicons name="megaphone-outline" size={18} color={THEME.on_primary} />
        <Text style={styles.cheerButtonText}>{sending ? "Sending…" : "Send Cheer"}</Text>
      </TouchableOpacity>
      </>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  errorText: { color: THEME.error, paddingVertical: 8 },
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
  mapShell: {
    overflow: "hidden",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: THEME.outline_variant,
    marginBottom: 16,
  },
  map: { height: 360, width: "100%" },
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
});
