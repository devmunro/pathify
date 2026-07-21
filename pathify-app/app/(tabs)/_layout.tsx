import React from "react";
import { Redirect, Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { View, StyleSheet, Alert } from "react-native";
import { StatusBar } from "expo-status-bar";
import { useAuth } from "../../context/AuthContext";
import { useHike } from "../../context/HikeContext";
import { THEME } from "../../constants/Theme";

export default function TabsLayout() {
  const { isAuthenticated, isHydrating } = useAuth();
  const { isRecorderHydrating, isRecording, isLocked } = useHike();
  const tabBarStyle = isRecording
    ? { display: "none" as const }
    : {
        backgroundColor: "#fbf9f1",
        borderTopWidth: 0,
        height: 90,
        paddingBottom: 30,
        paddingTop: 10,
      };

  if (isHydrating || isRecorderHydrating) {
    return null;
  }

  if (!isAuthenticated) {
    return <Redirect href="/auth/signin" />;
  }

  const handleTabPress = (e: any) => {
    if (isLocked) {
      e.preventDefault();
      // Silently block or could play a subtle haptic/toast if needed, 
      // but "Lock" usually implies "unresponsive to accidental touches".
      return;
    }
    
    if (isRecording) {
      e.preventDefault();
      Alert.alert(
        "Recording in Progress",
        "You must finish hike first.",
        [{ text: "Back to Map", style: "cancel" }]
      );
    }
  };

  return (
    <>
      <StatusBar style="dark" backgroundColor={THEME.surface} />
      <Tabs
        screenOptions={{ 
          headerShown: false,
          sceneStyle: styles.scene,
          tabBarStyle,
          tabBarActiveTintColor: THEME.primary,
          tabBarInactiveTintColor: THEME.text_dim,
        }}
      >
        <Tabs.Screen
          name="home"
          options={{
            title: "EXPLORE",
            tabBarIcon: ({ color, focused }) => (
              <Ionicons name={focused ? "compass" : "compass-outline"} size={26} color={color} />
            ),
            tabBarLabelStyle: { fontSize: 10, fontWeight: "900", letterSpacing: 1 }
          }}
          listeners={{ tabPress: handleTabPress }}
        />
        <Tabs.Screen
          name="saved"
          options={{
            title: "SAVED",
            tabBarIcon: ({ color, focused }) => (
              <Ionicons name={focused ? "bookmark" : "bookmark-outline"} size={26} color={color} />
            ),
            tabBarLabelStyle: { fontSize: 10, fontWeight: "900", letterSpacing: 1 }
          }}
          listeners={{ tabPress: handleTabPress }}
        />
        <Tabs.Screen
          name="map"
          options={{
            title: "MAP",
            tabBarIcon: () => (
              <View style={styles.raisedTab}>
                <Ionicons name="map" size={30} color="white" />
              </View>
            ),
            tabBarLabel: () => null,
          }}
        />
        <Tabs.Screen
          name="activity"
          options={{
            title: "ACTIVITY",
            tabBarIcon: ({ color, focused }) => (
              <Ionicons name={focused ? "stats-chart" : "stats-chart-outline"} size={24} color={color} />
            ),
            tabBarLabelStyle: { fontSize: 10, fontWeight: "900", letterSpacing: 1 }
          }}
          listeners={{ tabPress: handleTabPress }}
        />
        <Tabs.Screen
          name="settings"
          options={{
            title: "SETTINGS",
            tabBarIcon: ({ color, focused }) => (
              <Ionicons name={focused ? "settings" : "settings-outline"} size={24} color={color} />
            ),
            tabBarLabelStyle: { fontSize: 10, fontWeight: "900", letterSpacing: 1 }
          }}
          listeners={{ tabPress: handleTabPress }}
        />
      </Tabs>
    </>
  );
}

const styles = StyleSheet.create({
  scene: {
    backgroundColor: THEME.surface,
  },
  raisedTab: {
    backgroundColor: "#17340e",
    width: 64,
    height: 64,
    borderRadius: 32,
    justifyContent: "center",
    alignItems: "center",
    marginTop: -40, // Raise it up
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 8,
  }
});
