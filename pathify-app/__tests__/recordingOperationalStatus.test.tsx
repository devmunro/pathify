import React from "react";
import { StyleSheet } from "react-native";
import { render } from "@testing-library/react-native";

import { RecordingOperationalStatus } from "@/components/map/RecordingOperationalStatus";
import { THEME } from "@/constants/Theme";
import type { RecordingGpsTelemetry, RecordingState } from "@/types/recordingState";
import { projectRecordingOperationalPresentation } from "@/utils/recording/operationalStatus";

jest.mock("@expo/vector-icons", () => {
  const ReactModule = require("react");
  const { Text } = require("react-native");
  return { Ionicons: ({ name }: { name: string }) => ReactModule.createElement(Text, null, name) };
});

const NOW = Date.parse("2026-07-12T09:02:00.000Z");

function state(overrides: Partial<RecordingState["operational"]> = {}): RecordingState {
  return {
    lifecycle: "recording",
    operational: {
      gps: "good",
      connectivity: "offline",
      storage: "healthy",
      share: "disabled",
      ...overrides,
    },
  };
}

function telemetry(overrides: Partial<RecordingGpsTelemetry> = {}): RecordingGpsTelemetry {
  return {
    horizontalAccuracyM: 8,
    receivedAt: "2026-07-12T09:01:50.000Z",
    backgroundTracking: "available",
    ...overrides,
  };
}

describe("recorder operational status projection", () => {
  it("uses safety precedence without hiding simultaneous independent failures", () => {
    const presentation = projectRecordingOperationalPresentation({
      recordingState: state({ gps: "unavailable", storage: "write_failed" }),
      gpsTelemetry: telemetry({ backgroundTracking: "foreground_only" }),
      hasInterruptionNotice: true,
      commandError: null,
      nowMs: NOW,
    });

    expect(presentation.headline?.key).toBe("storage");
    expect(presentation.indicators.map((item) => item.key)).toEqual([
      "storage",
      "interruption",
      "gps",
      "background",
    ]);
  });

  it("describes fix age without inferring movement", () => {
    const presentation = projectRecordingOperationalPresentation({
      recordingState: state({ gps: "degraded" }),
      gpsTelemetry: telemetry({ receivedAt: "2026-07-12T09:01:30.000Z" }),
      hasInterruptionNotice: false,
      commandError: null,
      nowMs: NOW,
    });
    const gps = presentation.indicators.find((item) => item.key === "gps");

    expect(gps?.detail).toContain("Last reliable fix 30 seconds ago");
    expect(gps?.detail).not.toMatch(/movement/i);
  });

  it("does not raise a GPS warning while an intentional pause reports unknown", () => {
    const presentation = projectRecordingOperationalPresentation({
      recordingState: { ...state({ gps: "unknown" }), lifecycle: "paused" },
      gpsTelemetry: telemetry({ receivedAt: null }),
      hasInterruptionNotice: false,
      commandError: null,
      nowMs: NOW,
    });

    expect(presentation.indicators.map((item) => item.key)).toEqual(["storage"]);
  });

  it("keeps start failure permission and storage facts visible", () => {
    const presentation = projectRecordingOperationalPresentation({
      recordingState: {
        ...state({ gps: "permission_denied", storage: "unavailable" }),
        lifecycle: "start_failed",
      },
      gpsTelemetry: telemetry({ receivedAt: null, backgroundTracking: "unknown" }),
      hasInterruptionNotice: false,
      commandError: null,
      nowMs: NOW,
    });

    expect(presentation.indicators.map((item) => item.title)).toEqual([
      "Local storage unavailable",
      "Location permission denied",
    ]);
  });

  it("retains a recorder command failure even when no lifecycle is active", () => {
    const presentation = projectRecordingOperationalPresentation({
      recordingState: { ...state(), lifecycle: "draft" },
      gpsTelemetry: telemetry({ receivedAt: null, backgroundTracking: "unknown" }),
      hasInterruptionNotice: false,
      commandError: "The durable finish did not complete. Retry.",
      nowMs: NOW,
    });

    expect(presentation.headline?.title).toBe("Recorder action needs attention");
    expect(presentation.headline?.detail).toContain("Retry");
  });

  it("describes explicit GPS unavailability without contradicting a recent saved fix", () => {
    const presentation = projectRecordingOperationalPresentation({
      recordingState: state({ gps: "unavailable" }),
      gpsTelemetry: telemetry({ receivedAt: "2026-07-12T09:01:59.000Z" }),
      hasInterruptionNotice: false,
      commandError: null,
      nowMs: NOW,
    });
    const gps = presentation.indicators.find((item) => item.key === "gps");

    expect(gps?.title).toBe("Reliable GPS recording unavailable");
    expect(gps?.detail).toContain("Reliable fix received just now");
    expect(gps?.detail).toContain("New reliable route fixes are not currently available");
  });

  it("uses lifecycle-neutral storage copy after local completion", () => {
    const presentation = projectRecordingOperationalPresentation({
      recordingState: { ...state({ storage: "write_failed" }), lifecycle: "completed_local" },
      gpsTelemetry: telemetry(),
      hasInterruptionNotice: false,
      commandError: null,
      nowMs: NOW,
    });

    expect(presentation.headline?.detail).toContain("database operation failed");
    expect(presentation.headline?.detail).not.toContain("New GPS points");
  });
});

describe("RecordingOperationalStatus", () => {
  it("renders and labels every simultaneous safety state even when stats are independent", () => {
    const screen = render(
      <RecordingOperationalStatus
        recordingState={state({ gps: "degraded", storage: "write_failed" })}
        gpsTelemetry={telemetry({ backgroundTracking: "foreground_only" })}
        hasInterruptionNotice
        commandError="Pause did not commit."
        nowMs={NOW}
      />
    );

    expect(screen.getByTestId("recording-operational-storage")).toBeTruthy();
    expect(screen.getByLabelText(/Recording interruption detected/)).toBeTruthy();
    expect(screen.getByLabelText(/GPS reliability degraded/)).toBeTruthy();
    expect(screen.getByLabelText(/Screen-off tracking is limited/)).toBeTruthy();
    expect(screen.getByLabelText(/Recorder action needs attention/).props.accessibilityRole).toBe("alert");
    expect(screen.getAllByRole("alert")).toHaveLength(3);
    expect(screen.getByTestId("recording-operational-status").props.pointerEvents).toBe("none");
    expect(StyleSheet.flatten(screen.getByTestId("recording-operational-interruption").props.style))
      .toMatchObject({ minHeight: 30, paddingVertical: 5 });
    expect(screen.queryByText("Pause did not commit.")).toBeNull();
    expect(screen.getByLabelText(/Pause did not commit/)).toBeTruthy();
  });

  it("renders nothing for an idle recorder with no operational fact", () => {
    const screen = render(
      <RecordingOperationalStatus
        recordingState={{
          lifecycle: "draft",
          operational: { gps: "unknown", connectivity: "unknown", storage: "unknown", share: "disabled" },
        }}
        gpsTelemetry={telemetry({ receivedAt: null, horizontalAccuracyM: null, backgroundTracking: "unknown" })}
        hasInterruptionNotice={false}
        commandError={null}
        nowMs={NOW}
      />
    );

    expect(screen.queryByTestId("recording-operational-status")).toBeNull();
  });

  it("uses the accessible warning foreground instead of the low-contrast theme accent", () => {
    const screen = render(
      <RecordingOperationalStatus
        recordingState={state({ gps: "degraded" })}
        gpsTelemetry={telemetry()}
        hasInterruptionNotice={false}
        commandError={null}
        nowMs={NOW}
      />
    );

    const warning = screen.getByTestId("recording-operational-gps");
    const title = screen.getByLabelText("GPS reliability degraded");
    expect(StyleSheet.flatten(warning.props.style)).toMatchObject({
      backgroundColor: THEME.moderate,
      borderColor: THEME.on_surface,
    });
    expect(StyleSheet.flatten(title.props.style)).toMatchObject({ color: THEME.on_surface });
  });

  it("renders the low-space warning as visible and politely announced text", () => {
    const screen = render(
      <RecordingOperationalStatus
        recordingState={state({ storage: "low_space" })}
        gpsTelemetry={telemetry()}
        hasInterruptionNotice={false}
        commandError={null}
        nowMs={NOW}
      />
    );

    const warning = screen.getByLabelText("Device storage is low");
    expect(screen.getByText("Free device space before relying on a long recording.")).toBeTruthy();
    expect(warning.props.accessibilityRole).toBe("alert");
    expect(warning.props.accessibilityLiveRegion).toBe("polite");
  });

  it("does not label unknown secondary storage as unavailable", () => {
    const screen = render(
      <RecordingOperationalStatus
        recordingState={state({ gps: "unavailable", storage: "unknown" })}
        gpsTelemetry={telemetry()}
        hasInterruptionNotice={false}
        commandError={null}
        nowMs={NOW}
      />
    );

    expect(screen.getByText("Checking storage")).toBeTruthy();
    expect(screen.queryByText("Storage unavailable")).toBeNull();
    expect(screen.getByLabelText(/Checking local storage/)).toBeTruthy();
  });

  it("does not assert a clock-aged secondary GPS failure every timer tick", () => {
    const screen = render(
      <RecordingOperationalStatus
        recordingState={state({ gps: "unavailable", storage: "write_failed" })}
        gpsTelemetry={telemetry({ receivedAt: "2026-07-12T09:01:30.000Z" })}
        hasInterruptionNotice={false}
        commandError={null}
        nowMs={NOW}
      />
    );

    const gps = screen.getByLabelText(/Reliable GPS recording unavailable/);
    expect(gps.props.accessibilityRole).toBe("text");
    expect(gps.props.accessibilityLiveRegion).toBe("none");
  });
});
