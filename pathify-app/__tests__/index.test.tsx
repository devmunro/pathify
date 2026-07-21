import React from "react";
import { render } from "@testing-library/react-native";

import Index from "@/app/index";

const mockReplace = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ replace: mockReplace }),
}));

jest.mock("@/context/AuthContext", () => ({
  useAuth: jest.fn(),
}));

jest.mock("@/context/HikeContext", () => ({
  useHike: jest.fn(),
}));

describe("app index navigation", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockReplace.mockReset();
  });

  it("routes authenticated users to home", () => {
    const { useAuth } = jest.requireMock("@/context/AuthContext");
    const { useHike } = jest.requireMock("@/context/HikeContext");
    useAuth.mockReturnValue({ isAuthenticated: true, isHydrating: false });
    useHike.mockReturnValue({ isRecorderHydrating: false, isRecording: false, isLocked: false });

    render(<Index />);
    jest.runAllTimers();

    expect(mockReplace).toHaveBeenCalledWith("/(tabs)/home");
  });

  it("routes signed-out users to sign-in", () => {
    const { useAuth } = jest.requireMock("@/context/AuthContext");
    const { useHike } = jest.requireMock("@/context/HikeContext");
    useAuth.mockReturnValue({ isAuthenticated: false, isHydrating: false });
    useHike.mockReturnValue({ isRecorderHydrating: false, isRecording: false, isLocked: false });

    render(<Index />);
    jest.runAllTimers();

    expect(mockReplace).toHaveBeenCalledWith("/auth/signin");
  });

  it("routes active recordings back to the map", () => {
    const { useAuth } = jest.requireMock("@/context/AuthContext");
    const { useHike } = jest.requireMock("@/context/HikeContext");
    useAuth.mockReturnValue({ isAuthenticated: true, isHydrating: false });
    useHike.mockReturnValue({ isRecorderHydrating: false, isRecording: true, isLocked: false });

    render(<Index />);
    jest.runAllTimers();

    expect(mockReplace).toHaveBeenCalledWith("/(tabs)/map");
  });

  it("does not choose a destination before recorder reconciliation completes", () => {
    const { useAuth } = jest.requireMock("@/context/AuthContext");
    const { useHike } = jest.requireMock("@/context/HikeContext");
    useAuth.mockReturnValue({ isAuthenticated: true, isHydrating: false });
    useHike.mockReturnValue({ isRecorderHydrating: true, isRecording: false, isLocked: false });

    render(<Index />);
    jest.runAllTimers();

    expect(mockReplace).not.toHaveBeenCalled();
  });
});
