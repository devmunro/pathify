import React from "react";
import { Pressable, Text } from "react-native";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import * as SecureStore from "expo-secure-store";

import { AuthProvider, useAuth } from "@/context/AuthContext";
import { persistSession, readStoredSession } from "@/utils/authStorage";
import { api, PathifyError } from "@/utils/api";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { terminateStoredAccountSession } from "@/utils/accountLogout";

const mockLocationRunning = jest.fn(async () => false);
const mockStopLocation = jest.fn(async () => undefined);

jest.mock("@/platform/location/backgroundLocation", () => ({
  backgroundLocation: {
    isBackgroundUpdatesRunning: () => mockLocationRunning(),
    stopBackgroundUpdates: () => mockStopLocation(),
  },
}));

const readText = (node: { props: { children: unknown } }) => String(node.props.children);

function Probe() {
  const { completeLogin, isAuthenticated, isHydrating, logout, updateUnitSystem, user } = useAuth();
  const [preferenceError, setPreferenceError] = React.useState("none");

  return (
    <>
      <Text testID="hydrating">{String(isHydrating)}</Text>
      <Text testID="authenticated">{String(isAuthenticated)}</Text>
      <Text testID="email">{user?.email ?? "none"}</Text>
      <Text testID="units">{user?.units ?? "metric"}</Text>
      <Text testID="preference-error">{preferenceError}</Text>
      <Pressable accessibilityLabel="Test logout" onPress={() => { void logout(); }} />
      <Pressable accessibilityLabel="Refresh test session" onPress={() => { void completeLogin(); }} />
      <Pressable
        accessibilityLabel="Choose imperial units"
        onPress={() => {
          void updateUnitSystem("imperial").catch((error: unknown) => {
            setPreferenceError(error instanceof PathifyError ? error.type : "unknown");
          });
        }}
      />
    </>
  );
}

describe("AuthContext", () => {
  beforeEach(() => {
    mockLocationRunning.mockReset().mockResolvedValue(false);
    mockStopLocation.mockReset().mockResolvedValue(undefined);
  });

  it("uses the platform logout boundary before clearing a stored session", async () => {
    await persistSession("token-123", {
      id: "u1",
      email: "walker@example.com",
    });

    await terminateStoredAccountSession("u1");

    expect(mockLocationRunning).toHaveBeenCalledTimes(1);
    await expect(SecureStore.getItemAsync("user_token")).resolves.toBeNull();
  });

  it("hydrates and validates a stored session", async () => {
    await persistSession("token-123", {
      id: "u1",
      email: "walker@example.com",
      name: "Walker",
    });

    jest.spyOn(api.auth, "validateSession").mockResolvedValue({
      id: "u1",
      email: "walker@example.com",
      name: "Walker",
    } as never);

    const screen = render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(readText(screen.getByTestId("hydrating"))).toBe("false");
      expect(readText(screen.getByTestId("authenticated"))).toBe("true");
      expect(readText(screen.getByTestId("email"))).toBe("walker@example.com");
    });
  });

  it("forces sign-out on invalid stored sessions", async () => {
    await persistSession("token-123", {
      id: "u1",
      email: "walker@example.com",
    });

    jest.spyOn(api.auth, "validateSession").mockRejectedValue(
      new PathifyError("Unauthorized", 401, "AUTH")
    );

    const screen = render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(readText(screen.getByTestId("hydrating"))).toBe("false");
      expect(readText(screen.getByTestId("authenticated"))).toBe("false");
      expect(readText(screen.getByTestId("email"))).toBe("none");
    });

    await expect(SecureStore.getItemAsync("user_token")).resolves.toBeNull();
    await expect(AsyncStorage.getItem("user_info")).resolves.toBeNull();
  });

  it("stops a running native location task before manual logout publishes signed-out state", async () => {
    await persistSession("token-123", {
      id: "u1",
      email: "walker@example.com",
    });
    jest.spyOn(api.auth, "validateSession").mockResolvedValue({
      id: "u1",
      email: "walker@example.com",
    } as never);
    mockLocationRunning
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);

    const screen = render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    await waitFor(() => {
      expect(readText(screen.getByTestId("authenticated"))).toBe("true");
    });

    fireEvent.press(screen.getByLabelText("Test logout"));

    await waitFor(() => {
      expect(readText(screen.getByTestId("authenticated"))).toBe("false");
    });
    expect(mockStopLocation).toHaveBeenCalledTimes(1);
    await expect(SecureStore.getItemAsync("user_token")).resolves.toBeNull();
  });

  it("awaits and persists an owner-fenced unit preference update", async () => {
    await persistSession("token-123", {
      id: "u1",
      email: "walker@example.com",
      units: "metric",
    });
    jest.spyOn(api.auth, "validateSession").mockResolvedValue({
      id: "u1",
      email: "walker@example.com",
      units: "metric",
    } as never);
    const updateSpy = jest.spyOn(api.users, "updateUnits").mockResolvedValue({
      id: "u1",
      email: "walker@example.com",
      units: "imperial",
    });
    const screen = render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(readText(screen.getByTestId("hydrating"))).toBe("false"));

    fireEvent.press(screen.getByLabelText("Choose imperial units"));

    await waitFor(() => expect(readText(screen.getByTestId("units"))).toBe("imperial"));
    expect(updateSpy).toHaveBeenCalledWith("imperial", "u1");
    await expect(readStoredSession()).resolves.toMatchObject({
      user: { id: "u1", units: "imperial" },
    });
  });

  it("rejects a late preference response after an account switch", async () => {
    await persistSession("token-u1", {
      id: "u1",
      email: "walker@example.com",
      units: "metric",
    });
    jest.spyOn(api.auth, "validateSession").mockResolvedValue({
      id: "u1",
      email: "walker@example.com",
      units: "metric",
    } as never);
    let resolveUpdate!: (user: { id: string; email: string; units: "imperial" }) => void;
    jest.spyOn(api.users, "updateUnits").mockImplementation(() => new Promise((resolve) => {
      resolveUpdate = resolve;
    }));
    const screen = render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(readText(screen.getByTestId("hydrating"))).toBe("false"));

    fireEvent.press(screen.getByLabelText("Choose imperial units"));
    await persistSession("token-u2", {
      id: "u2",
      email: "other@example.com",
      units: "metric",
    });
    fireEvent.press(screen.getByLabelText("Refresh test session"));
    await waitFor(() => expect(readText(screen.getByTestId("email"))).toBe("other@example.com"));
    resolveUpdate({ id: "u1", email: "walker@example.com", units: "imperial" });

    await waitFor(() => expect(readText(screen.getByTestId("preference-error"))).toBe("ACCOUNT_CHANGED"));
    expect(readText(screen.getByTestId("email"))).toBe("other@example.com");
    expect(readText(screen.getByTestId("units"))).toBe("metric");
    await expect(readStoredSession()).resolves.toMatchObject({
      user: { id: "u2", units: "metric" },
    });
  });
});
