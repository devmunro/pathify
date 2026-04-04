import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";

import SettingsScreen from "@/app/(tabs)/settings";

const mockReplace = jest.fn();
const mockDismissAll = jest.fn();
const mockLogout = jest.fn();
const mockShowToast = jest.fn();
const mockGetQueueCount = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({
    replace: mockReplace,
    dismissAll: mockDismissAll,
  }),
  useFocusEffect: (callback: () => void) => callback(),
}));

jest.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    logout: mockLogout,
    user: { email: "walker@example.com" },
  }),
}));

jest.mock("@/components/ToastProvider", () => ({
  useToast: () => ({
    showToast: mockShowToast,
  }),
}));

jest.mock("@/utils/syncManager", () => ({
  syncManager: {
    getQueueCount: () => mockGetQueueCount(),
    processQueue: jest.fn(),
    clearQueue: jest.fn(),
  },
}));

jest.mock("react-native/Libraries/Linking/Linking", () => ({
  canOpenURL: jest.fn(async () => true),
  openURL: jest.fn(async () => undefined),
}));

describe("Settings logout flow", () => {
  beforeEach(() => {
    mockReplace.mockReset();
    mockDismissAll.mockReset();
    mockLogout.mockReset();
    mockShowToast.mockReset();
    mockGetQueueCount.mockReset();
    mockGetQueueCount.mockResolvedValue(0);
  });

  it("clears auth state and returns to the app root on logout", async () => {
    mockLogout.mockResolvedValue(undefined);

    const screen = render(<SettingsScreen />);

    await waitFor(() => {
      expect(screen.getByText("Log Out")).toBeTruthy();
    });

    fireEvent.press(screen.getByText("Log Out"));

    await waitFor(() => {
      expect(mockLogout).toHaveBeenCalled();
      expect(mockDismissAll).toHaveBeenCalled();
      expect(mockReplace).toHaveBeenCalledWith("/");
    });
  });

  it("shows an error toast when logout fails", async () => {
    mockLogout.mockRejectedValue(new Error("boom"));

    const screen = render(<SettingsScreen />);

    await waitFor(() => {
      expect(screen.getByText("Log Out")).toBeTruthy();
    });

    fireEvent.press(screen.getByText("Log Out"));

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith("Logout failed", "error");
    });
  });
});
