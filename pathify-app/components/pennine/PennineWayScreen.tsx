import { useEffect, useState } from "react";
import {
  View,
  Text,
  Pressable,
  useWindowDimensions,
  Modal,
  ActivityIndicator,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import PennineMap from "./PennineMap";
import { type Selection, type MapStyle } from "./model";
import { stageGuide } from "./stageGuide";
import { usePlannerPreferences } from "./usePlannerPreferences";
import { exportRoute } from "./exportRoute";

import { color, styles } from "./uiStyles";
import { IconButton } from "./IconButton";
import { StageList } from "./StageList";
import { StageDetail } from "./StageDetail";
import { PlannerSettings } from "./PlannerSettings";
type MapStatus = "loading" | "ready" | "preview" | "error";

export default function PennineWayScreen() {
  const { width, height } = useWindowDimensions();
  // Expo static rendering cannot know the browser viewport. Match the initial
  // server/client tree, then apply the desktop layout after hydration.
  const [viewportReady, setViewportReady] = useState(Platform.OS !== "web");
  useEffect(() => {
    setViewportReady(true);
  }, []);
  const wide = viewportReady && width >= 880;
  const router = useRouter();
  const auth = useAuth();
  const { progress, updateProgress, token, saveToken, loaded, storageError } =
    usePlannerPreferences(auth.user?.id ?? null);
  const [selection, setSelection] = useState<Selection>("all");
  const [mapStyle, setMapStyle] = useState<MapStyle>("outdoors");
  const [terrain, setTerrain] = useState(false);
  const [showWaypoints, setShowWaypoints] = useState(true);
  const [focusVersion, setFocusVersion] = useState(0);
  const [mapReload, setMapReload] = useState(0);
  const [mapStatus, setMapStatus] = useState<MapStatus>("preview");
  const [expanded, setExpanded] = useState(wide);
  const [settings, setSettings] = useState(false);
  const [account, setAccount] = useState(false);
  const [draftToken, setDraftToken] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const selectedGuide =
    typeof selection === "number" ? stageGuide[selection - 1] : null;
  function choose(next: Selection) {
    setSelection(next);
    setFocusVersion((v) => v + 1);
    if (!wide) setExpanded(false);
  }
  function toggleComplete() {
    if (selection === "all" || !loaded) return;
    if (selection === "bowes") {
      updateProgress((p) => ({ ...p, bowesComplete: !p.bowesComplete }));
      return;
    }
    updateProgress((p) => ({
      ...p,
      completed: p.completed.includes(selection)
        ? p.completed.filter((id) => id !== selection)
        : [...p.completed, selection].sort((a, b) => a - b),
    }));
  }
  function openSettings() {
    setDraftToken("");
    setNotice("");
    setSettings(true);
  }
  async function applyToken(remove = false) {
    setNotice("");
    setSaving(true);
    try {
      await saveToken(remove ? "" : draftToken);
      setDraftToken("");
      setMapReload((v) => v + 1);
      setSettings(false);
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Settings could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  }
  async function download() {
    setExporting(true);
    setNotice("");
    try {
      await exportRoute(selection);
    } catch {
      setNotice("Could not export the route on this device.");
    } finally {
      setExporting(false);
    }
  }
  const mapReady = mapStatus === "ready";
  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <View style={styles.brand}>
          <View style={styles.brandMark}>
            <Ionicons name="trail-sign-outline" size={24} color={color.white} />
          </View>
          <View>
            <Text style={styles.brandText}>pathify</Text>
            <Text style={styles.brandSub}>PENNINE WAY</Text>
          </View>
        </View>
        {wide && (
          <View style={styles.progressHeader}>
            <Text style={styles.progressLabel}>
              {progress.completed.length} of 16 stages completed
            </Text>
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${(progress.completed.length / 16) * 100}%` },
                ]}
              />
            </View>
          </View>
        )}
        <View style={styles.headerActions}>
          <IconButton
            icon="map-outline"
            label="Show full Pennine Way"
            onPress={() => choose("all")}
          />
          <IconButton
            icon="settings-outline"
            label="Settings"
            onPress={openSettings}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={auth.isAuthenticated ? "Account" : "Sign in"}
            onPress={() =>
              auth.isAuthenticated
                ? setAccount(true)
                : router.push("/auth/signin")
            }
            style={styles.accountButton}
          >
            <Ionicons name="person-outline" size={20} color={color.white} />
            {wide && (
              <Text style={styles.primaryLabel}>
                {auth.isHydrating
                  ? "Account"
                  : auth.isAuthenticated
                    ? "Account"
                    : "Sign in"}
              </Text>
            )}
          </Pressable>
        </View>
      </View>
      <View style={[styles.workspace, wide && styles.desktop]}>
        {wide && (
          <View style={styles.sidebar}>
            <StageDetail
              selection={selection}
              progress={progress}
              wide={wide}
              expanded={expanded}
              loaded={loaded}
              exporting={exporting}
              choose={choose}
              toggleComplete={toggleComplete}
              onToggleList={() => setExpanded((v) => !v)}
              onDownload={() => void download()}
            />
            <StageList
              selection={selection}
              progress={progress}
              choose={choose}
            />
          </View>
        )}
        <View style={styles.map}>
          <PennineMap
            key={mapReload}
            selection={selection}
            mapStyle={mapStyle}
            terrain={terrain}
            focusVersion={focusVersion}
            token={token}
            showWaypoints={showWaypoints}
            onSelectStage={choose}
            onMapStatus={setMapStatus}
          />
          {wide && (
            <View style={styles.mapTitle}>
              <Text style={styles.mapEyebrow}>NATIONAL TRAIL</Text>
              <Text style={styles.mapTitleText}>
                {selection === "all"
                  ? "Pennine Way"
                  : selection === "bowes"
                    ? "Bowes Loop"
                    : selectedGuide?.region}
              </Text>
              {selection === "all" && (
                <Text style={styles.caption}>
                  Derbyshire to the Scottish Borders
                </Text>
              )}
            </View>
          )}
          <View style={styles.mapControls}>
            <IconButton
              icon="layers-outline"
              label={
                mapStyle === "satellite"
                  ? "Show outdoor map"
                  : "Show satellite map"
              }
              selected={mapStyle === "satellite"}
              disabled={!mapReady}
              onPress={() =>
                setMapStyle((s) =>
                  s === "outdoors" ? "satellite" : "outdoors",
                )
              }
            />
            <IconButton
              icon="cube-outline"
              label={terrain ? "Disable 3D terrain" : "Enable 3D terrain"}
              selected={terrain}
              disabled={!mapReady}
              onPress={() => setTerrain((v) => !v)}
            />
            <IconButton
              icon="pin-outline"
              label={
                showWaypoints ? "Hide stage markers" : "Show stage markers"
              }
              selected={showWaypoints}
              onPress={() => setShowWaypoints((v) => !v)}
            />
            <IconButton
              icon="locate-outline"
              label="Refocus selected route"
              onPress={() => setFocusVersion((v) => v + 1)}
            />
          </View>
          <View
            style={[styles.mapStatus, wide && { bottom: 56 }]}
            pointerEvents="box-none"
          >
            {mapStatus === "loading" ? (
              <View style={styles.statusCard}>
                <ActivityIndicator size="small" color={color.green} />
                <Text style={styles.statusText}>Loading Mapbox</Text>
              </View>
            ) : mapStatus !== "ready" ? (
              <Pressable
                accessibilityRole="button"
                onPress={openSettings}
                style={styles.statusCard}
              >
                <Ionicons name="map-outline" size={17} color={color.amber} />
                <Text style={styles.statusText}>
                  {mapStatus === "error"
                    ? "Map unavailable · Settings"
                    : "Set up live Mapbox"}
                </Text>
                <Ionicons
                  name="chevron-forward"
                  size={15}
                  color={color.muted}
                />
              </Pressable>
            ) : null}
            <View style={styles.legend}>
              <View style={styles.legendLine} />
              <Text style={styles.legendText}>Main trail</Text>
              <View
                style={[styles.legendLine, { backgroundColor: "#BF741F" }]}
              />
              <Text style={styles.legendText}>Bowes</Text>
            </View>
          </View>
        </View>
        {!wide && (
          <View
            style={[
              styles.mobilePanel,
              expanded && { height: Math.min(height * 0.55, 440) },
            ]}
          >
            <View style={styles.grabber} />
            <StageDetail
              selection={selection}
              progress={progress}
              wide={wide}
              expanded={expanded}
              loaded={loaded}
              exporting={exporting}
              choose={choose}
              toggleComplete={toggleComplete}
              onToggleList={() => setExpanded((v) => !v)}
              onDownload={() => void download()}
            />
            {selection === "all" && (
              <View style={styles.mobileProgress}>
                <Text style={styles.progressLabel}>
                  {progress.completed.length}/16 completed
                </Text>
                <View style={styles.progressTrack}>
                  <View
                    style={[
                      styles.progressFill,
                      { width: `${(progress.completed.length / 16) * 100}%` },
                    ]}
                  />
                </View>
              </View>
            )}
            {expanded && (
              <View style={styles.mobileList}>
                <StageList
                  selection={selection}
                  progress={progress}
                  choose={choose}
                />
              </View>
            )}
          </View>
        )}
      </View>
      {!!notice && !settings && (
        <Text accessibilityLiveRegion="polite" style={styles.errorBanner}>
          {notice}
        </Text>
      )}
      <PlannerSettings
        visible={settings}
        unit={progress.unit}
        token={token}
        draftToken={draftToken}
        notice={notice}
        saving={saving}
        storageError={storageError}
        onClose={() => setSettings(false)}
        onUnit={(unit) => updateProgress((p) => ({ ...p, unit }))}
        onDraftToken={setDraftToken}
        onApplyToken={applyToken}
        onRetry={() => {
          setMapReload((v) => v + 1);
          setSettings(false);
        }}
      />
      <Modal
        visible={account}
        transparent
        animationType="fade"
        onRequestClose={() => setAccount(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeading}>
              <Text style={styles.sectionTitle}>Your account</Text>
              <IconButton
                icon="close-outline"
                label="Close account"
                onPress={() => setAccount(false)}
              />
            </View>
            <Text style={styles.note}>
              Signed in. Trail progress is stored locally for your account on
              this device.
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setAccount(false);
                void auth
                  .logout()
                  .catch(() => setNotice("Could not sign out. Try again."));
              }}
              style={styles.primaryButton}
            >
              <Text style={styles.primaryLabel}>Sign out</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
