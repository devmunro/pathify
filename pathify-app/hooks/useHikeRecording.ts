import { useState } from "react";
import { useHike } from "../context/HikeContext";
import { useRouter } from "expo-router";
import { finishAndOpenSummary } from "../utils/recording/finishNavigation";

/**
 * Hook for managing the hike recording process.
 * Provides functions for starting, pausing, and finishing recordings.
 */
export function useHikeRecording() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const {
    isRecorderHydrating,
    recoveredCompletionId,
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
    recordingHike,
    recordingPoints,
    updateOperationalState,
  } = useHike();

  /** Starts a recording through the platform adapter owned by HikeContext. */
  const startRecording = async () => {
    setError(null);
    const started = await contextStart();
    if (!started) setError("Recording could not be started safely. Check GPS and storage status.");
    return started;
  };

  /**
   * Finalizes the hike and navigates to the summary screen.
   * @param totalElevationGain The calculated total elevation gain for the journey.
   */
  const handleFinish = async (_totalElevationGain: number) => {
    setError(null);
    const completed = await finishAndOpenSummary(contextFinish, (hikeId) => {
      router.push({
        pathname: "/hike/finish",
        params: { hikeId },
      });
    });
    if (!completed) {
      setError("The hike is not finished yet. Pathify kept the durable recording state so you can retry.");
      return false;
    }
    return true;
  };

  return {
    isRecorderHydrating,
    recoveredCompletionId,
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
    recordingHike,
    recordingPoints,
    updateOperationalState,
  };
}
