import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

import FinishHike from "@/app/hike/finish";
import type { LocalHikeSnapshot } from "@/utils/database/recordingRepository";

let mockParams: Record<string, string | string[] | undefined> = { hikeId: "hike-1" };
let mockAuthState: { isHydrating: boolean; user: { id: string; email: string } | null } = {
  isHydrating: false,
  user: { id: "owner-1", email: "owner@example.com" },
};
const mockReplace = jest.fn();
const mockBack = jest.fn();
const mockShowToast = jest.fn();
const mockGetOwnedHikeSnapshot = jest.fn();
const mockGetRecordingRepository = jest.fn();
const mockAcknowledgeCompletionReview = jest.fn();

jest.mock("expo-router", () => ({
  Stack: { Screen: () => null },
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ replace: mockReplace, back: mockBack }),
}));

jest.mock("@expo/vector-icons", () => {
  const ReactModule = require("react");
  const { Text } = require("react-native");
  return { Ionicons: ({ name }: { name: string }) => ReactModule.createElement(Text, null, name) };
});

jest.mock("@/components/ToastProvider", () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

jest.mock("@/context/AuthContext", () => ({
  useAuth: () => mockAuthState,
}));

jest.mock("@/context/HikeContext", () => ({
  useHike: () => ({ acknowledgeCompletionReview: mockAcknowledgeCompletionReview }),
}));

jest.mock("@/utils/database/recordingDatabase", () => ({
  getRecordingRepository: () => mockGetRecordingRepository(),
}));

function snapshot(options: {
  hikeId?: string;
  ownerId?: string;
  lifecycle?: LocalHikeSnapshot["hike"]["lifecycle"];
  title?: string;
} = {}): LocalHikeSnapshot {
  const hikeId = options.hikeId ?? "hike-1";
  const ownerId = options.ownerId ?? "owner-1";
  const point = (sequence: number, accepted: boolean) => ({
    schema_version: 1 as const,
    id: `${hikeId}:session:${sequence}`,
    hike_id: hikeId,
    device_session_id: "session-1",
    sequence,
    segment_id: "segment-1",
    lat: 54 + sequence * 0.001,
    lng: -2 - sequence * 0.001,
    altitude: 100 + sequence,
    observed_at: `2026-07-12T09:0${sequence}:00.000Z`,
    received_at: `2026-07-12T09:0${sequence}:00.100Z`,
    horizontal_accuracy_m: 3,
    vertical_accuracy_m: 5,
    speed_m_s: 1,
    heading_degrees: null,
    accepted,
    rejection_reason: accepted ? null : "poor_accuracy",
    processing_version: "gps-filter-v2",
  });
  return {
    hike: {
      schema_version: 1,
      id: null,
      client_hike_id: hikeId,
      owner_id: ownerId,
      route_id: null,
      route_version: null,
      title: options.title ?? "Durable title",
      notes: "Durable notes",
      lifecycle: options.lifecycle ?? "completed_local",
      start_time: "2026-07-12T09:00:00.000Z",
      end_time: "2026-07-12T09:25:00.000Z",
      metrics: {
        schema_version: 1,
        state: "provisional",
        distance_m: 1500,
        elapsed_time_s: 1500,
        moving_time_s: 1400,
        paused_time_s: 100,
        elevation_gain_m: 30,
        elevation_loss_m: 10,
        highest_altitude_m: 130,
        lowest_altitude_m: 100,
        point_count: 2,
        version: {
          distance_algorithm: "haversine-segments-v2",
          elevation_algorithm: "noise-gate-vertical-accuracy-v2",
          elevation_source: "device",
          moving_time_algorithm: "segment-events-v1",
          simplification_algorithm: "none-v1",
          calculated_at: "2026-07-12T09:25:00.000Z",
          point_sequence: 2,
        },
      },
      latest_sequence: 2,
      terrain_tags: [],
      created_at: "2026-07-12T09:00:00.000Z",
      updated_at: "2026-07-12T09:25:00.000Z",
    },
    points: [point(0, true), point(1, false), point(2, true)],
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

describe("durable finish screen navigation", () => {
  beforeEach(() => {
    mockParams = { hikeId: "hike-1" };
    mockAuthState = {
      isHydrating: false,
      user: { id: "owner-1", email: "owner@example.com" },
    };
    mockGetRecordingRepository.mockResolvedValue({ getOwnedHikeSnapshot: mockGetOwnedHikeSnapshot });
    mockGetOwnedHikeSnapshot.mockResolvedValue(snapshot());
    mockAcknowledgeCompletionReview.mockResolvedValue(true);
  });

  it("loads the review only from the owner-scoped SQLite snapshot and ignores legacy payload params", async () => {
    mockParams = {
      hikeId: "hike-1",
      distance: "999999",
      duration: "999999",
      startTime: "1970-01-01T00:00:00.000Z",
      path: JSON.stringify([[99, 99], [100, 100]]),
    };
    const screen = render(<FinishHike />);

    await screen.findByText("Durable title", {}, { timeout: 5000 });
    expect(mockGetOwnedHikeSnapshot).toHaveBeenCalledWith("hike-1", "owner-1");
    expect(screen.getByText("1.50")).toBeTruthy();
    expect(screen.getByText("Durable notes")).toBeTruthy();
    expect(screen.queryByText("999.999")).toBeNull();
  });

  it.each([
    ["missing", undefined],
    ["array", ["hike-1"]],
    ["empty", ""],
    ["whitespace", " hike-1"],
    ["oversized", "x".repeat(129)],
  ])("rejects a %s local hike ID without reading storage", async (_name, hikeId) => {
    mockParams = { hikeId };
    const screen = render(<FinishHike />);

    expect(await screen.findByText("Invalid hike link")).toBeTruthy();
    expect(mockGetRecordingRepository).not.toHaveBeenCalled();
  });

  it("does not read local hike data for a signed-out deep link", async () => {
    mockAuthState = { isHydrating: false, user: null };
    const screen = render(<FinishHike />);

    expect(await screen.findByText("Hike unavailable")).toBeTruthy();
    expect(screen.getByText("Sign In")).toBeTruthy();
    expect(mockGetRecordingRepository).not.toHaveBeenCalled();
  });

  it("collapses a defensive owner mismatch into not found", async () => {
    mockGetOwnedHikeSnapshot.mockResolvedValue(snapshot({ ownerId: "owner-2" }));
    const screen = render(<FinishHike />);

    expect(await screen.findByText("Hike unavailable")).toBeTruthy();
    expect(screen.queryByText("Hike Complete")).toBeNull();
  });

  it("does not expose a non-terminal hike through the finish route", async () => {
    mockGetOwnedHikeSnapshot.mockResolvedValue(snapshot({ lifecycle: "recording" }));
    const screen = render(<FinishHike />);

    expect(await screen.findByText("Hike is not ready")).toBeTruthy();
    expect(mockAcknowledgeCompletionReview).not.toHaveBeenCalled();
  });

  it("renders a recoverable error and retries the owner-scoped read", async () => {
    mockGetOwnedHikeSnapshot
      .mockRejectedValueOnce(new Error("storage unavailable"))
      .mockResolvedValueOnce(snapshot());
    const screen = render(<FinishHike />);

    expect(await screen.findByText("Could not load hike")).toBeTruthy();
    fireEvent.press(screen.getByText("Try Again"));
    expect(await screen.findByText("Hike Complete")).toBeTruthy();
    expect(mockGetOwnedHikeSnapshot).toHaveBeenCalledTimes(2);
  });

  it("treats an unavailable platform repository as a recoverable storage error", async () => {
    mockGetRecordingRepository.mockResolvedValue(null);
    const screen = render(<FinishHike />);

    expect(await screen.findByText("Could not load hike")).toBeTruthy();
    expect(screen.getByText("Try Again")).toBeTruthy();
  });

  it("ignores a stale owner read that resolves after the account changes", async () => {
    const ownerOne = deferred<LocalHikeSnapshot | null>();
    mockGetOwnedHikeSnapshot.mockImplementation((_hikeId: string, ownerId: string) => (
      ownerId === "owner-1" ? ownerOne.promise : Promise.resolve(snapshot({ ownerId: "owner-2", title: "Owner two" }))
    ));
    const screen = render(<FinishHike />);

    mockAuthState = {
      isHydrating: false,
      user: { id: "owner-2", email: "owner2@example.com" },
    };
    screen.rerender(<FinishHike />);
    expect(await screen.findByText("Owner two")).toBeTruthy();

    await act(async () => {
      ownerOne.resolve(snapshot({ ownerId: "owner-1", title: "Owner one" }));
      await ownerOne.promise;
    });
    expect(screen.queryByText("Owner one")).toBeNull();
    expect(screen.getByText("Owner two")).toBeTruthy();
  });

  it("keeps the review available when local acknowledgement fails and permits retry", async () => {
    mockAcknowledgeCompletionReview.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const screen = render(<FinishHike />);
    await screen.findByText("Hike Complete");

    fireEvent.press(screen.getByText("Keep on Device & Close Review"));
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith(
      "The local review could not be closed. Your hike remains on this device.",
      "error"
    ));
    expect(mockReplace).not.toHaveBeenCalledWith("/(tabs)/map");

    fireEvent.press(screen.getByText("Keep on Device & Close Review"));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/(tabs)/map"));
    expect(mockAcknowledgeCompletionReview).toHaveBeenCalledTimes(2);
  });

  it("leaves the durable review pointer intact when the user chooses Review Later", async () => {
    const screen = render(<FinishHike />);
    await screen.findByText("Hike Complete");

    fireEvent.press(screen.getByText("Review Later"));

    expect(mockReplace).toHaveBeenCalledWith("/(tabs)/map");
    expect(mockAcknowledgeCompletionReview).not.toHaveBeenCalled();
  });

  it("can close a short local completion that is not eligible for route upload", async () => {
    const shortHike = snapshot();
    shortHike.hike.metrics.distance_m = 5;
    shortHike.points = shortHike.points.map((point, index) => ({ ...point, accepted: index === 0 }));
    mockGetOwnedHikeSnapshot.mockResolvedValue(shortHike);
    const screen = render(<FinishHike />);
    await screen.findByText("Hike Complete");

    expect(screen.getByText("Insufficient Data")).toBeTruthy();
    fireEvent.press(screen.getByText("Keep on Device & Close Review"));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/(tabs)/map"));
    expect(mockAcknowledgeCompletionReview).toHaveBeenCalledWith("hike-1");
  });

  it("does not navigate a stale screen when its close command resolves after an owner change", async () => {
    const acknowledgement = deferred<boolean>();
    mockAcknowledgeCompletionReview.mockReturnValue(acknowledgement.promise);
    const screen = render(<FinishHike />);
    await screen.findByText("Hike Complete");

    fireEvent.press(screen.getByText("Keep on Device & Close Review"));
    expect(await screen.findByText("Closing Review...")).toBeTruthy();
    mockAuthState = {
      isHydrating: false,
      user: { id: "owner-2", email: "owner2@example.com" },
    };
    screen.rerender(<FinishHike />);

    await act(async () => {
      acknowledgement.resolve(true);
      await acknowledgement.promise;
    });

    expect(mockReplace).not.toHaveBeenCalled();
  });
});
