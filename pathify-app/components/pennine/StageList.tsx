import { useMemo, useState } from "react";
import {
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  Linking,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  bowes,
  distanceLabel,
  stages,
  type Selection,
  type SessionProgress,
} from "./model";
import { stageGuide } from "./stageGuide";
import { color, styles } from "./uiStyles";
const officialTrail =
  "https://www.nationaltrail.co.uk/en_GB/trails/pennine-way/";
export function StageList({
  selection,
  progress,
  choose,
}: {
  selection: Selection;
  progress: SessionProgress;
  choose: (value: Selection) => void;
}) {
  const unit = progress.unit;
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "remaining" | "complete">("all");
  const visibleStages = useMemo(() => {
    const search = query.trim().toLowerCase();
    return stages.filter((stage) => {
      const guide = stageGuide[stage.id - 1];
      const match =
        !search ||
        [stage.name, guide.region, guide.highlight, String(stage.id)].some(
          (value) => value.toLowerCase().includes(search),
        );
      return (
        match &&
        (filter === "all" ||
          (filter === "complete"
            ? progress.completed.includes(stage.id)
            : !progress.completed.includes(stage.id)))
      );
    });
  }, [query, filter, progress.completed]);
  const showBowes =
    (!query.trim() ||
      /bowes|tan hill|middleton|north pennines|9/i.test(query)) &&
    (filter === "all" ||
      (filter === "complete"
        ? progress.bowesComplete
        : !progress.bowesComplete));

  function bowesRow() {
    return (
      <Pressable
        key="bowes"
        accessibilityRole="button"
        accessibilityLabel="Bowes Loop"
        accessibilityState={{ selected: selection === "bowes" }}
        onPress={() => choose("bowes")}
        style={[
          styles.row,
          styles.bowesRow,
          selection === "bowes" && styles.selectedRow,
        ]}
      >
        <View style={[styles.stageIcon, { backgroundColor: "#F3E3D0" }]}>
          <Ionicons
            name={progress.bowesComplete ? "checkmark" : "git-branch-outline"}
            size={19}
            color={color.amber}
          />
        </View>
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle}>Bowes Loop</Text>
          <Text style={styles.rowMeta}>Alternative route</Text>
        </View>
        <Text style={styles.rowDistance}>
          {distanceLabel(bowes.mappedKm, unit, 1)}
        </Text>
      </Pressable>
    );
  }
  return (
    <>
      <View style={styles.listHeading}>
        <Text style={styles.sectionTitle}>Explore the trail</Text>
        <Text style={styles.caption}>
          {visibleStages.length}{" "}
          {visibleStages.length === 1 ? "stage" : "stages"}
        </Text>
      </View>
      <View style={styles.searchBox}>
        <Ionicons name="search-outline" size={20} color={color.muted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search places or stages"
          placeholderTextColor="#667B6F"
          accessibilityLabel="Search stages"
          style={styles.searchInput}
          autoCorrect={false}
          returnKeyType="search"
        />
        {query !== "" && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            onPress={() => setQuery("")}
            style={styles.clearButton}
          >
            <Ionicons name="close-circle" size={20} color={color.muted} />
          </Pressable>
        )}
      </View>
      <View style={styles.filterRow}>
        {(["all", "remaining", "complete"] as const).map((item) => (
          <Pressable
            key={item}
            accessibilityRole="button"
            accessibilityState={{ selected: filter === item }}
            onPress={() => setFilter(item)}
            style={[styles.filter, filter === item && styles.filterSelected]}
          >
            <Text
              style={[
                styles.filterText,
                filter === item && styles.filterTextSelected,
              ]}
            >
              {item === "all"
                ? "All stages"
                : item === "remaining"
                  ? "To do"
                  : "Completed"}
            </Text>
          </Pressable>
        ))}
      </View>
      <ScrollView
        style={styles.listScroll}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator
      >
        {filter === "all" && !query.trim() && (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: selection === "all" }}
            onPress={() => choose("all")}
            style={[styles.row, selection === "all" && styles.selectedRow]}
          >
            <View style={[styles.stageIcon, styles.fullIcon]}>
              <Ionicons name="map-outline" size={19} color={color.green} />
            </View>
            <View style={styles.rowBody}>
              <Text style={styles.rowTitle}>Entire Pennine Way</Text>
              <Text style={styles.rowMeta}>Edale · Kirk Yetholm</Text>
            </View>
            <Text style={styles.rowDistance}>{distanceLabel(431, unit)}</Text>
          </Pressable>
        )}
        {visibleStages.map((stage) => {
          const done = progress.completed.includes(stage.id);
          return (
            <View key={stage.id}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: selection === stage.id }}
                accessibilityLabel={
                  stage.name + ", " + distanceLabel(stage.guideKm, unit)
                }
                onPress={() => choose(stage.id)}
                style={[
                  styles.row,
                  selection === stage.id && styles.selectedRow,
                ]}
              >
                <View style={[styles.stageIcon, done && styles.completedIcon]}>
                  {done ? (
                    <Ionicons name="checkmark" size={20} color={color.green} />
                  ) : (
                    <Text style={styles.stageNumber}>
                      {String(stage.id).padStart(2, "0")}
                    </Text>
                  )}
                </View>
                <View style={styles.rowBody}>
                  <Text style={styles.rowTitle}>{stage.name}</Text>
                  <Text style={styles.rowMeta}>
                    {stageGuide[stage.id - 1].region}
                  </Text>
                </View>
                <Text style={styles.rowDistance}>
                  {distanceLabel(stage.guideKm, unit)}
                </Text>
              </Pressable>
              {stage.id === 9 && showBowes && bowesRow()}
            </View>
          );
        })}
        {showBowes && !visibleStages.some((s) => s.id === 9) && bowesRow()}
        {visibleStages.length === 0 && !showBowes && (
          <View style={styles.empty}>
            <Ionicons name="search-outline" size={25} color={color.muted} />
            <Text style={styles.caption}>
              No matching stages. Try another place or filter.
            </Text>
          </View>
        )}
        <Text style={styles.footerNote}>
          Distances follow the official guide. The mapped alignment may differ;
          follow current trail signs.
        </Text>
        <Pressable
          accessibilityRole="link"
          onPress={() => void Linking.openURL(officialTrail)}
        >
          <Text style={styles.link}>National Trail information</Text>
        </Pressable>
      </ScrollView>
    </>
  );
}
