import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, Dimensions, KeyboardAvoidingView, Platform } from 'react-native';
import { useLocalSearchParams, useRouter, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../../utils/api';
import * as Haptics from 'expo-haptics';
import { useToast } from '../../components/ToastProvider';
import { 
  metersToFeet, 
  formatDuration 
} from '../../utils/geo';
import { THEME } from '@/constants/Theme';
import { logger } from '@/utils/logger';
import { toApiRoutePoint, type RecordedRouteTuple } from '@/utils/routePoints';
import { useHike } from '@/context/HikeContext';

const { width, height } = Dimensions.get("window");

/**
 * Post-hike summary and save screen.
 * Allows users to title their journey and review final stats before saving to collection.
 */
export default function FinishHike() {
  const params = useLocalSearchParams();
  const router = useRouter();
  const { showToast } = useToast();
  const { recordingHike, recordingPoints } = useHike();
  
  const [title, setTitle] = useState("Afternoon Adventure");
  const [description, setDescription] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const canonicalHike = recordingHike && (!params.hikeId || params.hikeId === recordingHike.client_hike_id)
    ? recordingHike
    : null;
  const distanceKm = canonicalHike ? canonicalHike.metrics.distance_m / 1000 : (Number(params.distance) || 0) / 1000;
  const durationSec = canonicalHike ? canonicalHike.metrics.elapsed_time_s : Number(params.duration) || 0;
  const elevationGain = canonicalHike ? canonicalHike.metrics.elevation_gain_m : Number(params.elevation) || 0;
  const parsePath = () => {
    try {
      return JSON.parse((params.path as string) || "[]");
    } catch (error) {
      logger.error("Failed to parse recorded hike path", error);
      return [];
    }
  };
  const path = canonicalHike
    ? recordingPoints
      .filter((point) => point.accepted === true)
      .map((point) => [point.lng, point.lat, point.altitude, point.observed_at])
    : parsePath();
  const parseStartTime = () => {
    const raw = params.startTime;
    if (!raw) {
      return new Date();
    }

    const asNumber = Number(raw);
    if (!Number.isNaN(asNumber) && asNumber > 0) {
      return new Date(asNumber);
    }

    const parsed = new Date(String(raw));
    return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  };
  const hikeStartDate = canonicalHike ? new Date(canonicalHike.start_time) : parseStartTime();

  const feet = metersToFeet(elevationGain);
  
  const averagePace = distanceKm > 0 ? (durationSec / 60) / distanceKm : 0;
  const isPathValid = path && path.length >= 2 && distanceKm > 0.01;

  const handleSave = async () => {
    if (isSaving) return;
    setIsSaving(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    
    // Transform path to object format expected by backend
    const formattedPath = path.map((point: RecordedRouteTuple, index: number) =>
      toApiRoutePoint(
        point,
        // Compatibility for recordings created before timestamps were added.
        new Date(hikeStartDate.getTime() + (index * 1000)).toISOString(),
      ),
    );

    try {
      const response = await api.hikes.create({
        title,
        description,
        distance_km: distanceKm,
        duration_minutes: durationSec / 60,
        elevation_gain_m: elevationGain,
        path: formattedPath,
        is_completed: true,
        start_time: hikeStartDate.toISOString()
      });
      
      if ("queued" in response && response.queued) {
        showToast("Hike saved locally and will sync when online!", "success");
      } else {
        showToast("Hike saved successfully!", "success");
      }
      // Go to the activity tab
      router.replace("/(tabs)/activity");
    } catch (error) {
      logger.error("Failed to save hike", error);
      showToast("Could not save hike. Try again?", "error");
    } finally {
      setIsSaving(false);
    }
  };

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
    <KeyboardAvoidingView 
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={styles.container}
    >
      <Stack.Screen options={{ 
        title: "Finish Journey",
        headerTransparent: true,
        headerLeft: () => (
          <TouchableOpacity 
            onPress={() => router.back()}
            style={styles.backButton}
          >
            <Ionicons name="arrow-back" size={24} color={THEME.surface_container_lowest} />
          </TouchableOpacity>
        ),
        headerTitleStyle: { color: THEME.surface_container_lowest, fontFamily: THEME.fonts.title }
      }} />

      <ScrollView showsVerticalScrollIndicator={false}>
        <View style={styles.cover} />
        
        <View style={styles.content}>
          <View style={styles.header}>
            <Text style={styles.subtitle}>GREAT WORK!</Text>
            <Text style={styles.title}>Hike Complete</Text>
          </View>

          <View style={styles.inputSection}>
            <Text style={styles.label}>HIKE TITLE</Text>
            <TextInput 
              style={styles.input}
              value={title}
              onChangeText={setTitle}
              placeholder="Give your journey a name..."
              placeholderTextColor={THEME.text_dim}
            />
            
            <Text style={styles.label}>NOTES (OPTIONAL)</Text>
            <TextInput 
              style={[styles.input, styles.textArea]}
              value={description}
              onChangeText={setDescription}
              placeholder="How was the trail? Any sights worth noting?"
              placeholderTextColor={THEME.text_dim}
              multiline
              numberOfLines={3}
            />
          </View>
          
          {!isPathValid && (
            <View style={styles.warningCard}>
              <View style={styles.warningHeader}>
                <Ionicons name="warning-outline" size={24} color={THEME.error} />
                <Text style={styles.warningTitle}>Insufficient Data</Text>
              </View>
              <Text style={styles.warningText}>
                We didn&apos;t detect enough movement (at least 10m) to save a valid journey.
                This can happen if:
                {"\n"}• You haven&apos;t walked far enough.
                {"\n"}• Your GPS signal was weak.
              </Text>
            </View>
          )}

          <View style={styles.mainStats}>
              <View style={styles.mainStat}>
                 <Text style={styles.mainStatVal}>{distanceKm.toFixed(2)}</Text>
                 <Text style={styles.mainStatLab}>KILOMETERS</Text>
              </View>
              <View style={styles.divider} />
              <View style={styles.mainStat}>
                 <Text style={styles.mainStatVal}>{formatDuration(durationSec / 60)}</Text>
                 <Text style={styles.mainStatLab}>DURATION</Text>
              </View>
             <View style={styles.divider} />
             <View style={styles.mainStat}>
                <Text style={styles.mainStatVal}>{Math.round(feet).toLocaleString()}</Text>
                <Text style={styles.mainStatLab}>FEET UP</Text>
             </View>
          </View>

          <View style={styles.statsGrid}>
             <StatCard 
               icon="speedometer-outline" 
               label="AVERAGE PACE" 
               value={averagePace > 0 && isFinite(averagePace) ? `${Math.floor(averagePace)}'${Math.round((averagePace % 1) * 60).toString().padStart(2, '0')}"` : "N/A"}
               subValue="min / km"
             />
          </View>

          <TouchableOpacity 
            style={[
              styles.saveButton, 
              (isSaving || !isPathValid) && { opacity: 0.5, backgroundColor: isPathValid ? THEME.primary : THEME.text_dim }
            ]}
            onPress={handleSave}
            disabled={isSaving || !isPathValid}
          >
            <Text style={styles.saveButtonText}>
              {!isPathValid ? "No Route Recorded" : isSaving ? "Saving Journey..." : "Save to My Collection"}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity 
            style={styles.discardButton}
            onPress={() => router.replace("/(tabs)/map")}
          >
            <Text style={styles.discardButtonText}>Discard Hike</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.surface },
  backButton: { 
    marginLeft: 16, 
    backgroundColor: THEME.scrim, 
    padding: 8, 
    borderRadius: 24,
    marginTop: 40
  },
  cover: { width: '100%', height: 220, backgroundColor: THEME.primary },
  content: { 
    padding: 24, 
    backgroundColor: THEME.surface, 
    marginTop: -40, 
    borderTopLeftRadius: 40, 
    borderTopRightRadius: 40,
    minHeight: height - 200
  },
  header: { marginBottom: 24 },
  subtitle: { 
    fontFamily: THEME.fonts.title,
    fontSize: 10, 
    fontWeight: "900", 
    color: THEME.secondary, 
    letterSpacing: 2 
  },
  title: { 
    fontFamily: THEME.fonts.display,
    fontSize: 32, 
    color: THEME.primary, 
    letterSpacing: -1 
  },

  inputSection: { marginBottom: 32 },
  label: { 
    fontFamily: THEME.fonts.title,
    fontSize: 10, 
    fontWeight: "800", 
    color: THEME.text_dim, 
    letterSpacing: 1, 
    marginBottom: 8 
  },
  input: { 
    fontFamily: THEME.fonts.body,
    backgroundColor: THEME.surface_container_lowest, 
    borderRadius: THEME.radius.md, 
    padding: 16, 
    fontSize: 16, 
    fontWeight: '600', 
    color: THEME.on_surface,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: THEME.surface_container
  },
  textArea: { height: 100, textAlignVertical: 'top' },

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

  saveButton: { 
    backgroundColor: THEME.primary, 
    paddingVertical: 20, 
    borderRadius: 20, 
    alignItems: "center",
    marginBottom: 16,
    shadowColor: THEME.primary,
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 5
  },
  saveButtonText: { 
    fontFamily: THEME.fonts.title,
    color: THEME.surface_container_lowest, 
    fontSize: 16, 
    fontWeight: "900" 
  },
  discardButton: { 
    paddingVertical: 16, 
    borderRadius: 20, 
    alignItems: "center",
    marginBottom: 40
  },
  discardButtonText: { 
    fontFamily: THEME.fonts.title,
    color: THEME.error, 
    fontSize: 14, 
    fontWeight: "700" 
  },
  warningCard: {
    backgroundColor: "#fff0f0",
    padding: 20,
    borderRadius: 24,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: THEME.error,
  },
  warningHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 8,
  },
  warningTitle: {
    fontFamily: THEME.fonts.title,
    fontSize: 16,
    fontWeight: "900",
    color: THEME.error,
  },
  warningText: {
    fontFamily: THEME.fonts.body,
    fontSize: 13,
    color: THEME.error,
    lineHeight: 20,
    opacity: 0.8,
  }
});

