import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { View, StyleSheet } from "react-native";

export default function TabsLayout() {
  return (
    <Tabs screenOptions={{ 
      headerShown: false,
      tabBarStyle: {
        backgroundColor: "#fbf9f1",
        borderTopWidth: 0,
        height: 90,
        paddingBottom: 30,
        paddingTop: 10,
      },
      tabBarActiveTintColor: "#17340e",
      tabBarInactiveTintColor: "#73796e",
    }}>
      <Tabs.Screen
        name="home"
        options={{
          title: "EXPLORE",
          tabBarIcon: ({ color, focused }) => (
            <Ionicons name={focused ? "compass" : "compass-outline"} size={26} color={color} />
          ),
          tabBarLabelStyle: { fontSize: 10, fontWeight: "900", letterSpacing: 1 }
        }}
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
      />
      <Tabs.Screen
        name="map"
        options={{
          title: "MAP",
          tabBarIcon: ({ color, focused }) => (
            <View style={styles.raisedTab}>
              <Ionicons name="map" size={30} color="white" />
            </View>
          ),
          tabBarLabel: () => null, // Hide label for the central raised button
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
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: "PROFILE",
          tabBarIcon: ({ color, focused }) => (
            <Ionicons name={focused ? "person" : "person-outline"} size={24} color={color} />
          ),
          tabBarLabelStyle: { fontSize: 10, fontWeight: "900", letterSpacing: 1 }
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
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
