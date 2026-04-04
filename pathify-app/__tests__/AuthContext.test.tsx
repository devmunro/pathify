import React from "react";
import { Text } from "react-native";
import { render, waitFor } from "@testing-library/react-native";
import * as SecureStore from "expo-secure-store";

import { AuthProvider, useAuth } from "@/context/AuthContext";
import { persistSession } from "@/utils/authStorage";
import { api, PathifyError } from "@/utils/api";
import AsyncStorage from "@react-native-async-storage/async-storage";

const readText = (node: { props: { children: unknown } }) => String(node.props.children);

function Probe() {
  const { isAuthenticated, isHydrating, user } = useAuth();

  return (
    <>
      <Text testID="hydrating">{String(isHydrating)}</Text>
      <Text testID="authenticated">{String(isAuthenticated)}</Text>
      <Text testID="email">{user?.email ?? "none"}</Text>
    </>
  );
}

describe("AuthContext", () => {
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
});
