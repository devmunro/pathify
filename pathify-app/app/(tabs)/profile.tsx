import React from "react";
import { View, Text, StyleSheet, TouchableOpacity, Image } from "react-native";
import { Ionicons } from "@expo/vector-icons";

const THEME = {
  primary: "#17340e",
  surface: "#fbf9f1",
  on_surface: "#1b1c17",
  secondary: "#805533",
  text_dim: "#73796e",
};

export default function ProfileScreen() {
  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.avatarContainer}>
          <Ionicons name="person-circle" size={100} color={THEME.primary} />
        </View>
        <Text style={styles.name}>Adventurer</Text>
        <Text style={styles.bio}>Exploring the world, one trail at a time.</Text>
      </View>

      <View style={styles.section}>
        <TouchableOpacity style={styles.menuItem}>
          <Ionicons name="settings-outline" size={24} color={THEME.on_surface} />
          <Text style={styles.menuText}>Settings</Text>
          <Ionicons name="chevron-forward" size={20} color={THEME.text_dim} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.menuItem}>
          <Ionicons name="help-circle-outline" size={24} color={THEME.on_surface} />
          <Text style={styles.menuText}>Help & Support</Text>
          <Ionicons name="chevron-forward" size={20} color={THEME.text_dim} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.menuItem}>
          <Ionicons name="log-out-outline" size={24} color="#e74c3c" />
          <Text style={[styles.menuText, { color: "#e74c3c" }]}>Log Out</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.surface, paddingTop: 80 },
  header: { alignItems: "center", marginBottom: 40 },
  avatarContainer: { marginBottom: 15 },
  name: { fontSize: 28, fontWeight: "bold", color: THEME.primary },
  bio: { fontSize: 16, color: THEME.text_dim, marginTop: 5 },
  section: { paddingHorizontal: 24 },
  menuItem: { flexDirection: "row", alignItems: "center", paddingVertical: 18, borderBottomWidth: 1, borderBottomColor: "#eaeae0" },
  menuText: { flex: 1, fontSize: 16, fontWeight: "600", color: THEME.on_surface, marginLeft: 15 },
});
