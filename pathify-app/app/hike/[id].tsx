import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Image, TouchableOpacity, ActivityIndicator, Dimensions } from 'react-native';
import { useLocalSearchParams, useRouter, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../../utils/api';
import * as Haptics from 'expo-haptics';
import { 
  kmToMiles, 
  metersToFeet, 
  formatDuration, 
  formatDate,
  getDifficultyInfo 
} from '../../utils/geo';
import { THEME } from '@/constants/Theme';
import { offlineManager, getBoundsFromPath } from '../../utils/offlineMaps';
import { useToast } from '../../components/ToastProvider';

const { width, height } = Dimensions.get("window");

export default function HikeDetails() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const [hike, setHike] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const { showToast } = useToast();
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    const fetchHike = async () => {
      if (!id) return;
      try {
        const found = await api.hikes.get(id as string);
        setHike(found);
      } catch (e) {
        console.error("Failed to fetch hike details:", e);
        showToast("Could not load hike details", "error");
      } finally {
        setLoading(false);
      }
    };
    fetchHike();
  }, [id]);

  const handleDownload = async () => {
    if (!hike || !hike.path) {
      showToast("Download failed: No path data", "error");
      return;
    }
    
    setDownloading(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    
    try {
      const bounds = getBoundsFromPath(hike.path);
      if (!bounds) throw new Error("Could not determine bounds");
      
      await offlineManager.downloadRegion(
        `hike_${hike.id}`,
        bounds.sw,
        bounds.ne
      );
      
      showToast("Hike downloaded for offline use!", "success");
    } catch (e) {
      console.error(e);
      showToast("Download failed", "error");
    } finally {
      setDownloading(false);
    }
  };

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

  const miles = kmToMiles(hike.distance_km);
  const feet = metersToFeet(hike.elevation_gain_m);
  const pace = hike.duration_minutes / (miles || 1);
  const diff = getDifficultyInfo(hike.difficulty);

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
        <Image 
          source={{ uri: hike.image_url || "https://images.unsplash.com/photo-1441974231531-c6227db76b6e?q=80&w=1471&auto=format&fit=crop" }} 
          style={styles.cover} 
        />
        
        <View style={styles.content}>
          <View style={styles.titleRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{hike.title}</Text>
              <Text style={styles.date}>{formatDate(hike.start_time, false)}</Text>
            </View>
            <View style={[styles.diffBadge, { backgroundColor: diff.color }]}>
               <Text style={[styles.diffText, { color: diff.text }]}>{diff.label}</Text>
            </View>
          </View>

          <View style={styles.actionRow}>
            <TouchableOpacity 
              style={[styles.miniAction, { backgroundColor: THEME.surface_container_lowest }]}
              onPress={handleDownload}
              disabled={downloading}
            >
              {downloading ? (
                <ActivityIndicator size="small" color={THEME.primary} />
              ) : (
                <>
                  <Ionicons name="cloud-download-outline" size={18} color={THEME.primary} />
                  <Text style={styles.miniActionText}>Offline</Text>
                </>
              )}
            </TouchableOpacity>
            
            <TouchableOpacity style={[styles.miniAction, { backgroundColor: THEME.surface_container_lowest }]}>
              <Ionicons name="share-outline" size={18} color={THEME.primary} />
              <Text style={styles.miniActionText}>Share</Text>
            </TouchableOpacity>

            <TouchableOpacity style={[styles.miniAction, { backgroundColor: THEME.surface_container_lowest }]}>
               <Ionicons name="heart-outline" size={18} color={THEME.primary} />
               <Text style={styles.miniActionText}>Fav</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.mainStats}>
              <View style={styles.mainStat}>
                <Text style={styles.mainStatVal}>{miles.toFixed(2)}</Text>
                <Text style={styles.mainStatLab}>MILES</Text>
              </View>
              <View style={styles.divider} />
              <View style={styles.mainStat}>
                <Text style={styles.mainStatVal}>{formatDuration(hike.duration_minutes)}</Text>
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
  errorText: { fontFamily: THEME.fonts.body, fontSize: 16, color: THEME.text_dim },
  backButton: { 
    marginLeft: 16, 
    backgroundColor: THEME.scrim, 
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
