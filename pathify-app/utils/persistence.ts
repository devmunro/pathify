import AsyncStorage from "@react-native-async-storage/async-storage";
import { logger } from "./logger";

const DRAFT_HIKE_KEY = "pathify_draft_hike";

export interface HikeDraft {
  isRecording: boolean;
  isPaused: boolean;
  recordedRoute: number[][]; // [lng, lat, alt, timestamp]
  currentDistance: number;
  startTime: number | null;
  elapsedTime: number;
  totalElevationGain: number;
}

/**
 * Saves the current hike state to AsyncStorage.
 */
export const saveHikeDraft = async (draft: HikeDraft) => {
  try {
    const jsonValue = JSON.stringify({
        ...draft,
        lastUpdated: new Date().toISOString()
    });
    await AsyncStorage.setItem(DRAFT_HIKE_KEY, jsonValue);
  } catch (e) {
    logger.error("Failed to save hike draft", e);
  }
};

/**
 * Loads the saved hike state from AsyncStorage.
 */
export const loadHikeDraft = async (): Promise<HikeDraft | null> => {
  try {
    const jsonValue = await AsyncStorage.getItem(DRAFT_HIKE_KEY);
    return jsonValue != null ? JSON.parse(jsonValue) : null;
  } catch (e) {
    logger.error("Failed to load hike draft", e);
    return null;
  }
};

/**
 * Clears the saved hike state from AsyncStorage.
 */
export const clearHikeDraft = async () => {
  try {
    await AsyncStorage.removeItem(DRAFT_HIKE_KEY);
  } catch (e) {
    logger.error("Failed to clear hike draft", e);
  }
};
