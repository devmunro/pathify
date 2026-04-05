import React from "react";
import { 
  View, 
  Text, 
  Modal, 
  TextInput, 
  TouchableOpacity, 
  ActivityIndicator, 
  StyleSheet 
} from "react-native";
import { api } from "../../utils/api";
import { useToast } from "../ToastProvider";
import { THEME } from "../../constants/Theme";
import { APP_LIMITS } from "@/constants/appLimits";
import { syncManager } from "@/utils/syncManager";
import type { HikeSummary } from "@/types/domain";

interface SaveHikeModalProps {
  /** Whether the modal is visible */
  visible: boolean;
  /** Callback to close the modal */
  onClose: () => void;
  /** Callback to execute after a successful save */
  onSuccess: () => void;
  /** Current hike title state */
  hikeTitle: string;
  setHikeTitle: (val: string) => void;
  /** Current hike description state */
  hikeDescription: string;
  setHikeDescription: (val: string) => void;
  /** Difficulty rating (1-5) */
  hikeDifficulty: number;
  setHikeDifficulty: (val: number) => void;
  /** Whether a save operation is in progress */
  isSaving: boolean;
  setIsSaving: (val: boolean) => void;
  /** Statistics for the planned route */
  planningStats: { dist: number; time: string };
  /** Total elevation gain in meters */
  totalElevationGain: number;
  /** Coordinates of the planned route */
  plannedRoute: number[][];
  /** Array of elevation samples */
  elevationData: number[];
}

/**
 * Modal component for saving a planned hike to the database.
 */
export const SaveHikeModal: React.FC<SaveHikeModalProps> = ({
  visible,
  onClose,
  onSuccess,
  hikeTitle,
  setHikeTitle,
  hikeDescription,
  setHikeDescription,
  hikeDifficulty,
  setHikeDifficulty,
  isSaving,
  setIsSaving,
  planningStats,
  totalElevationGain,
  plannedRoute,
  elevationData
}) => {

  const { showToast } = useToast();

  /**
   * Saves the planned hike to the backend.
   */
  const handleSave = async () => {
    if (!hikeTitle) {
      showToast("Please enter a title.", "error");
      return;
    }

    setIsSaving(true);
    try {
      let existingPlannedCount: number | null = null;
      try {
        existingPlannedCount = (await api.hikes.getUserPlanned()).length;
      } catch {
        const cachedPlanned = await api.cache.get<HikeSummary[]>("/hike/user-planned");
        if (cachedPlanned) {
          existingPlannedCount = cachedPlanned.length;
        }
      }

      const queuedPlannedCount = (await syncManager.getQueue()).filter(
        (request) => request.endpoint === "/hike/user-planned" && request.method === "POST"
      ).length;

      if (
        existingPlannedCount !== null &&
        existingPlannedCount + queuedPlannedCount >= APP_LIMITS.maxSavedRoutes
      ) {
        showToast(`You can only save ${APP_LIMITS.maxSavedRoutes} planned routes at a time. Delete one to add another.`, "info");
        return;
      }

      const payload = {
        title: hikeTitle,
        description: hikeDescription,
        difficulty: hikeDifficulty,
        distance_km: planningStats.dist,
        elevation_gain_m: totalElevationGain,
        estimated_duration_minutes: Math.round(planningStats.dist * 13.3), // Roughly 4.5km/h
        start_location: { type: "Point", coordinates: plannedRoute[0] },
        path: plannedRoute.map((p, i) => ({ 
          lat: p[1], 
          lng: p[0], 
          altitude: elevationData[Math.floor(i / (plannedRoute.length / elevationData.length))] || 0, 
          timestamp: new Date().toISOString() 
        })),
      };

      const res = await api.hikes.savePlannedRoute(payload);
      if ("queued" in res && res.queued) {
        showToast("Hike saved locally and will sync when online!", "success");
      } else {
        showToast("Hike saved to your collection!", "success");
      }
      onSuccess();
    } catch (e: any) {
      showToast(e.message || "Could not save hike.", "error");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={styles.modalBg}>
        <View style={styles.modalContent}>
          <Text style={styles.modalTitle}>Save Your Hike</Text>
          
          <TextInput 
            style={styles.input} 
            placeholder="Hike Title" 
            value={hikeTitle} 
            onChangeText={setHikeTitle} 
            placeholderTextColor={THEME.text_dim} 
          />
          <TextInput 
            style={[styles.input, { height: 80 }]} 
            placeholder="Description" 
            value={hikeDescription} 
            onChangeText={setHikeDescription} 
            multiline 
            placeholderTextColor={THEME.text_dim} 
          />
          
          <Text style={styles.label}>DIFFICULTY (1-5)</Text>
          <View style={styles.diffRow}>
            {[1, 2, 3, 4, 5].map(d => (
              <TouchableOpacity 
                key={d} 
                onPress={() => setHikeDifficulty(d)} 
                style={[
                  styles.diffBtn, 
                  hikeDifficulty === d && { backgroundColor: THEME.primary }
                ]}
              >
                <Text style={[
                  styles.diffText, 
                  hikeDifficulty === d && { color: THEME.on_primary }
                ]}>
                  {d}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={styles.modalActions}>
            <TouchableOpacity 
              style={styles.cancelBtn} 
              onPress={onClose}
            >
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>
            
            <TouchableOpacity 
              style={[styles.saveBtn, { backgroundColor: THEME.primary }]} 
              disabled={isSaving} 
              onPress={handleSave}
            >
              {isSaving ? (
                <ActivityIndicator color={THEME.on_primary} />
              ) : (
                <Text style={styles.saveBtnText}>Confirm Save</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalBg: { 
    flex: 1, 
    backgroundColor: "rgba(0,0,0,0.4)", 
    justifyContent: "center", 
    padding: 24 
  },
  modalContent: { 
    borderRadius: THEME.radius.lg * 2, 
    padding: 24, 
    backgroundColor: THEME.surface_container_lowest 
  },
  modalTitle: { 
    fontFamily: THEME.fonts.display,
    fontSize: 24, 
    color: THEME.primary,
    marginBottom: 20 
  },
  input: { 
    backgroundColor: THEME.surface_container, 
    borderRadius: THEME.radius.md, 
    padding: 16, 
    marginBottom: 16, 
    fontSize: 16,
    fontFamily: THEME.fonts.body,
    color: THEME.on_surface,
  },
  label: { 
    fontSize: 12, 
    fontFamily: THEME.fonts.title,
    color: THEME.text_dim,
    fontWeight: "bold", 
    marginTop: 8,
    textTransform: "uppercase"
  },
  diffRow: { 
    flexDirection: "row", 
    gap: 12, 
    marginVertical: 12 
  },
  diffBtn: { 
    width: 48, 
    height: 48, 
    borderRadius: 24, 
    backgroundColor: THEME.surface_container_high, 
    justifyContent: "center", 
    alignItems: "center" 
  },
  diffText: { 
    fontFamily: THEME.fonts.title,
    fontWeight: "bold",
    color: THEME.on_surface,
  },
  modalActions: { 
    flexDirection: "row", 
    gap: 16, 
    marginTop: 24 
  },
  cancelBtn: { 
    flex: 1, 
    height: 52, 
    borderRadius: THEME.radius.md, 
    justifyContent: "center", 
    alignItems: "center", 
    backgroundColor: THEME.surface_container_high 
  },
  cancelBtnText: { 
    color: THEME.text_dim, 
    fontFamily: THEME.fonts.title,
    fontWeight: "700", 
    fontSize: 14 
  },
  saveBtn: { 
    flex: 1, 
    height: 52, 
    borderRadius: THEME.radius.md, 
    justifyContent: "center", 
    alignItems: "center" 
  },
  saveBtnText: { 
    color: THEME.on_primary, 
    fontFamily: THEME.fonts.title,
    fontWeight: "700", 
    fontSize: 14 
  },
});
