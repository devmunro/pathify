import { act, renderHook } from "@testing-library/react-native";

import { useHikeRecording } from "@/hooks/useHikeRecording";
import { finishAndOpenSummary } from "@/utils/recording/finishNavigation";

const mockPush = jest.fn();
const mockFinishRecording = jest.fn();

jest.mock("@/context/HikeContext", () => ({
  useHike: jest.fn(),
}));

describe("durable finish navigation", () => {
  beforeEach(() => {
    const { useRouter } = jest.requireMock("expo-router");
    const { useHike } = jest.requireMock("@/context/HikeContext");
    useRouter.mockReturnValue({ push: mockPush });
    useHike.mockReturnValue({
      isRecorderHydrating: false,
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
      pauseRecording: jest.fn(),
      resumeRecording: jest.fn(),
      finishRecording: mockFinishRecording,
      lastUpdateTime: 0,
      recordingState: {},
      recordingHike: null,
      recordingPoints: [],
      updateOperationalState: jest.fn(),
    });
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
});
