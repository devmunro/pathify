import { useState } from "react";
import { useHike } from "../context/HikeContext";
import { useRouter } from "expo-router";
import * as Location from "expo-location";
import * as Haptics from "expo-haptics";
import { Share as RNShare, Alert } from "react-native";
import { logger } from "@/utils/logger";

/**
 * Hook for managing the hike recording process.
 * Provides functions for starting, pausing, and finishing recordings, as well as SOS functionality.
 */
export function useHikeRecording() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const {
    isRecording,
    isPaused,
    isLocked,
    setIsLocked,
    recordedRoute,
    currentDistance,
    elapsedTime,
    totalElevationGain,
    startTime,
    startRecording: contextStart,
    pauseRecording,
    resumeRecording,
    finishRecording: contextFinish,
    lastUpdateTime
  } = useHike();

  /**
   * Starts a new hike recording after verifying location permissions.
   */
  const startRecording = async (initialPoint?: number[] | null) => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        setError("Location permission denied");
        Alert.alert("Permission Required", "Pathify needs location access to record your journey.");
        return;
      }
      
      const enabled = await Location.hasServicesEnabledAsync();
      if (!enabled) {
        setError("GPS disabled");
        Alert.alert("GPS Required", "Please enable GPS/Location services to start recording.");
        return;
      }

      setError(null);
      contextStart(initialPoint);
    } catch (err) {
      logger.error("Failed to start recording", err);
      setError("Failed to initialize GPS");
    }
  };

  /**
   * Finalizes the hike and navigates to the summary screen.
   * @param totalElevationGain The calculated total elevation gain for the journey.
   */
  const handleFinish = (totalElevationGain: number) => {
    // Context handles stopping location updates
    contextFinish();
    
    // Navigate to finish screen with data
    router.push({
      pathname: "/hike/finish",
      params: {
        path: JSON.stringify(recordedRoute),
        distance: currentDistance.toString(),
        duration: elapsedTime.toString(),
        elevation: totalElevationGain.toString(),
        startTime: startTime?.toString() || new Date().toISOString()
      }
    });
  };

  /**
   * Sends an SOS message with the user's current location.
   */
  const sendSOS = async () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
      const loc = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High
      });
      const url = `https://www.google.com/maps/search/?api=1&query=${loc.coords.latitude},${loc.coords.longitude}`;
      await RNShare.share({ message: `SOS! My location is ${url}` });
    } catch (err) {
      logger.error("SOS failed", err);
      Alert.alert("SOS Failed", "Could not retrieve GPS location for SOS.");
    }
  };

  return {
    isRecording,
    isPaused,
    isLocked,
    setIsLocked,
    error,
    setIsPaused: (val: boolean) => val ? pauseRecording() : resumeRecording(),
    recordedRoute,
    currentDistance,
    elapsedTime,
    totalElevationGain,
    startTime,
    startRecording,
    pauseRecording,
    resumeRecording,
    finishRecording: handleFinish,
    sendSOS,
    lastUpdateTime
  };
}
