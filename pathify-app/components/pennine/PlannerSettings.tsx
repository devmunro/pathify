import {
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  Linking,
  Modal,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { IconButton } from "./IconButton";
import { styles } from "./uiStyles";
import type { Unit } from "./model";
const officialGuide =
  "https://www.gov.uk/government/publications/visit-a-national-trail-in-england/pennine-way-national-trail";
const officialData =
  "https://www.data.gov.uk/dataset/ac8c851c-99a0-4488-8973-6c8863529c45/national-trails";
type Props = {
  visible: boolean;
  unit: Unit;
  token: string;
  draftToken: string;
  notice: string;
  saving: boolean;
  storageError: boolean;
  onClose: () => void;
  onUnit: (unit: Unit) => void;
  onDraftToken: (value: string) => void;
  onApplyToken: (remove?: boolean) => Promise<void>;
  onRetry: () => void;
};
export function PlannerSettings({
  visible,
  unit,
  token,
  draftToken,
  notice,
  saving,
  storageError,
  onClose,
  onUnit,
  onDraftToken,
  onApplyToken,
  onRetry,
}: Props) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.modalBackdrop}
      >
        <View style={styles.modalCard}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ gap: 10, paddingBottom: 8 }}
          >
            <View style={styles.modalHeading}>
              <Text style={styles.sectionTitle}>Settings</Text>
              <IconButton
                icon="close-outline"
                label="Close settings"
                onPress={onClose}
              />
            </View>
            <Text style={styles.fieldLabel}>Distance units</Text>
            <View style={styles.filterRow}>
              {(["mi", "km"] as const).map((item) => (
                <Pressable
                  key={item}
                  accessibilityRole="button"
                  accessibilityState={{ selected: unit === item }}
                  onPress={() => onUnit(item)}
                  style={[
                    styles.filter,
                    unit === item && styles.filterSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.filterText,
                      unit === item && styles.filterTextSelected,
                    ]}
                  >
                    {item === "mi" ? "Miles" : "Kilometres"}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.fieldLabel}>Mapbox access</Text>
            <Text style={styles.note}>
              {token
                ? "A public token is configured. Enter a replacement only if needed."
                : "Enter your public Mapbox token to enable real outdoor and satellite maps."}{" "}
              Stored on this device only; Mapbox usage is charged to your
              account.
            </Text>
            <TextInput
              accessibilityLabel="Public Mapbox token"
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="pk.…"
              placeholderTextColor="#667B6F"
              value={draftToken}
              onChangeText={onDraftToken}
              style={styles.tokenInput}
            />
            {!!notice && (
              <Text accessibilityLiveRegion="polite" style={styles.errorText}>
                {notice}
              </Text>
            )}
            <Pressable
              accessibilityRole="button"
              disabled={saving || !draftToken.trim()}
              onPress={() => void onApplyToken()}
              style={[
                styles.primaryButton,
                (!draftToken.trim() || saving) && styles.disabled,
              ]}
            >
              <Text style={styles.primaryLabel}>
                {saving ? "Saving…" : "Save Mapbox token"}
              </Text>
            </Pressable>
            {!!token && (
              <View style={styles.actionRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={onRetry}
                  style={styles.textButton}
                >
                  <Text style={styles.textButtonLabel}>Retry live map</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={saving}
                  onPress={() => void onApplyToken(true)}
                  style={styles.textButton}
                >
                  <Text style={styles.textButtonLabel}>Forget saved token</Text>
                </Pressable>
              </View>
            )}
            <Pressable
              accessibilityRole="link"
              onPress={() =>
                void Linking.openURL(
                  "https://account.mapbox.com/access-tokens/",
                )
              }
            >
              <Text style={styles.link}>Manage Mapbox public tokens</Text>
            </Pressable>
            <Text style={styles.fieldLabel}>Route data and privacy</Text>
            <Text style={styles.note}>
              Planning only. Routes are packaged; current conditions, closures
              and signposts are not monitored. Progress stays on this device
              {storageError ? " (storage unavailable)" : ""}.
            </Text>
            <Pressable
              accessibilityRole="link"
              onPress={() => void Linking.openURL(officialGuide)}
            >
              <Text style={styles.link}>
                Official guide and safety information
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="link"
              onPress={() => void Linking.openURL(officialData)}
            >
              <Text style={styles.footerNote}>
                © Natural England · Ordnance Survey data © Crown copyright and
                database right 2026 · OGL v3.0. Stage anchors © OpenStreetMap
                contributors.
              </Text>
            </Pressable>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
