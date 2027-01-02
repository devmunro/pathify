import React from "react";
import { render } from "@testing-library/react-native";

import Index from "@/app/legacy";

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
    useHike.mockReturnValue({
      isRecorderHydrating: false, isRecording: false, isLocked: false, recoveredCompletionId: null,
    });

    render(<Index />);
    jest.runAllTimers();

    expect(mockReplace).toHaveBeenCalledWith("/(tabs)/home");
  });

  it("routes signed-out users to sign-in", () => {
    const { useAuth } = jest.requireMock("@/context/AuthContext");
    const { useHike } = jest.requireMock("@/context/HikeContext");
    useAuth.mockReturnValue({ isAuthenticated: false, isHydrating: false });
    useHike.mockReturnValue({
      isRecorderHydrating: false, isRecording: false, isLocked: false, recoveredCompletionId: "private-hike",
    });

    render(<Index />);
    jest.runAllTimers();

    expect(mockReplace).toHaveBeenCalledWith("/auth/signin");
  });

  it("routes active recordings back to the map", () => {
    const { useAuth } = jest.requireMock("@/context/AuthContext");
    const { useHike } = jest.requireMock("@/context/HikeContext");
    useAuth.mockReturnValue({ isAuthenticated: true, isHydrating: false });
    useHike.mockReturnValue({
      isRecorderHydrating: false, isRecording: true, isLocked: false, recoveredCompletionId: "older-hike",
    });

    render(<Index />);
    jest.runAllTimers();

    expect(mockReplace).toHaveBeenCalledWith("/(tabs)/map");
  });

  it("prioritizes a locked recorder over an older pending completion", () => {
    const { useAuth } = jest.requireMock("@/context/AuthContext");
    const { useHike } = jest.requireMock("@/context/HikeContext");
    useAuth.mockReturnValue({ isAuthenticated: true, isHydrating: false });
    useHike.mockReturnValue({
      isRecorderHydrating: false, isRecording: false, isLocked: true, recoveredCompletionId: "older-hike",
    });

    render(<Index />);
    jest.runAllTimers();

    expect(mockReplace).toHaveBeenCalledWith("/(tabs)/map");
  });

  it("does not choose a destination before recorder reconciliation completes", () => {
    const { useAuth } = jest.requireMock("@/context/AuthContext");
    const { useHike } = jest.requireMock("@/context/HikeContext");
    useAuth.mockReturnValue({ isAuthenticated: true, isHydrating: false });
    useHike.mockReturnValue({
      isRecorderHydrating: true, isRecording: false, isLocked: false, recoveredCompletionId: "hike-1",
    });

    render(<Index />);
    jest.runAllTimers();

    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("routes a recovered completion by local hike ID after recorder reconciliation", () => {
    const { useAuth } = jest.requireMock("@/context/AuthContext");
    const { useHike } = jest.requireMock("@/context/HikeContext");
    useAuth.mockReturnValue({ isAuthenticated: true, isHydrating: false });
    useHike.mockReturnValue({
      isRecorderHydrating: false, isRecording: false, isLocked: false, recoveredCompletionId: "hike-1",
    });

    render(<Index />);
    jest.runAllTimers();

    expect(mockReplace).toHaveBeenCalledWith({
      pathname: "/hike/finish",
      params: { hikeId: "hike-1" },
    });
  });

  it("does not choose a destination while authentication is hydrating", () => {
    const { useAuth } = jest.requireMock("@/context/AuthContext");
    const { useHike } = jest.requireMock("@/context/HikeContext");
    useAuth.mockReturnValue({ isAuthenticated: true, isHydrating: true });
    useHike.mockReturnValue({
      isRecorderHydrating: false, isRecording: false, isLocked: false, recoveredCompletionId: "hike-1",
    });

    render(<Index />);
    jest.runAllTimers();

    expect(mockReplace).not.toHaveBeenCalled();
  });
});
