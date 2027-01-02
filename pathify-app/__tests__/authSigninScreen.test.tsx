import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import LoginScreen from "@/app/auth/signin";
import { api } from "@/utils/api";

const mockReplace = jest.fn();
const mockCompleteLogin = jest.fn(async () => {});
let mockAuthenticated = false;
let mockRecording = false;
let mockRecorderHydrating = false;

jest.mock("expo-router", () => ({ useRouter: () => ({ replace: mockReplace }) }));
jest.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ completeLogin: mockCompleteLogin, isAuthenticated: mockAuthenticated, isHydrating: false }),
}));
jest.mock("@/context/HikeContext", () => ({
  useHike: () => ({ isRecorderHydrating: mockRecorderHydrating, isRecording: mockRecording, isLocked: false, recoveredCompletionId: null }),
}));
jest.mock("expo-auth-session/providers/google", () => ({
  useIdTokenAuthRequest: () => { throw new Error("Google hook mounted without configured credentials"); },
}));
jest.mock("@/utils/api", () => ({
  api: { auth: {
    providers: jest.fn(),
    loginWithEmail: jest.fn(),
    registerWithEmail: jest.fn(),
    loginWithGoogle: jest.fn(),
    loginDev: jest.fn(),
  } },
  PathifyError: class extends Error {},
}));

describe("Pathify authentication UI", () => {
  beforeEach(() => {
    mockAuthenticated = false;
    mockRecording = false;
    mockRecorderHydrating = false;
    jest.clearAllMocks();
    (api.auth.providers as jest.Mock).mockResolvedValue({ email: true, registration: true, google: true, email_verification: false });
    (api.auth.loginWithEmail as jest.Mock).mockResolvedValue({ access_token: "test", user: { id: "u1" } });
    (api.auth.registerWithEmail as jest.Mock).mockResolvedValue({ status: "registration_complete", email_verified: false });
  });

  it("handles missing Google client configuration without crashing and signs in by email", async () => {
    const screen = render(<LoginScreen />);
    await screen.findByLabelText("Email");
    fireEvent.changeText(screen.getByLabelText("Email"), "walker@example.com");
    fireEvent.changeText(screen.getByLabelText("Password"), "secure-password");
    fireEvent.press(screen.getByLabelText("Sign in with email"));
    await waitFor(() => expect(api.auth.loginWithEmail).toHaveBeenCalledWith("walker@example.com", "secure-password"));
    await waitFor(() => expect(mockCompleteLogin).toHaveBeenCalled());
  });

  it("validates matching passwords and does not create a session as part of registration", async () => {
    const screen = render(<LoginScreen />);
    await screen.findByLabelText("Email");
    fireEvent.press(screen.getByText("Register"));
    fireEvent.changeText(screen.getByLabelText("Name"), "Trail Walker");
    fireEvent.changeText(screen.getByLabelText("Email"), "walker@example.com");
    fireEvent.changeText(screen.getByLabelText("Password"), "secure-password");
    fireEvent.changeText(screen.getByLabelText("Confirm password"), "wrong");
    fireEvent.press(screen.getByLabelText("Create account"));
    expect(screen.getByText("The passwords don't match.")).toBeTruthy();
    expect(api.auth.registerWithEmail).not.toHaveBeenCalled();
    fireEvent.changeText(screen.getByLabelText("Confirm password"), "secure-password");
    fireEvent.press(screen.getByLabelText("Create account"));
    await screen.findByText(/Registration request completed/);
    expect(api.auth.registerWithEmail).toHaveBeenCalledWith("Trail Walker", "walker@example.com", "secure-password");
    expect(mockCompleteLogin).not.toHaveBeenCalled();
  });

  it("clearly identifies the unconfigured email provider and leaves guest access", async () => {
    (api.auth.providers as jest.Mock).mockResolvedValue({ email: false, registration: false, google: true, email_verification: false });
    const screen = render(<LoginScreen />);
    await screen.findByText(/Email registration and sign-in are unavailable/);
    expect(screen.queryByLabelText("Sign in with email")).toBeNull();
    fireEvent.press(screen.getByLabelText("Back to Pennine Way"));
    expect(mockReplace).toHaveBeenCalledWith("/");
  });

  it("returns authenticated users to the Pennine Way", async () => {
    mockAuthenticated = true;
    render(<LoginScreen />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/"));
  });

  it("prioritises an existing active recording after auth, even with the new home route", async () => {
    mockAuthenticated = true;
    mockRecording = true;
    render(<LoginScreen />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/(tabs)/map"));
  });
});
