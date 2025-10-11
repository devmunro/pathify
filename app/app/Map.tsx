import React from "react";
import { View, Dimensions } from "react-native";
import MapView, { Marker, Polyline } from "react-native-maps";

const { width, height } = Dimensions.get("window");

// Coordinates for key locations along the route
const trailMarkers = [
  {
    id: 124,
    title: "Bowes Loop fingerpost",
    latitude: 54.5582,
    longitude: -2.104,
  },
  {
    id: 125,
    title: "Railway sleeper guide post",
    latitude: 54.5789,
    longitude: -2.1103,
  },
  { id: 126, title: "Gate in wall", latitude: 54.5835, longitude: -2.1114 },
  {
    id: 127,
    title: "Stone stile with white paint",
    latitude: 54.6025,
    longitude: -2.1207,
  },
  {
    id: 128,
    title: "Awkward metal gate beside ruin",
    latitude: 54.6048,
    longitude: -2.1156,
  },
  {
    id: 129,
    title: "Gate in wall across path",
    latitude: 54.6084,
    longitude: -2.1086,
  },
  {
    id: 130,
    title: "Cairn beside small disused quarry",
    latitude: 54.6117,
    longitude: -2.1028,
  },
  {
    id: 131,
    title: "Stile with dog slot and black gate",
    latitude: 54.6137,
    longitude: -2.0924,
  },
  {
    id: 132,
    title: "Gate onto road beside fingerpost",
    latitude: 54.6187,
    longitude: -2.0854,
  },
];

// Create polyline coordinates from markers
const trailPolyline = trailMarkers.map((marker) => ({
  latitude: marker.latitude,
  longitude: marker.longitude,
}));

export default function HikingMap() {
  return (
    <View style={{ flex: 1 }}>
      <MapView
        style={{ width, height }}
        initialRegion={{
          latitude: 54.383,
          longitude: -2.103,
          latitudeDelta: 0.05,
          longitudeDelta: 0.05,
        }}
        showsUserLocation={true}
        mapType="terrain" // built-in terrain map
        toolbarEnabled={false}
      >
        {/* Trail markers */}
        {trailMarkers.map((marker) => (
          <Marker
            key={marker.id}
            coordinate={{
              latitude: marker.latitude,
              longitude: marker.longitude,
            }}
            title={marker.title}
          />
        ))}

        {/* Polyline connecting the trail */}
        <Polyline
          coordinates={trailPolyline}
          strokeColor="#FF5733" // orange color
          strokeWidth={4}
        />
      </MapView>
    </View>
  );
}
