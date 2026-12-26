import React from "react";
import { Animated, AppState } from "react-native";
import { act, render, waitFor } from "@testing-library/react-native";

import { OfflineBanner } from "@/components/OfflineBanner";

const mockGetQueueStatus = jest.fn();
const mockSubscribe = jest.fn();
const mockReachability = jest.fn();
const mockPush = jest.fn();
const mockStopReachabilityMonitor = jest.fn();
const mockProcessQueue = jest.fn();
type QueueBreakdown = { pending: number; processing: number; failed: number; outstanding: number };
let mockQueueListener: ((notification: {
  ownerId: string;
  count: number;
  breakdown?: QueueBreakdown;
}) => void) | null = null;
let mockAuthState = {
  isAuthenticated: true,
  isHydrating: false,
  user: { id: "owner-1", email: "owner-1@example.com" },
};

jest.mock("@/utils/syncManager", () => ({
  syncManager: {
    getQueueStatus: (ownerId: string) => mockGetQueueStatus(ownerId),
    watchReachability: () => mockStopReachabilityMonitor,
    processQueue: (ownerId: string) => mockProcessQueue(ownerId),
    subscribe: (listener: (notification: {
      ownerId: string;
      count: number;
      breakdown?: QueueBreakdown;
    }) => void) => {
      mockQueueListener = listener;
      mockSubscribe(listener);
      return jest.fn();
    },
  },
}));

jest.mock("@/utils/reachability", () => ({
  checkBackendReachability: (force: boolean) => mockReachability(force),
}));

jest.mock("@/context/AuthContext", () => ({
  useAuth: () => mockAuthState,
}));

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => "/(tabs)/home",
}));

jest.mock("@expo/vector-icons", () => ({
  Ionicons: "Ionicons",
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

describe("OfflineBanner queue ownership", () => {
  const appStateListeners: ((state: "active" | "background" | "inactive") => void)[] = [];

  beforeEach(() => {
    mockGetQueueStatus.mockReset();
    mockSubscribe.mockReset();
    mockReachability.mockReset();
    mockPush.mockReset();
    mockStopReachabilityMonitor.mockReset();
    mockProcessQueue.mockReset();
    mockProcessQueue.mockResolvedValue(undefined);
    mockQueueListener = null;
    mockAuthState = {
      isAuthenticated: true,
      isHydrating: false,
      user: { id: "owner-1", email: "owner-1@example.com" },
    };
    appStateListeners.length = 0;
    mockReachability.mockResolvedValue(true);
    jest.spyOn(AppState, "addEventListener").mockImplementation((_, listener) => {
      appStateListeners.push(listener as (state: "active" | "background" | "inactive") => void);
      return { remove: jest.fn() };
    });
    jest.spyOn(Animated, "timing").mockReturnValue({ start: jest.fn() } as never);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("never renders account A's queue after switching to account B", async () => {
    let resolveStaleOwnerAStatus!: (status: QueueBreakdown) => void;
    const staleOwnerAStatus = new Promise<QueueBreakdown>((resolve) => {
      resolveStaleOwnerAStatus = resolve;
    });
    let ownerACalls = 0;
    mockGetQueueStatus.mockImplementation((ownerId: string) => {
      if (ownerId === "owner-1") {
        ownerACalls += 1;
        return ownerACalls === 1
          ? Promise.resolve({ pending: 3, processing: 0, failed: 0, outstanding: 3 })
          : staleOwnerAStatus;
      }
      return Promise.resolve({ pending: 0, processing: 0, failed: 0, outstanding: 0 });
    });

    const screen = render(<OfflineBanner />);
    const renderedText = () => JSON.stringify(screen.toJSON());
    await waitFor(() => {
      expect(renderedText()).toContain("3 uploads waiting");
    });
    expect(mockGetQueueStatus).toHaveBeenCalledWith("owner-1");

    act(() => {
      appStateListeners[0]?.("active");
    });
    await waitFor(() => {
      expect(mockGetQueueStatus).toHaveBeenCalledTimes(2);
    });

    mockAuthState = {
      isAuthenticated: true,
      isHydrating: false,
      user: { id: "owner-2", email: "owner-2@example.com" },
    };
    screen.rerender(<OfflineBanner />);

    expect(renderedText()).not.toContain("3 uploads waiting");
    await waitFor(() => {
      expect(mockGetQueueStatus).toHaveBeenCalledWith("owner-2");
    });

    const reachabilityCallsBeforeMismatchedEvent = mockReachability.mock.calls.length;
    await act(async () => {
      mockQueueListener?.({ ownerId: "owner-1", count: 9 });
      await Promise.resolve();
    });
    expect(mockReachability).toHaveBeenCalledTimes(reachabilityCallsBeforeMismatchedEvent);
    expect(renderedText()).not.toContain("9 uploads waiting");

    await act(async () => {
      resolveStaleOwnerAStatus({ pending: 7, processing: 0, failed: 0, outstanding: 7 });
      await staleOwnerAStatus;
    });
    expect(renderedText()).not.toContain("7 uploads waiting");
    expect(renderedText()).not.toContain("3 uploads waiting");
  });

  it("shows a storage failure instead of claiming the queue is empty", async () => {
    mockGetQueueStatus.mockRejectedValue(new Error("SQLite unavailable"));

    const screen = render(<OfflineBanner />);

    await waitFor(() => {
      expect(JSON.stringify(screen.toJSON())).toContain("Offline storage unavailable");
    });
  });

  it("triggers one owner-scoped run on mount and every app-active transition", async () => {
    mockGetQueueStatus.mockResolvedValue({
      pending: 0,
      processing: 0,
      failed: 0,
      outstanding: 0,
    });
    render(<OfflineBanner />);
    await waitFor(() => expect(mockProcessQueue).toHaveBeenCalledWith("owner-1"));
    expect(mockProcessQueue).toHaveBeenCalledTimes(1);

    act(() => {
      appStateListeners[0]?.("active");
    });
    await waitFor(() => expect(mockProcessQueue).toHaveBeenCalledTimes(2));
    expect(mockProcessQueue).toHaveBeenLastCalledWith("owner-1");
  });

  it("distinguishes terminal failures from uploads that are merely waiting", async () => {
    mockGetQueueStatus.mockResolvedValue({
      pending: 2,
      processing: 0,
      failed: 1,
      outstanding: 3,
    });
    const screen = render(<OfflineBanner />);
    await waitFor(() => {
      expect(JSON.stringify(screen.toJSON())).toContain("1 upload needs attention");
    });
  });
});
