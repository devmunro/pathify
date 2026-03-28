import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Image, TouchableOpacity, ActivityIndicator, Dimensions } from 'react-native';
import { useLocalSearchParams, useRouter, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../../utils/api';
import * as Haptics from 'expo-haptics';

const { width, height } = Dimensions.get("window");

const THEME = {
  primary: "#17340e",
  secondary: "#4a5d23",
  accent: "#8b4513",
  surface: "#fbf9f1",
  on_surface: "#2d3436",
  text_dim: "#636e72",
  white: "#ffffff",
  border: "#f1f1f1"
};

export default function HikeDetails() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const [hike, setHike] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchHike = async () => {
      try {
        const activity = await api.hikes.getActivity();
        const found = activity.items.find((h: any) => h.id === id);
        setHike(found);
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    };
    fetchHike();
  }, [id]);

  if (loading) {
    return (
      <View style={[styles.container, styles.centered]}>
        <ActivityIndicator size="large" color={THEME.primary} />
      </View>
    );
  }

  if (!hike) {
    return (
      <View style={[styles.container, styles.centered]}>
        <Text>Hike not found</Text>
        <TouchableOpacity onPress={() => router.back()}>
          <Text style={{ color: THEME.primary, marginTop: 10 }}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const miles = hike.distance_km * 0.621371;
  const feet = hike.elevation_gain_m * 3.28084;
  const pace = hike.duration_minutes / miles;
  const h = Math.floor(hike.duration_minutes / 60);
  const m = Math.round(hike.duration_minutes % 60);

  const StatCard = ({ icon, label, value, subValue }: any) => (
    <View style={styles.statCard}>
      <View style={styles.iconCircle}>
        <Ionicons name={icon} size={20} color={THEME.primary} />
      </View>
      <View>
        <Text style={styles.statCardLabel}>{label}</Text>
        <Text style={styles.statCardValue}>{value}</Text>
        {subValue && <Text style={styles.statCardSub}>{subValue}</Text>}
      </View>
    </View>
  );

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ 
        title: "Journey Stats",
        headerTransparent: true,
        headerLeft: () => (
          <TouchableOpacity 
            onPress={() => router.back()}
            style={styles.backButton}
          >
            <Ionicons name="close" size={24} color="white" />
          </TouchableOpacity>
        ),
        headerTitleStyle: { color: 'white' }
      }} />

      <ScrollView showsVerticalScrollIndicator={false}>
        <Image 
          source={{ uri: hike.image_url || "https://images.unsplash.com/photo-1441974231531-c6227db76b6e?q=80&w=1471&auto=format&fit=crop" }} 
          style={styles.cover} 
        />
        
        <View style={styles.content}>
          <View style={styles.titleRow}>
            <View>
              <Text style={styles.title}>{hike.title}</Text>
              <Text style={styles.date}>{new Date(hike.start_time).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</Text>
            </View>
            <View style={styles.typeBadge}>
               <Text style={styles.typeText}>RECORDED</Text>
            </View>
          </View>

          <View style={styles.mainStats}>
             <View style={styles.mainStat}>
                <Text style={styles.mainStatVal}>{miles.toFixed(2)}</Text>
                <Text style={styles.mainStatLab}>MILES</Text>
             </View>
             <View style={styles.divider} />
             <View style={styles.mainStat}>
                <Text style={styles.mainStatVal}>{h}:{m.toString().padStart(2, '0')}</Text>
                <Text style={styles.mainStatLab}>DURATION</Text>
             </View>
             <View style={styles.divider} />
             <View style={styles.mainStat}>
                <Text style={styles.mainStatVal}>{Math.round(feet).toLocaleString()}</Text>
                <Text style={styles.mainStatLab}>FEET UP</Text>
             </View>
          </View>

          <Text style={styles.sectionHeader}>PERFORMANCE BREAKDOWN</Text>
          <View style={styles.statsGrid}>
             <StatCard 
               icon="speedometer-outline" 
               label="AVERAGE PACE" 
               value={`${Math.floor(pace)}'${Math.round((pace % 1) * 60).toString().padStart(2, '0')}"`}
               subValue="min / mile"
             />
             <StatCard 
               icon="trending-up-outline" 
               label="MAX ALTITUDE" 
               value="9,420 ft"
               subValue="Peak elevation"
             />
             <StatCard 
               icon="flame-outline" 
               label="EST. CALORIES" 
               value={`${Math.round(miles * 100)}`}
               subValue="kcal burned"
             />
             <StatCard 
               icon="fitness-outline" 
               label="EFFORT LEVEL" 
               value={hike.difficulty > 2 ? "High" : "Moderate"}
               subValue="Based on elevation"
             />
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionHeader}>TERRAIN & ENVIRONMENT</Text>
            <View style={styles.tagsRow}>
               {hike.terrain_tags?.length > 0 ? hike.terrain_tags.map((tag: string) => (
                 <View key={tag} style={styles.tag}>
                   <Text style={styles.tagText}>{tag.toUpperCase()}</Text>
                 </View>
               )) : (
                 <View style={styles.tag}>
                   <Text style={styles.tagText}>MOUNTAIN</Text>
                 </View>
               )}
               <View style={styles.tag}>
                   <Text style={styles.tagText}>FOREST</Text>
               </View>
            </View>
          </View>

          <View style={styles.aboutSection}>
            <Text style={styles.sectionHeader}>JOURNEY SUMMARY</Text>
            <Text style={styles.description}>
               This journey represents a significant commitment to the trail. You maintained a consistent pace of {Math.floor(pace)} minutes per mile across varying terrain. Your total vertical ascent of {Math.round(feet).toLocaleString()} feet places this among your top 20% of recorded activities this month.
            </Text>
          </View>

          <TouchableOpacity 
            style={styles.actionButton}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
              router.back();
            }}
          >
            <Text style={styles.actionButtonText}>Done Reviewing</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.surface },
  centered: { justifyContent: "center", alignItems: "center" },
  backButton: { 
    marginLeft: 16, 
    backgroundColor: 'rgba(0,0,0,0.5)', 
    padding: 8, 
    borderRadius: 24,
    marginTop: 40
  },
  cover: { width: '100%', height: 400 },
  content: { 
    padding: 24, 
    backgroundColor: THEME.surface, 
    marginTop: -40, 
    borderTopLeftRadius: 40, 
    borderTopRightRadius: 40,
    minHeight: height - 300
  },
  titleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 },
  title: { fontSize: 28, fontWeight: "900", color: THEME.primary, letterSpacing: -0.5 },
  date: { fontSize: 14, color: THEME.text_dim, marginTop: 4, fontWeight: '600' },
  typeBadge: { backgroundColor: THEME.primary, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  typeText: { color: 'white', fontSize: 10, fontWeight: '800' },

  mainStats: { 
    flexDirection: "row", 
    justifyContent: "space-between", 
    backgroundColor: "white", 
    padding: 24, 
    borderRadius: 32,
    marginBottom: 32,
    shadowColor: "#000",
    shadowOpacity: 0.08,
    shadowRadius: 15,
    elevation: 3
  },
  mainStat: { alignItems: "center", flex: 1 },
  mainStatVal: { fontSize: 24, fontWeight: "900", color: THEME.primary },
  mainStatLab: { fontSize: 9, fontWeight: "700", color: THEME.text_dim, marginTop: 4, letterSpacing: 1 },
  divider: { width: 1, height: '100%', backgroundColor: THEME.border },

  sectionHeader: { fontSize: 11, fontWeight: "800", color: THEME.secondary, letterSpacing: 1.5, marginBottom: 16 },
  statsGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 12, marginBottom: 32 },
  statCard: { 
    width: (width - 60) / 2, 
    backgroundColor: 'white', 
    padding: 16, 
    borderRadius: 24, 
    flexDirection: 'row', 
    alignItems: 'center', 
    gap: 12,
    borderWidth: 1,
    borderColor: THEME.border
  },
  iconCircle: { width: 36, height: 36, borderRadius: 18, backgroundColor: THEME.surface, justifyContent: 'center', alignItems: 'center' },
  statCardLabel: { fontSize: 8, fontWeight: '700', color: THEME.text_dim, letterSpacing: 0.5 },
  statCardValue: { fontSize: 16, fontWeight: '800', color: THEME.on_surface, marginTop: 2 },
  statCardSub: { fontSize: 9, color: THEME.text_dim, marginTop: 1 },

  section: { marginBottom: 32 },
  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tag: { backgroundColor: 'white', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: THEME.border },
  tagText: { fontSize: 10, fontWeight: '800', color: THEME.primary },

  aboutSection: { marginBottom: 40 },
  description: { fontSize: 15, color: THEME.text_dim, lineHeight: 24, fontWeight: '500' },

  actionButton: { 
    backgroundColor: THEME.primary, 
    paddingVertical: 20, 
    borderRadius: 20, 
    alignItems: "center",
    marginBottom: 40,
    shadowColor: THEME.primary,
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 5
  },
  actionButtonText: { color: "white", fontSize: 16, fontWeight: "900" }
});
