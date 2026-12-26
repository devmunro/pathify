import { useAuth } from "@/context/AuthContext";
import React, { useEffect, useState } from 'react';
import { Alert, View, Text, StyleSheet, ScrollView, Image, TouchableOpacity, ActivityIndicator, Dimensions } from 'react-native';
import { useLocalSearchParams, useRouter, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../../utils/api';
import * as Haptics from 'expo-haptics';
import { getDifficultyInfo } from '../../utils/geo';
import { THEME } from '@/constants/Theme';
import { useToast } from '../../components/ToastProvider';
import { logger } from '@/utils/logger';
import { maximumKnownAltitude } from '@/utils/routePoints';
import type { HikeSummary, ActivityItem } from '@/types/domain';
import { useUnitFormatter } from '@/context/UnitPreferencesContext';

const { width, height } = Dimensions.get("window");

export default function HikeDetails() {
  const { user } = useAuth();
  return <RecordingDetail key={user?.id} owner={user?.id} />;
}

function RecordingDetail({owner}: {owner?: string}) {
  const { id } = useLocalSearchParams();
  const [deleting, setDeleting] = useState(false);
  const router = useRouter();
  const [hike, setHike] = useState<HikeSummary | ActivityItem | null>(null);
  const [loading, setLoading] = useState(true);
  const { showToast } = useToast();
  const formatter = useUnitFormatter();

  useEffect(() => {
    const fetchHike = async () => {
      if (!id) return;
      try {
        const found = await api.hikes.get(id as string);
        setHike(found);
      } catch (e) {
        logger.error("Failed to fetch hike details", e);
        showToast("Could not load hike details", "error");
      } finally {
        setLoading(false);
      }
    };
    fetchHike();
  }, [id, showToast]);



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
        <Text style={styles.errorText}>Hike not found</Text>
        <TouchableOpacity onPress={() => router.back()}>
          <Text style={{ color: THEME.primary, marginTop: 10, fontFamily: THEME.fonts.title }}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const elevationGain = hike.elevation_gain_m || 0;
  const distanceKm = hike.distance_km || 0;
  const durationMins = hike.duration_minutes || 0;

  const maxAltMeters = hike.highest_altitude_m ?? maximumKnownAltitude(hike.path || []);
  const distance = formatter.distanceKilometers(distanceKm, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const elevation = formatter.elevationMeters(elevationGain);
  const maximumAltitude = formatter.elevationMeters(maxAltMeters);
  const averagePace = formatter.pace(distanceKm * 1_000, durationMins * 60);
  const diff = hike.difficulty == null ? null : getDifficultyInfo(hike.difficulty);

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
            <Ionicons name="close" size={24} color={THEME.surface_container_lowest} />
          </TouchableOpacity>
        ),
        headerTitleStyle: { color: THEME.surface_container_lowest, fontFamily: THEME.fonts.title }
      }} />

      <ScrollView showsVerticalScrollIndicator={false}>
        {hike.image_url ? <Image source={{ uri: hike.image_url }} style={styles.cover} /> : <View style={styles.cover} />}
        
        <View style={styles.content}>
          <View style={styles.titleRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{hike.title}</Text>
              <Text style={styles.date}>{formatter.date(hike.start_time, false)}</Text>
            </View>
            {diff ? (
              <View style={[styles.diffBadge, { backgroundColor: diff.color }]}>
                <Text style={[styles.diffText, { color: diff.text }]}>{diff.label}</Text>
              </View>
            ) : null}
          </View>



          <View style={styles.mainStats}>
              <View style={styles.mainStat}>
                <Text style={styles.mainStatVal}>{distance.value}</Text>
                <Text style={styles.mainStatLab}>{distance.longUnit.toUpperCase()}</Text>
              </View>
              <View style={styles.divider} />
              <View style={styles.mainStat}>
                <Text style={styles.mainStatVal}>{formatter.durationMinutes(durationMins)}</Text>
                <Text style={styles.mainStatLab}>DURATION</Text>
              </View>
             <View style={styles.divider} />
             <View style={styles.mainStat}>
                <Text style={styles.mainStatVal}>{elevation.value}</Text>
                <Text style={styles.mainStatLab}>{elevation.unit.toUpperCase()} UP</Text>
             </View>
          </View>

          <Text style={styles.sectionHeader}>PERFORMANCE BREAKDOWN</Text>
          <View style={styles.statsGrid}>
             <StatCard 
               icon="speedometer-outline" 
               label="AVERAGE PACE" 
               value={averagePace.value}
               subValue={averagePace.value === "N/A" ? undefined : averagePace.unit}
             />
             <StatCard 
               icon="trending-up-outline" 
               label="MAX ALTITUDE" 
               value={maximumAltitude.text}
               subValue={maxAltMeters == null ? "No altitude recorded" : "Peak elevation"}
             />
          </View>

          {hike.terrain_tags && hike.terrain_tags.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionHeader}>TERRAIN & ENVIRONMENT</Text>
              <View style={styles.tagsRow}>
                 {hike.terrain_tags.map((tag: string) => (
                   <View key={tag} style={styles.tag}>
                     <Text style={styles.tagText}>{tag.toUpperCase()}</Text>
                   </View>
                 ))}
              </View>
            </View>
          )}


          {owner && !hike.is_pending && typeof id === "string" && hike.id === id &&
            /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id) && (
              <TouchableOpacity accessibilityRole="button" disabled={deleting}
                style={{ paddingVertical: 16, alignItems: "center" }}
                onPress={() => Alert.alert("Delete this hike?", "This removes the completed recording and its points from your account. This cannot be undone.", [
                  { text: "Cancel", style: "cancel" },
                  { text: "Delete hike", style: "destructive", onPress: async () => {
                    setDeleting(true);
                    try {
                      await api.hikes.deleteCompleted(owner, id);
                      router.back();
                    } catch {
                      setDeleting(false);
                      showToast("Deletion could not be confirmed. Reconnect and retry.", "error");
                    }
                  } },
                ])}>
                <Text style={{ color: THEME.error }}>{deleting ? "Deleting..." : "Delete hike"}</Text>
              </TouchableOpacity>
            )}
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
  errorText: { fontFamily: THEME.fonts.body, fontSize: 16, color: THEME.text_dim },
  backButton: { 
    marginLeft: 16, 
    backgroundColor: THEME.scrim, 
    padding: 8, 
    borderRadius: 24,
    marginTop: 40
  },
  cover: { width: '100%', height: 280, backgroundColor: THEME.primary },
  content: { 
    padding: 24, 
    backgroundColor: THEME.surface, 
    marginTop: -40, 
    borderTopLeftRadius: 40, 
    borderTopRightRadius: 40,
    minHeight: height - 300
  },
  titleRow: { 
    flexDirection: 'row', 
    justifyContent: 'space-between', 
    alignItems: 'flex-start', 
    marginBottom: 24 
  },
  title: { 
    fontFamily: THEME.fonts.display,
    fontSize: 28, 
    color: THEME.primary, 
    letterSpacing: -0.5 
  },
  date: { 
    fontFamily: THEME.fonts.body,
    fontSize: 14, 
    color: THEME.text_dim, 
    marginTop: 4, 
    fontWeight: '600' 
  },
  diffBadge: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: THEME.radius.md },
  diffText: { fontFamily: THEME.fonts.title, fontSize: 10, fontWeight: '800' },

  actionRow: { 
    flexDirection: 'row', 
    gap: 12, 
    marginBottom: 32,
    marginTop: -8
  },
  miniAction: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    paddingHorizontal: 16, 
    paddingVertical: 10, 
    borderRadius: 20, 
    gap: 6,
    borderWidth: 1,
    borderColor: THEME.surface_container
  },
  miniActionText: { 
    fontFamily: THEME.fonts.title, 
    fontSize: 11, 
    fontWeight: '700', 
    color: THEME.primary 
  },

  mainStats: { 
    flexDirection: "row", 
    justifyContent: "space-between", 
    backgroundColor: THEME.surface_container_lowest, 
    padding: 24, 
    borderRadius: 32,
    marginBottom: 32,
    shadowColor: THEME.on_surface,
    shadowOpacity: 0.08,
    shadowRadius: 15,
    elevation: 3
  },
  mainStat: { alignItems: "center", flex: 1 },
  mainStatVal: { 
    fontFamily: THEME.fonts.display,
    fontSize: 24, 
    color: THEME.primary 
  },
  mainStatLab: { 
    fontFamily: THEME.fonts.title,
    fontSize: 9, 
    fontWeight: "700", 
    color: THEME.text_dim, 
    marginTop: 4, 
    letterSpacing: 1 
  },
  divider: { width: 1, height: '100%', backgroundColor: THEME.surface_container },

  sectionHeader: { 
    fontFamily: THEME.fonts.title,
    fontSize: 11, 
    fontWeight: "800", 
    color: THEME.secondary, 
    letterSpacing: 1.5, 
    marginBottom: 16 
  },
  statsGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 12, marginBottom: 32 },
  statCard: { 
    width: (width - 60) / 2, 
    backgroundColor: THEME.surface_container_lowest, 
    padding: 16, 
    borderRadius: 24, 
    flexDirection: 'row', 
    alignItems: 'center', 
    gap: 12,
    borderWidth: 1,
    borderColor: THEME.surface_container
  },
  iconCircle: { width: 36, height: 36, borderRadius: 18, backgroundColor: THEME.surface, justifyContent: 'center', alignItems: 'center' },
  statCardLabel: { 
    fontFamily: THEME.fonts.title,
    fontSize: 8, 
    fontWeight: '700', 
    color: THEME.text_dim, 
    letterSpacing: 0.5 
  },
  statCardValue: { 
    fontFamily: THEME.fonts.title,
    fontSize: 16, 
    fontWeight: '800', 
    color: THEME.on_surface, 
    marginTop: 2 
  },
  statCardSub: { 
    fontFamily: THEME.fonts.body,
    fontSize: 9, 
    color: THEME.text_dim, 
    marginTop: 1 
  },

  section: { marginBottom: 32 },
  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tag: { 
    backgroundColor: THEME.surface_container_lowest, 
    paddingHorizontal: 16, 
    paddingVertical: 10, 
    borderRadius: 12, 
    borderWidth: 1, 
    borderColor: THEME.surface_container 
  },
  tagText: { 
    fontFamily: THEME.fonts.title,
    fontSize: 10, 
    fontWeight: '800', 
    color: THEME.primary 
  },

  aboutSection: { marginBottom: 40 },
  description: { 
    fontFamily: THEME.fonts.body,
    fontSize: 15, 
    color: THEME.text_dim, 
    lineHeight: 24, 
    fontWeight: '500' 
  },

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
  actionButtonText: { 
    fontFamily: THEME.fonts.title,
    color: THEME.surface_container_lowest, 
    fontSize: 16, 
    fontWeight: "900" 
  }
});
