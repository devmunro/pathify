import { act, renderHook } from "@testing-library/react-native";

import { useHikeRecording } from "@/hooks/useHikeRecording";
import { finishAndOpenSummary } from "@/utils/recording/finishNavigation";

const mockPush = jest.fn();
const mockFinishRecording = jest.fn();
const mockPauseRecording = jest.fn();
const mockResumeRecording = jest.fn();
let mockContext: Record<string, unknown>;

jest.mock("@/context/HikeContext", () => ({
  useHike: jest.fn(),
}));

describe("durable finish navigation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    const { useRouter } = jest.requireMock("expo-router");
    const { useHike } = jest.requireMock("@/context/HikeContext");
    useRouter.mockReturnValue({ push: mockPush });
    mockContext = {
      isRecorderHydrating: false,
      recorderRecoveryIssue: null,
      recoveredCompletionId: null,
      isRecording: true,
      isPaused: false,
      isLocked: false,
      setIsLocked: jest.fn(),
      recordedRoute: [],
      currentDistance: 0,
      elapsedTime: 0,
      totalElevationGain: 0,
      startTime: null,
      startRecording: jest.fn(),
      pauseRecording: mockPauseRecording,
      resumeRecording: mockResumeRecording,
      finishRecording: mockFinishRecording,
      lastUpdateTime: 0,
      recordingState: {
        lifecycle: "recording",
        operational: { gps: "good", connectivity: "online", storage: "healthy", share: "disabled" },
      },
      gpsTelemetry: { horizontalAccuracyM: 3, receivedAt: null, backgroundTracking: "available" },
      hasInterruptionNotice: false,
      recordingHike: { client_hike_id: "hike-a" },
      recordingPoints: [],
      updateOperationalState: jest.fn(),
    };
    useHike.mockImplementation(() => mockContext);
    mockPauseRecording.mockResolvedValue(true);
    mockResumeRecording.mockResolvedValue(true);
  });

  it("opens the summary only with the ID returned by committed completion", async () => {
    const openSummary = jest.fn();

    await expect(finishAndOpenSummary(
      async () => ({ hikeId: "committed-hike" }),
      openSummary
    )).resolves.toBe(true);

    expect(openSummary).toHaveBeenCalledTimes(1);
    expect(openSummary).toHaveBeenCalledWith("committed-hike");
  });

  it("does not navigate when completion did not commit", async () => {
    const openSummary = jest.fn();

    await expect(finishAndOpenSummary(async () => null, openSummary)).resolves.toBe(false);

    expect(openSummary).not.toHaveBeenCalled();
  });

  it("makes the actual finish route carry only the committed local hike ID", async () => {
    mockFinishRecording.mockResolvedValue({ hikeId: "committed-hike" });
    const { result } = renderHook(() => useHikeRecording());

    await act(async () => {
      await result.current.finishRecording(999_999);
    });

    expect(mockPush).toHaveBeenCalledWith({
      pathname: "/hike/finish",
      params: { hikeId: "committed-hike" },
    });
    expect(Object.keys(mockPush.mock.calls[0][0].params)).toEqual(["hikeId"]);
  });

  it("does not turn a preparing-state start guard into a second failure alert", async () => {
    mockContext.recordingState = {
      lifecycle: "preparing",
      operational: { gps: "acquiring", connectivity: "online", storage: "healthy", share: "disabled" },
    };
    const contextStart = mockContext.startRecording as jest.Mock;
    const { result } = renderHook(() => useHikeRecording());

    await act(async () => {
      await expect(result.current.startRecording()).resolves.toBe(false);
    });

    expect(contextStart).not.toHaveBeenCalled();
    expect(result.current.error).toBeNull();
    expect(result.current.isRecorderBusy).toBe(true);
  });

  it("surfaces a failed pause only while the same hike remains recording", async () => {
    mockPauseRecording.mockResolvedValueOnce(false);
    const { result, rerender } = renderHook(() => useHikeRecording());

    await act(async () => {
      await result.current.pauseRecording();
    });
    expect(result.current.error).toContain("still active");

    mockContext.recordingState = {
      lifecycle: "paused",
      operational: { gps: "unknown", connectivity: "online", storage: "healthy", share: "disabled" },
    };
    mockContext.isPaused = true;
    rerender(undefined);
    expect(result.current.error).toBeNull();
  });

  it("surfaces a failed resume only while the hike remains paused or interrupted", async () => {
    mockContext.recordingState = {
      lifecycle: "paused",
      operational: { gps: "unknown", connectivity: "online", storage: "healthy", share: "disabled" },
    };
    mockContext.isPaused = true;
    mockResumeRecording.mockResolvedValueOnce(false);
    const { result, rerender } = renderHook(() => useHikeRecording());

    await act(async () => {
      await result.current.resumeRecording();
    });
    expect(result.current.error).toContain("remains paused or interrupted");

    mockContext.recordingState = {
      lifecycle: "recording",
      operational: { gps: "acquiring", connectivity: "online", storage: "healthy", share: "disabled" },
    };
    mockContext.isPaused = false;
    rerender(undefined);
    expect(result.current.error).toBeNull();
  });

  it("hides a failed finish error after completion or hike replacement", async () => {
    mockFinishRecording.mockResolvedValueOnce(null);
    const { result, rerender } = renderHook(() => useHikeRecording());

    await act(async () => {
      await result.current.finishRecording(0);
    });
    expect(result.current.error).toContain("not finished yet");

    mockContext.isRecording = false;
    mockContext.recordingState = {
      lifecycle: "completed_local",
      operational: { gps: "unknown", connectivity: "online", storage: "healthy", share: "disabled" },
    };
    rerender(undefined);
    expect(result.current.error).toBeNull();

    mockContext.isRecording = true;
    mockContext.recordingState = {
      lifecycle: "recording",
      operational: { gps: "good", connectivity: "online", storage: "healthy", share: "disabled" },
    };
    mockContext.recordingHike = { client_hike_id: "hike-b" };
    rerender(undefined);
    expect(result.current.error).toBeNull();
  });

  it("opens a completion recovered after an ambiguous finish exactly once", async () => {
    mockFinishRecording.mockResolvedValueOnce(null);
    const { result, rerender } = renderHook(() => useHikeRecording());

    await act(async () => {
      await result.current.finishRecording(0);
    });
    expect(mockPush).not.toHaveBeenCalled();

    mockContext.isRecorderHydrating = true;
    mockContext.isRecording = false;
    mockContext.recordingHike = null;
    rerender(undefined);
    mockContext.isRecorderHydrating = false;
    mockContext.recoveredCompletionId = "hike-a";
    mockContext.recordingState = {
      lifecycle: "completed_local",
      operational: { gps: "unknown", connectivity: "online", storage: "healthy", share: "disabled" },
    };
    rerender(undefined);

    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: "/hike/finish",
      params: { hikeId: "hike-a" },
    });

    rerender(undefined);
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it("does not reopen an unrelated completion merely because the map hook mounted", () => {
    mockContext.isRecording = false;
    mockContext.recordingHike = null;
    mockContext.recoveredCompletionId = "review-later-hike";
    mockContext.recordingState = {
      lifecycle: "completed_local",
      operational: { gps: "unknown", connectivity: "online", storage: "healthy", share: "disabled" },
    };

    renderHook(() => useHikeRecording());

    expect(mockPush).not.toHaveBeenCalled();
  });
});
