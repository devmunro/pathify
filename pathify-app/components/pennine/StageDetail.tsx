import { View, Text, Pressable } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  bowes,
  distanceLabel,
  getSelection,
  type Selection,
  type SessionProgress,
} from "./model";
import { stageGuide } from "./stageGuide";
import { IconButton } from "./IconButton";
import { color, styles } from "./uiStyles";
type Props = {
  selection: Selection;
  progress: SessionProgress;
  wide: boolean;
  expanded: boolean;
  loaded: boolean;
  exporting: boolean;
  choose: (s: Selection) => void;
  toggleComplete: () => void;
  onToggleList: () => void;
  onDownload: () => void;
};
export function StageDetail({
  selection,
  progress,
  wide,
  expanded,
  loaded,
  exporting,
  choose,
  toggleComplete,
  onToggleList,
  onDownload,
}: Props) {
  const unit = progress.unit;
  const current = getSelection(selection);
  const selectedGuide =
    typeof selection === "number" ? stageGuide[selection - 1] : null;
  const completed =
    typeof selection === "number" && progress.completed.includes(selection);
  return (
    <View style={styles.detail}>
      <View style={styles.detailTop}>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>
            {selection === "all"
              ? "The whole trail"
              : selection === "bowes"
                ? "Alternative route"
                : "Stage " + String(selection).padStart(2, "0")}
          </Text>
          <Text style={styles.detailTitle}>{current.name}</Text>
          <Text style={styles.detailSubtitle}>
            {selection === "all"
              ? distanceLabel(431, unit) + " · 16 stages · 16–19 days"
              : selection === "bowes"
                ? distanceLabel(bowes.mappedKm, unit, 1) + " · mapped branch"
                : distanceLabel(current.guideKm ?? 0, unit) +
                  " · guide distance"}
          </Text>
        </View>
        {selection === "all" && (
          <IconButton
            icon="download-outline"
            label="Export full trail planning GPX"
            onPress={onDownload}
            disabled={exporting}
          />
        )}
        {!wide && (
          <IconButton
            icon={expanded ? "chevron-down" : "chevron-up"}
            label="Show or hide trail stages"
            onPress={onToggleList}
          />
        )}
      </View>
      {selectedGuide && (
        <View style={styles.selectedGuide}>
          <Text style={styles.highlight}>{selectedGuide.highlight}</Text>
          <Text style={styles.note}>{selectedGuide.note}</Text>
        </View>
      )}
      {selection === "bowes" && (
        <Text style={styles.note}>
          Alternative through Bowes with two-day planning option. This distance
          is the branch, not the entire Tan Hill–Middleton stage.
        </Text>
      )}
      {selection !== "all" && (
        <View style={styles.actionRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              (selection === "bowes" ? progress.bowesComplete : completed)
                ? "Undo completion"
                : "Mark stage complete"
            }
            accessibilityState={{
              disabled: !loaded,
              selected:
                selection === "bowes" ? progress.bowesComplete : completed,
            }}
            disabled={!loaded}
            onPress={toggleComplete}
            style={[
              styles.primaryButton,
              (selection === "bowes" ? progress.bowesComplete : completed) &&
                styles.doneButton,
            ]}
          >
            <Ionicons
              name={
                selection === "bowes"
                  ? progress.bowesComplete
                    ? "checkmark-circle"
                    : "checkmark-circle-outline"
                  : completed
                    ? "checkmark-circle"
                    : "checkmark-circle-outline"
              }
              size={19}
              color={
                (selection === "bowes" ? progress.bowesComplete : completed)
                  ? color.green
                  : color.white
              }
            />
            <Text
              style={[
                (selection === "bowes" ? progress.bowesComplete : completed)
                  ? styles.doneLabel
                  : styles.primaryLabel,
              ]}
            >
              {(selection === "bowes" ? progress.bowesComplete : completed)
                ? "Completed"
                : "Mark complete"}
            </Text>
          </Pressable>
          <IconButton
            icon="download-outline"
            label="Export selected planning GPX"
            onPress={onDownload}
            disabled={exporting}
          />
        </View>
      )}
      {typeof selection === "number" && wide && (
        <View style={styles.stageNav}>
          <Pressable
            accessibilityRole="button"
            disabled={selection <= 1}
            onPress={() => choose(selection - 1)}
            style={[styles.textButton, selection <= 1 && styles.disabled]}
          >
            <Ionicons name="chevron-back" size={17} color={color.green} />
            <Text style={styles.textButtonLabel}>Previous</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={selection >= 16}
            onPress={() => choose(selection + 1)}
            style={[styles.textButton, selection >= 16 && styles.disabled]}
          >
            <Text style={styles.textButtonLabel}>Next stage</Text>
            <Ionicons name="chevron-forward" size={17} color={color.green} />
          </Pressable>
        </View>
      )}
    </View>
  );
}
