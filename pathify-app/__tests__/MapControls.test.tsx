import React from "react";
import { Animated, StyleSheet } from "react-native";
import { render } from "@testing-library/react-native";

import { MapControls } from "@/components/map/MapControls";
import type { RecordingState } from "@/types/recordingState";

jest.mock("@expo/vector-icons", () => {
  const ReactModule = require("react");
  const { Text } = require("react-native");
  return { Ionicons: ({ name }: { name: string }) => ReactModule.createElement(Text, null, name) };
});

jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(),
  notificationAsync: jest.fn(),
  ImpactFeedbackStyle: { Medium: "medium" },
  NotificationFeedbackType: { Success: "success" },
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.spyOn(Animated, "loop").mockImplementation(() => ({
  start: jest.fn(),
  stop: jest.fn(),
  reset: jest.fn(),
}) as never);

const baseState: RecordingState = {
  lifecycle: "recording",
  operational: {
    gps: "good",
    connectivity: "offline",
    storage: "healthy",
    share: "disabled",
  },
};

function props(overrides: Record<string, unknown> = {}) {
  return {
    isRecording: true,
    isRecorderBusy: false,
    recorderBusyLabel: "Starting Recorder",
    isPaused: false,
    setIsPaused: jest.fn(),
    isLocked: false,
    setIsLocked: jest.fn(),
    isPlanning: false,
    setIsPlanning: jest.fn(),
    isSnapToPath: true,
    setIsSnapToPath: jest.fn(),
    showStatsBox: true,
    setShowStatsBox: jest.fn(),
    mapBearing: 0,
    deviceHeading: 0,
    viewMode: "2d" as const,
    setViewMode: jest.fn(),
    mapStyle: "outdoors",
    setMapStyle: jest.fn(),
    centerOnUser: jest.fn(),
    resetNorth: jest.fn(),
    startRecording: jest.fn(),
    finishRecording: jest.fn(),
    undoPlanning: jest.fn(),
    onSaveRoute: jest.fn(),
    onCancelPlanning: jest.fn(),
    planningStats: { dist: 0, time: "0:00" },
    currentDistance: 0,
    elapsedTime: 0,
    formatTime: () => "00:00",
    status: { label: "RECORDING", color: "#00ff00" },
    guidedRoute: null,
    setGuidedRoute: jest.fn(),
    onToggleLiveShare: jest.fn(),
    isLiveSharing: false,
    elevationData: [],
    totalElevationGain: 0,
    MapboxStyles: { Outdoors: "outdoors", SatelliteStreet: "satellite" },
    recordingState: baseState,
    gpsTelemetry: {
      horizontalAccuracyM: 8,
      receivedAt: "2026-07-12T09:00:00.000Z",
      backgroundTracking: "available" as const,
    },
    hasInterruptionNotice: false,
    commandError: null,
    operationalNowMs: Date.parse("2026-07-12T09:00:05.000Z"),
    ...overrides,
  };
}

describe("MapControls recorder accessibility", () => {
  it("provides dynamic names for every critical icon control and 44px recording targets", () => {
    const screen = render(<MapControls {...props()} />);

    const pause = screen.getByLabelText("Pause hike recording");
    const finish = screen.getByLabelText("Finish hike recording");
    expect(screen.getByLabelText("Start Live Share")).toBeTruthy();
    expect(screen.getByLabelText("Reset map north")).toBeTruthy();
    expect(screen.getByLabelText("Change map style")).toBeTruthy();
    expect(screen.getByLabelText("Center map on my location")).toBeTruthy();
    expect(screen.getByLabelText("Switch map to 3D view")).toBeTruthy();
    expect(screen.getByLabelText("Lock recording controls")).toBeTruthy();
    expect(screen.getByLabelText("Hide recording statistics")).toBeTruthy();
    expect(StyleSheet.flatten(pause.props.style)).toMatchObject({ width: 44, height: 44 });
    expect(StyleSheet.flatten(finish.props.style)).toMatchObject({ width: 44, height: 44 });
  });

  it("names resume state and exposes disabled map actions while controls are locked", () => {
    const screen = render(<MapControls {...props({ isPaused: true })} />);

    expect(screen.getByLabelText("Resume hike recording")).toBeTruthy();
    screen.rerender(<MapControls {...props({ isPaused: true, isLocked: true })} />);
    expect(screen.getByLabelText("Reset map north").props.accessibilityState).toEqual({ disabled: true });
    expect(screen.getByLabelText("Recording controls locked").props.accessibilityState).toEqual({ selected: true });
  });

  it("keeps critical operational status visible when statistics are hidden", () => {
    const recordingState: RecordingState = {
      ...baseState,
      operational: { ...baseState.operational, storage: "write_failed" },
    };
    const screen = render(<MapControls {...props({ showStatsBox: false, recordingState })} />);

    expect(screen.getByTestId("recording-operational-storage")).toBeTruthy();
    expect(screen.getByLabelText("Hike lifecycle: RECORDING")).toBeTruthy();
    expect(screen.getByLabelText("Pause hike recording")).toBeTruthy();
    expect(screen.queryByText("DISTANCE")).toBeNull();
  });

  it("stacks guided tracking above the persistent recorder header without absolute overlap", () => {
    const screen = render(<MapControls {...props({
      showStatsBox: false,
      guidedRoute: [[-2, 54], [-1.99, 54.01]],
      guidedRemainingDistanceKm: 1.2,
      guidedProgressPercent: 25,
    })} />);

    expect(screen.getByTestId("guided-recording-panel")).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByTestId("recording-bottom-stack").props.style)).toMatchObject({
      position: "absolute",
      bottom: 28,
      gap: 12,
    });
    expect(StyleSheet.flatten(screen.getByTestId("recording-header").props.style)).toMatchObject({
      position: "relative",
    });
    expect(StyleSheet.flatten(screen.getByTestId("recording-operational-status").props.style)).toMatchObject({
      top: 88,
      bottom: 212,
    });
  });

  it("reserves the full guided recorder stack and compacts simultaneous status on a short viewport", () => {
    const recordingState: RecordingState = {
      ...baseState,
      operational: { ...baseState.operational, gps: "unavailable", storage: "write_failed" },
    };
    const screen = render(<MapControls {...props({
      guidedRoute: [[-2, 54], [-1.99, 54.01]],
      guidedDistanceToRouteM: 42,
      isOffRoute: true,
      recenterGuidedRoute: jest.fn(),
      recordingState,
      gpsTelemetry: {
        horizontalAccuracyM: 50,
        receivedAt: "2026-07-12T08:59:00.000Z",
        backgroundTracking: "foreground_only",
      },
      hasInterruptionNotice: true,
      commandError: "Pause did not commit.",
    })} />);

    const bounds = StyleSheet.flatten(screen.getByTestId("recording-operational-status").props.style);
    expect(bounds).toMatchObject({ top: 88, bottom: 334 });
    expect(568 - Number(bounds.top) - Number(bounds.bottom)).toBe(146);
    expect(StyleSheet.flatten(screen.getByTestId("recording-operational-secondary-grid").props.style))
      .toMatchObject({ flexDirection: "row", flexWrap: "wrap", gap: 6 });
    expect(screen.getByTestId("recording-operational-background")).toBeTruthy();
  });

  it("disables recording and planning actions while recorder state is unresolved", () => {
    const screen = render(<MapControls {...props({
      isRecording: false,
      isRecorderBusy: true,
      recorderBusyLabel: "Restoring Recorder",
      status: { label: "RESTORING", color: "#444" },
      recordingState: { ...baseState, lifecycle: "draft" },
    })} />);

    expect(screen.getByLabelText("Restoring Recorder").props.accessibilityState).toEqual({ disabled: true });
    expect(screen.getByLabelText("Restoring Recorder; route planning unavailable").props.accessibilityState)
      .toEqual({ disabled: true });
  });
});
