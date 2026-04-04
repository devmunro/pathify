import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { THEME } from "@/constants/Theme";
import { HikeListItem } from "./HikeListItem";
import type { HikeSummary, UserCoordinates } from "@/types/domain";

interface NearbyHikesListProps {
  nearbyHikes: HikeSummary[];
  userCoords?: UserCoordinates | null;
  locationPermitted: boolean;
  toggleFave: (id: string) => void;
  isFaved: (id: string) => boolean;
  isOffline?: boolean;
}

export const NearbyHikesList: React.FC<NearbyHikesListProps> = ({ 
  nearbyHikes, 
  userCoords, 
  locationPermitted, 
  toggleFave, 
  isFaved,
  isOffline
}) => {
  return (
    <>
      <View style={[styles.section, styles.nearbyHeader]}>
        <Text style={styles.sectionTitle}>Nearby Trails</Text>
        <TouchableOpacity>
          <Text style={styles.viewAll}>View All</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.nearbyList}>
        {nearbyHikes.map((trail, index) => (
          <HikeListItem 
            key={trail.id || index}
            trail={trail}
            index={index}
            userCoords={userCoords}
            toggleFave={toggleFave}
            isFaved={isFaved}
            isOffline={isOffline}
          />
        ))}
        {nearbyHikes.length === 0 && (
           <Text style={styles.noNearby}>
             {locationPermitted 
               ? "No nearby trails found in this region." 
               : "Enable location to see trails near you."}
           </Text>
        )}
      </View>
    </>
  );
};

const styles = StyleSheet.create({
  section: {
    paddingHorizontal: 24,
    marginBottom: 24,
  },
  nearbyHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    marginTop: 16,
    marginBottom: 12,
  },
  sectionTitle: {
    fontFamily: THEME.fonts.display,
    fontSize: 24,
    color: THEME.on_surface,
  },
  viewAll: {
    fontFamily: THEME.fonts.body,
    fontSize: 12,
    color: THEME.text_dim,
  },
  nearbyList: {
    paddingHorizontal: 24,
  },
  noNearby: {
    fontFamily: THEME.fonts.body,
    textAlign: "center",
    marginTop: 20,
    color: THEME.text_dim,
    fontStyle: "italic",
  },
});
