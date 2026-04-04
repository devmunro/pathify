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

describe("app index navigation", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockReplace.mockReset();
  });

  it("routes authenticated users to home", () => {
    const { useAuth } = jest.requireMock("@/context/AuthContext");
    useAuth.mockReturnValue({ isAuthenticated: true, isHydrating: false });

    render(<Index />);
    jest.runAllTimers();

    expect(mockReplace).toHaveBeenCalledWith("/(tabs)/home");
  });

  it("routes signed-out users to sign-in", () => {
    const { useAuth } = jest.requireMock("@/context/AuthContext");
    useAuth.mockReturnValue({ isAuthenticated: false, isHydrating: false });

    render(<Index />);
    jest.runAllTimers();

    expect(mockReplace).toHaveBeenCalledWith("/auth/signin");
  });
});
