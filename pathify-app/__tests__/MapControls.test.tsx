import React from "react";
import { Animated, StyleSheet } from "react-native";
import { render } from "@testing-library/react-native";

import { MapControls } from "@/components/map/MapControls";
import { UnitPreferencesContext } from "@/context/UnitPreferencesContext";
import type { RecordingState } from "@/types/recordingState";
import { createUnitFormatter } from "@/utils/unitFormatting";

jest.mock("@expo/vector-icons", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ReactModule = require("react");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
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
    routePlanningState: "idle" as const,
    routePlanningMessage: "Tap a start and end point to calculate a walking route.",
    isRouting: false,
    canSaveRoute: false,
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
    planningStats: { dist: 0, time: "0m", durationMinutes: 0 },
    currentDistance: 0,
    elapsedTime: 0,
    status: { label: "RECORDING", color: "#00ff00" },
    guidedRoute: null,
    setGuidedRoute: jest.fn(),
    canStartGuidedRoute: false,
    guidedRouteUnavailableReason: "No valid guided route is loaded.",
    guidanceStatus: "unknown" as const,
    guidanceStatusReason: "Trail position is unknown until a reliable GPS fix is available.",
    shouldOfferRejoin: false,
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
      bottom: 284,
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
      guidanceStatus: "off_route",
      guidanceStatusReason: "About 42 m from the expected trail corridor. No reroute has been calculated.",
      shouldOfferRejoin: true,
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
    expect(bounds).toMatchObject({ top: 88, bottom: 368 });
    expect(568 - Number(bounds.top) - Number(bounds.bottom)).toBe(112);
    expect(StyleSheet.flatten(screen.getByTestId("recording-operational-secondary-grid").props.style))
      .toMatchObject({ flexDirection: "row", flexWrap: "wrap", gap: 6 });
    expect(screen.getByTestId("recording-operational-background")).toBeTruthy();
    expect(screen.getByLabelText(
      "Guidance status: Off Trail. About 42 m from the expected trail corridor. No reroute has been calculated."
    )).toBeTruthy();
    expect(screen.getByLabelText("Show route rejoin context")).toBeTruthy();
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

  it("labels direct geometry as unrouted and exposes why save is unavailable", () => {
    const message = "Direct, unrouted line—may cross unsafe or inaccessible ground. Preview only.";
    const screen = render(<MapControls {...props({
      isRecording: false,
      isPlanning: true,
      isSnapToPath: false,
      routePlanningState: "direct_unrouted",
      routePlanningMessage: message,
      canSaveRoute: false,
      status: { label: "PLANNING", color: "#444" },
      recordingState: { ...baseState, lifecycle: "idle" },
    })} />);

    expect(screen.getByText("DIRECT / UNROUTED")).toBeTruthy();
    expect(screen.getByTestId("route-planning-message").props.children).toBe(message);
    const save = screen.getByLabelText("Save planned route unavailable");
    expect(save.props.accessibilityState).toEqual({ disabled: true });
    expect(save.props.accessibilityHint).toBe(message);
  });

  it("exposes why invalid guided geometry cannot start", () => {
    const reason = "Add at least two distinct route points.";
    const screen = render(<MapControls {...props({
      isRecording: false,
      guidedRoute: [[0, 0]],
      canStartGuidedRoute: false,
      guidedRouteUnavailableReason: reason,
      status: { label: "GUIDED TOUR", color: "#444" },
      recordingState: { ...baseState, lifecycle: "idle" },
    })} />);

    const start = screen.getByLabelText("Start guided hike unavailable");
    expect(start.props.accessibilityState).toEqual({ disabled: true });
    expect(start.props.accessibilityHint).toBe(reason);
  });

  it("reports poor-accuracy guidance as unknown without offering a rejoin action", () => {
    const reason = "Trail position is unknown because GPS accuracy is about 60 m.";
    const screen = render(<MapControls {...props({
      guidedRoute: [[0, 0], [0.01, 0]],
      guidanceStatus: "unknown",
      guidanceStatusReason: reason,
      shouldOfferRejoin: false,
    })} />);

    expect(screen.getByLabelText(`Guidance status: Trail Position Unknown. ${reason}`)).toBeTruthy();
    expect(screen.queryByLabelText("Show route rejoin context")).toBeNull();
  });

  it("uses the owner's unit preference for route guidance distances", () => {
    const formatter = createUnitFormatter({ unitSystem: "imperial", locale: "en-GB" });
    const screen = render(
      <UnitPreferencesContext.Provider value={{
        ownerId: "owner-1",
        unitSystem: "imperial",
        locale: "en-GB",
        formatter,
        setUnitSystem: async () => undefined,
      }}>
        <MapControls {...props({
          guidedRoute: [[0, 0], [0.01, 0]],
          guidedRemainingDistanceKm: 1.609344,
          guidedDistanceToRouteM: 30,
        })} />
      </UnitPreferencesContext.Provider>
    );

    expect(screen.getByText("1.00 mi")).toBeTruthy();
    expect(screen.getByText("98 ft")).toBeTruthy();
  });
});
