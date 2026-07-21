import type {
  RecordingGpsTelemetry,
  RecordingState,
} from "@/types/recordingState";

export type RecordingStatusSeverity = "normal" | "info" | "warning" | "critical";

export type RecordingStatusIndicator = {
  key: "storage" | "interruption" | "command" | "gps" | "background";
  priority: number;
  severity: RecordingStatusSeverity;
  title: string;
  detail: string;
};

export type RecordingOperationalPresentation = {
  headline: RecordingStatusIndicator | null;
  indicators: RecordingStatusIndicator[];
};

export type RecordingOperationalPresentationInput = {
  recordingState: RecordingState;
  gpsTelemetry: RecordingGpsTelemetry;
  hasInterruptionNotice: boolean;
  commandError: string | null;
  nowMs: number;
};

const ACTIVE_LIFECYCLES = new Set(["recording", "paused", "interrupted"]);

function formatFixAge(receivedAt: string | null, nowMs: number): string {
  if (!receivedAt) return "No reliable fix has been saved yet";
  const receivedAtMs = Date.parse(receivedAt);
  if (!Number.isFinite(receivedAtMs) || !Number.isFinite(nowMs)) {
    return "Reliable fix time is unavailable";
  }

  const seconds = Math.max(0, Math.floor((nowMs - receivedAtMs) / 1000));
  if (seconds < 5) return "Reliable fix received just now";
  if (seconds < 60) return `Last reliable fix ${seconds} seconds ago`;
  const minutes = Math.floor(seconds / 60);
  return `Last reliable fix ${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
}

function formatAccuracy(horizontalAccuracyM: number | null): string | null {
  if (horizontalAccuracyM === null || !Number.isFinite(horizontalAccuracyM) || horizontalAccuracyM < 0) {
    return null;
  }
  return `accuracy about ${Math.round(horizontalAccuracyM)} metres`;
}

/**
 * Pure safety-facing projection. It chooses a deterministic headline but
 * retains every independent status so simultaneous failures are not hidden.
 */
export function projectRecordingOperationalPresentation({
  recordingState,
  gpsTelemetry,
  hasInterruptionNotice,
  commandError,
  nowMs,
}: RecordingOperationalPresentationInput): RecordingOperationalPresentation {
  const indicators: RecordingStatusIndicator[] = [];
  const isActive = ACTIVE_LIFECYCLES.has(recordingState.lifecycle);
  const shouldShowPreflight = recordingState.lifecycle === "preparing"
    || recordingState.lifecycle === "start_failed";
  const shouldShowOperational = isActive || shouldShowPreflight;

  switch (recordingState.operational.storage) {
    case "write_failed":
      indicators.push({
        key: "storage",
        priority: 0,
        severity: "critical",
        title: "Local storage write failed",
        detail: shouldShowOperational
          ? "New GPS points may not be saved. Keep Pathify open and retry the recording action."
          : "A local recorder database operation failed. Retry before relying on local recording or review.",
      });
      break;
    case "unavailable":
      indicators.push({
        key: "storage",
        priority: 1,
        severity: "critical",
        title: "Local storage unavailable",
        detail: shouldShowOperational
          ? "Pathify cannot safely store this recording on the device."
          : "Pathify cannot access durable recorder storage on this device.",
      });
      break;
    case "low_space":
      indicators.push({
        key: "storage",
        priority: 40,
        severity: "warning",
        title: "Device storage is low",
        detail: "Free device space before relying on a long recording.",
      });
      break;
    case "healthy":
      if (isActive) {
        indicators.push({
          key: "storage",
          priority: 91,
          severity: "normal",
          title: "Local storage available",
          detail: "Accepted recording data is being kept on this device.",
        });
      }
      break;
    case "unknown":
      if (shouldShowOperational) {
        indicators.push({
          key: "storage",
          priority: 70,
          severity: "info",
          title: "Checking local storage",
          detail: "Pathify has not yet verified durable recording storage.",
        });
      }
      break;
  }

  if (recordingState.lifecycle === "interrupted" || hasInterruptionNotice) {
    indicators.push({
      key: "interruption",
      priority: 10,
      severity: "critical",
      title: "Recording interruption detected",
      detail: "Pathify found a tracking gap. Later points use a new segment and are not joined across the gap.",
    });
  }

  if (commandError) {
    indicators.push({
      key: "command",
      priority: 15,
      severity: "critical",
      title: "Recorder action needs attention",
      detail: commandError,
    });
  }

  if (shouldShowOperational) {
    const fixAge = formatFixAge(gpsTelemetry.receivedAt, nowMs);
    const accuracy = formatAccuracy(gpsTelemetry.horizontalAccuracyM);
    switch (recordingState.operational.gps) {
      case "permission_denied":
        indicators.push({
          key: "gps",
          priority: 20,
          severity: "critical",
          title: "Location permission denied",
          detail: "Enable location access before relying on hike recording.",
        });
        break;
      case "unavailable":
        indicators.push({
          key: "gps",
          priority: 21,
          severity: "critical",
          title: "Reliable GPS recording unavailable",
          detail: `${fixAge}. New reliable route fixes are not currently available; your route may be incomplete until collection returns.`,
        });
        break;
      case "degraded":
        indicators.push({
          key: "gps",
          priority: 30,
          severity: "warning",
          title: "GPS reliability degraded",
          detail: `${fixAge}${accuracy ? `; ${accuracy}` : ""}. Rejected observations, if received, remain stored as evidence but are excluded from route metrics.`,
        });
        break;
      case "acquiring":
        indicators.push({
          key: "gps",
          priority: 50,
          severity: "info",
          title: "Finding a reliable GPS fix",
          detail: `${fixAge}. Wait for a reliable fix before setting off.`,
        });
        break;
      case "unknown":
        if (recordingState.lifecycle !== "paused") {
          indicators.push({
            key: "gps",
            priority: 60,
            severity: "info",
            title: "GPS status not verified",
            detail: `${fixAge}.`,
          });
        }
        break;
      case "good":
        indicators.push({
          key: "gps",
          priority: 90,
          severity: "normal",
          title: "Reliable GPS fix",
          detail: `${fixAge}${accuracy ? `; ${accuracy}` : ""}.`,
        });
        break;
    }
  }

  if (isActive && gpsTelemetry.backgroundTracking === "foreground_only") {
    indicators.push({
      key: "background",
      priority: 35,
      severity: "warning",
      title: "Screen-off tracking is limited",
      detail: "Keep Pathify open and the screen on; background location permission was not granted.",
    });
  } else if (recordingState.lifecycle === "recording" && gpsTelemetry.backgroundTracking === "unknown") {
    indicators.push({
      key: "background",
      priority: 55,
      severity: "info",
      title: "Screen-off tracking not verified",
      detail: "Pathify restored this hike without rechecking background permission. Keep the screen on until capability is verified.",
    });
  }

  indicators.sort((left, right) => left.priority - right.priority);
  return { headline: indicators[0] ?? null, indicators };
}
