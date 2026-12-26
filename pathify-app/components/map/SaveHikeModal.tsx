import * as Crypto from "expo-crypto";
import { persistPlan } from "@/utils/localPlannedRoutes";
import { buildPlannedRouteCreateBody } from "@/utils/plannedRouteProtocol";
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
import { useAuth } from "@/context/AuthContext";
import { buildPlannedRoutePayload } from "@/utils/plannedRoutePayload";
import type { RouteGeometryMode, RouteGeometrySource } from "@/utils/routeGeometry";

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
  /** Total elevation gain in meters */
  totalElevationGain: number;
  /** Coordinates of the planned route */
  plannedRoute: number[][];
  /** User-selected anchors used to reject provider endpoint drift. */
  planningWaypoints: number[][];
  routeGeometryMode: RouteGeometryMode;
  routeGeometrySource: RouteGeometrySource;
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
  totalElevationGain,
  plannedRoute,
  planningWaypoints,
  routeGeometryMode,
  routeGeometrySource,
  elevationData,
}) => {

  const { showToast } = useToast();
  const { user } = useAuth();

  /**
  * Saves the planned hike to the backend.
  */
  const handleSave = async () => {
    const plannedPayload = buildPlannedRoutePayload({
      title: hikeTitle,
      description: hikeDescription,
      difficulty: hikeDifficulty,
      totalElevationGain,
      elevationData,
      geometry: plannedRoute,
      expectedStart: planningWaypoints[0],
      expectedEnd: planningWaypoints[planningWaypoints.length - 1],
      mode: routeGeometryMode,
      source: routeGeometrySource,
    });
    if (!plannedPayload.valid) {
      showToast(plannedPayload.message, "error");
      return;
    }

    setIsSaving(true);
    try {
      if (!user?.id) throw new Error("Sign in before saving a planned route.");
      const owner = user.id;
      const plan = buildPlannedRouteCreateBody(Crypto.randomUUID(), plannedPayload.payload);
      const cached = await api.cache.get<HikeSummary[]>("/hike/user-planned");
      if (await persistPlan(owner, plan, cached ?? [])) {
        void syncManager.processQueue(owner).catch(() => {
          showToast("Saved on this device. Sync will retry later.", "info");
        });
      } else {
        if ((await api.hikes.getUserPlanned()).length >= APP_LIMITS.maxSavedRoutes) {
          throw new Error("Remove a saved route before adding another.");
        }
        await api.post("/hike/user-planned", JSON.parse(JSON.stringify(plan)), true, owner);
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
            placeholder="Description (required)"
            value={hikeDescription} 
            onChangeText={setHikeDescription} 
            multiline 
            accessibilityLabel="Route description, required"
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
