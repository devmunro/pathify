import React from "react";
import { Share } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

import SettingsScreen from "@/app/(tabs)/settings";

const mockReplace = jest.fn();
const mockLogout = jest.fn();
const mockShowToast = jest.fn();
const mockGetQueueStatus = jest.fn();
const mockGetFailures = jest.fn();
const mockRetryFailure = jest.fn();
const mockGetFailureExport = jest.fn();
const mockSetUnitSystem = jest.fn();
let mockUnitSystem: "metric" | "imperial" = "metric";

const mockProcessQueue = jest.fn();
let mockUser: { id: string; email: string } | null = {
  id: "owner-1",
  email: "walker@example.com",
};
let mockFocusEffectCallback: (() => void) | null = null;
jest.mock("expo-router", () => ({
  useRouter: () => ({
    replace: mockReplace,
  }),
  useFocusEffect: (callback: () => void) => {
    const ReactModule = jest.requireActual<typeof React>("react");
    mockFocusEffectCallback = callback;
    ReactModule.useEffect(() => callback(), [callback]);
  },
}));

jest.mock("@expo/vector-icons", () => ({
  Ionicons: "Ionicons",
}));

jest.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    logout: mockLogout,
    user: mockUser,
  }),
}));

jest.mock("@/context/UnitPreferencesContext", () => ({
  useUnitPreferences: () => ({
    ownerId: mockUser?.id ?? null,
    unitSystem: mockUnitSystem,
    setUnitSystem: mockSetUnitSystem,
  }),
}));

jest.mock("@/components/ToastProvider", () => ({
  useToast: () => ({
    showToast: mockShowToast,
  }),
}));

jest.mock("@/utils/syncManager", () => ({
  syncManager: {
    getQueueStatus: (ownerId: string) => mockGetQueueStatus(ownerId),
    getFailures: (ownerId: string) => mockGetFailures(ownerId),
    retryFailure: (ownerId: string, id: string) => mockRetryFailure(ownerId, id),
    getFailureExport: (ownerId: string, id: string) => mockGetFailureExport(ownerId, id),
    processQueue: (ownerId: string) => mockProcessQueue(ownerId),
  },
}));

jest.mock("react-native/Libraries/Linking/Linking", () => ({
  canOpenURL: jest.fn(async () => true),
  openURL: jest.fn(async () => undefined),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  }),
}));

describe("Settings logout flow", () => {
  beforeEach(() => {
    mockReplace.mockReset();
    mockLogout.mockReset();
    mockShowToast.mockReset();
    mockGetQueueStatus.mockReset();
    mockGetFailures.mockReset();
    mockRetryFailure.mockReset();
    mockGetFailureExport.mockReset();
    mockSetUnitSystem.mockReset().mockResolvedValue(undefined);
    mockUnitSystem = "metric";
    mockProcessQueue.mockReset();
    mockFocusEffectCallback = null;
    mockProcessQueue.mockResolvedValue({
      attempted: 0,
      synced: 0,
      remaining: 1,
      recovered: 0,
      status: "blocked",
      reason: "unsupported_command",
    });
    mockUser = {
      id: "owner-1",
      email: "walker@example.com",
    };
    mockGetQueueStatus.mockResolvedValue({
      pending: 0,
      processing: 0,
      failed: 0,
      outstanding: 0,
    });
    mockGetFailures.mockResolvedValue([]);
    mockRetryFailure.mockResolvedValue("retried");
    mockGetFailureExport.mockResolvedValue('{"format":"pathify-sync-failure-v1"}');
  });

  it("clears auth state and returns to the app root on logout", async () => {
    mockLogout.mockResolvedValue(undefined);

    const screen = render(<SettingsScreen />);

    const logoutButton = screen.getByText("Log Out");
    await act(async () => {
      fireEvent.press(logoutButton);
    });

    expect(mockLogout).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith("/");
  }, 15_000);

  it("shows an error toast when logout fails", async () => {
    mockLogout.mockRejectedValue(new Error("boom"));

    const screen = render(<SettingsScreen />);

    const logoutButton = screen.getByText("Log Out");
    await act(async () => {
      fireEvent.press(logoutButton);
    });

    expect(mockShowToast).toHaveBeenCalledWith("Logout failed", "error");
  }, 15_000);
  it("reports pending facts as stored without offering destructive clear", async () => {
    mockGetQueueStatus.mockResolvedValue({
      pending: 1,
      processing: 0,
      failed: 0,
      outstanding: 1,
    });
    const screen = render(<SettingsScreen />);
    const pending = await screen.findByText("Uploads Waiting");

    await act(async () => {
      fireEvent.press(pending);
    });

    await waitFor(() => {
      expect(mockProcessQueue).toHaveBeenCalledWith("owner-1");
      expect(mockShowToast).toHaveBeenCalledWith(
        "Items are safely stored; their upload protocol is not available yet.",
        "info"
      );
    });
    expect(screen.queryByLabelText("Clear pending sync queue")).toBeNull();
  }, 15_000);

  it("shows when durable outbox status is unavailable", async () => {
    mockGetQueueStatus.mockRejectedValueOnce(new Error("SQLite unavailable"));
    const screen = render(<SettingsScreen />);
    await screen.findByText("Offline storage unavailable");
    expect(screen.getByText("New offline changes cannot be saved safely.")).toBeTruthy();
  }, 15_000);
  it("does not render a prior account's pending count after an account switch", async () => {
    type QueueBreakdown = { pending: number; processing: number; failed: number; outstanding: number };
    let resolveStaleOwnerAStatus!: (status: QueueBreakdown) => void;
    const staleOwnerAStatus = new Promise<QueueBreakdown>((resolve) => {
      resolveStaleOwnerAStatus = resolve;
    });
    let ownerACalls = 0;
    mockGetQueueStatus.mockImplementation((ownerId: string) => {
      if (ownerId === "owner-1") {
        ownerACalls += 1;
        return ownerACalls === 1
          ? Promise.resolve({ pending: 2, processing: 0, failed: 0, outstanding: 2 })
          : staleOwnerAStatus;
      }
      return Promise.resolve({ pending: 0, processing: 0, failed: 0, outstanding: 0 });
    });

    const screen = render(<SettingsScreen />);
    await screen.findByText("Uploads Waiting");
    act(() => {
      mockFocusEffectCallback?.();
    });
    await waitFor(() => {
      expect(ownerACalls).toBeGreaterThanOrEqual(2);
      expect(mockGetQueueStatus).toHaveBeenCalledWith("owner-1");
    });

    mockUser = {
      id: "owner-2",
      email: "owner-2@example.com",
    };
    screen.rerender(<SettingsScreen />);

    expect(screen.queryByText("Uploads Waiting")).toBeNull();
    await waitFor(() => {
      expect(mockGetQueueStatus).toHaveBeenCalledWith("owner-2");
    });

    await act(async () => {
      resolveStaleOwnerAStatus({ pending: 8, processing: 0, failed: 0, outstanding: 8 });
      await staleOwnerAStatus;
    });
    expect(screen.queryByText("Uploads Waiting")).toBeNull();
    expect(screen.queryByText("8 pending, 0 in progress, 0 failed")).toBeNull();
  }, 15_000);

  it("shows a failed upload separately and lets the owner retry or export it", async () => {
    const failure = {
      id: "failure-1",
      commandKind: "recorder_hike_update",
      hikeId: "hike-1",
      attemptCount: 3,
      lastError: "permanent_http_status:422",
      createdAt: "2026-08-17T10:00:00.000Z",
      updatedAt: "2026-08-17T10:05:00.000Z",
      retryable: true,
    };
    mockGetQueueStatus.mockResolvedValue({
      pending: 0,
      processing: 0,
      failed: 1,
      outstanding: 1,
    });
    mockGetFailures.mockResolvedValue([failure]);
    const shareSpy = jest.spyOn(Share, "share").mockResolvedValue({ action: Share.sharedAction });

    const screen = render(<SettingsScreen />);
    await screen.findByText("Uploads Need Attention");
    expect(screen.getByText("0 pending, 0 in progress, 1 failed")).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByText("Retry"));
    });
    expect(mockRetryFailure).toHaveBeenCalledWith("owner-1", "failure-1");
    expect(mockShowToast).toHaveBeenCalledWith(
      "Upload queued for another safe attempt.",
      "success"
    );

    await act(async () => {
      fireEvent.press(screen.getByText("Export"));
    });
    expect(mockGetFailureExport).toHaveBeenCalledWith("owner-1", "failure-1");
    expect(shareSpy).toHaveBeenCalledWith(expect.objectContaining({
      message: '{"format":"pathify-sync-failure-v1"}',
    }));
  }, 15_000);

  it("exposes accessible unit choices and awaits the account update", async () => {
    const screen = render(<SettingsScreen />);
    const metric = screen.getByLabelText("Use metric units");
    const imperial = screen.getByLabelText("Use imperial units");
    expect(metric.props.accessibilityRole).toBe("radio");
    expect(metric.props.accessibilityState).toMatchObject({ selected: true, disabled: false });
    expect(imperial.props.accessibilityState).toMatchObject({ selected: false, disabled: false });

    await act(async () => {
      fireEvent.press(imperial);
    });

    expect(mockSetUnitSystem).toHaveBeenCalledWith("imperial");
    expect(mockShowToast).toHaveBeenCalledWith("Imperial units saved", "success");
    mockUnitSystem = "imperial";
    screen.rerender(<SettingsScreen />);
    expect(screen.getByLabelText("Use imperial units").props.accessibilityState).toMatchObject({
      selected: true,
      disabled: false,
    });
  });

  it("keeps the prior selection when the unit preference update fails", async () => {
    mockSetUnitSystem.mockRejectedValueOnce(new Error("offline"));
    const screen = render(<SettingsScreen />);

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Use imperial units"));
    });

    expect(screen.getByLabelText("Use metric units").props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(mockShowToast).toHaveBeenCalledWith(
      "Could not save unit preference. Your previous setting is unchanged.",
      "error"
    );
  });
});
