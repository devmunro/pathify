import { useEffect, useRef, useState } from "react";
import { useHike } from "../context/HikeContext";
import { useRouter } from "expo-router";
import { finishAndOpenSummary } from "../utils/recording/finishNavigation";

type ScopedCommandError = {
  message: string;
  hikeId: string | null;
  command: "start" | "pause" | "resume" | "finish";
};

/**
 * Hook for managing the hike recording process.
 * Provides functions for starting, pausing, and finishing recordings.
 */
export function useHikeRecording() {
  const router = useRouter();
  const [commandError, setCommandError] = useState<ScopedCommandError | null>(null);
  const [startPending, setStartPending] = useState(false);
  const startInFlight = useRef(false);
  const finishAwaitingRecovery = useRef<string | null>(null);
  const {
    isRecorderHydrating,
    recorderRecoveryIssue,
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
    gpsTelemetry,
    hasInterruptionNotice,
    recordingHike,
    recordingPoints,
    updateOperationalState,
    reportStartPreflightFailure,
  } = useHike();

  /** Starts a recording through the platform adapter owned by HikeContext. */
  const currentHikeId = recordingHike?.client_hike_id ?? null;
  const commandMatchesLifecycle = commandError?.command === "pause"
    ? recordingState.lifecycle === "recording"
    : commandError?.command === "resume"
      ? recordingState.lifecycle === "paused" || recordingState.lifecycle === "interrupted"
      : commandError?.command === "finish"
        ? ["recording", "paused", "interrupted"].includes(recordingState.lifecycle)
        : false;
  const visibleCommandError = commandError === null
    ? null
    : commandError.command === "start"
      ? currentHikeId === null
        && (recordingState.lifecycle === "preparing" || recordingState.lifecycle === "start_failed")
        ? commandError.message
        : null
      : commandError.hikeId === currentHikeId && commandMatchesLifecycle
        ? commandError.message
        : null;
  const error = visibleCommandError ?? recorderRecoveryIssue;
  const isRecorderBusy = isRecorderHydrating
    || startPending
    || recordingState.lifecycle === "preparing"
    || recorderRecoveryIssue !== null;

  useEffect(() => {
    if (
      isRecorderHydrating
      || isRecording
      || isLocked
      || recoveredCompletionId === null
      || finishAwaitingRecovery.current !== recoveredCompletionId
    ) return;
    finishAwaitingRecovery.current = null;
    setCommandError(null);
    router.push({
      pathname: "/hike/finish",
      params: { hikeId: recoveredCompletionId },
    });
  }, [isLocked, isRecorderHydrating, isRecording, recoveredCompletionId, router]);

  const startRecording = async () => {
    if (isRecorderBusy || startInFlight.current) return false;
    startInFlight.current = true;
    setStartPending(true);
    setCommandError(null);
    try {
      const started = await contextStart();
      if (!started) {
        setCommandError({
          command: "start",
          hikeId: null,
          message: "Recording could not be started safely. Check GPS and storage status.",
        });
      }
      return started;
    } finally {
      startInFlight.current = false;
      setStartPending(false);
    }
  };

  const handlePause = async () => {
    const hikeId = currentHikeId;
    setCommandError(null);
    const paused = await pauseRecording();
    if (!paused) {
      setCommandError({
        command: "pause",
        hikeId,
        message: "Recording is still active. Pathify could not safely pause it; check GPS and storage status.",
      });
    }
    return paused;
  };

  const handleResume = async () => {
    const hikeId = currentHikeId;
    setCommandError(null);
    const resumed = await resumeRecording();
    if (!resumed) {
      setCommandError({
        command: "resume",
        hikeId,
        message: "Recording did not resume; it remains paused or interrupted. Check GPS and storage status.",
      });
    }
    return resumed;
  };

  /**
   * Finalizes the hike and navigates to the summary screen.
   * @param totalElevationGain The calculated total elevation gain for the journey.
   */
  const handleFinish = async (_totalElevationGain: number) => {
    const hikeId = currentHikeId;
    finishAwaitingRecovery.current = null;
    setCommandError(null);
    const completed = await finishAndOpenSummary(contextFinish, (hikeId) => {
      router.push({
        pathname: "/hike/finish",
        params: { hikeId },
      });
    });
    if (!completed) {
      finishAwaitingRecovery.current = hikeId;
      setCommandError({
        command: "finish",
        hikeId,
        message: "The hike is not finished yet. Pathify kept the durable recording state so you can retry.",
      });
      return false;
    }
    return true;
  };

  return {
    isRecorderHydrating,
    isRecorderBusy,
    recoveredCompletionId,
    isRecording,
    isPaused,
    isLocked,
    setIsLocked,
    error,
    setIsPaused: (val: boolean) => val ? handlePause() : handleResume(),
    recordedRoute,
    currentDistance,
    elapsedTime,
    totalElevationGain,
    startTime,
    startRecording,
    pauseRecording: handlePause,
    resumeRecording: handleResume,
    finishRecording: handleFinish,
    lastUpdateTime,
    recordingState,
    gpsTelemetry,
    hasInterruptionNotice,
    recordingHike,
    recordingPoints,
    updateOperationalState,
    reportStartPreflightFailure,
  };
}
