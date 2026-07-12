import { useState } from "react";
import { useHike } from "../context/HikeContext";
import { useRouter } from "expo-router";

/**
 * Hook for managing the hike recording process.
 * Provides functions for starting, pausing, and finishing recordings.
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
    lastUpdateTime,
    recordingState,
    updateOperationalState,
  } = useHike();

  /** Starts a recording through the platform adapter owned by HikeContext. */
  const startRecording = async (initialPoint?: number[] | null) => {
    setError(null);
    await contextStart(initialPoint);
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
    lastUpdateTime,
    recordingState,
    updateOperationalState,
  };
}
