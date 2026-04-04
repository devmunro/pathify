import * as SecureStore from "expo-secure-store";

import { api, PathifyError } from "@/utils/api";

describe("api auth", () => {
  beforeEach(() => {
    global.fetch = jest.fn();
  });

  it("stores session data after successful Google login", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        access_token: "token-123",
        user: { id: "u1", email: "walker@example.com", name: "Walker" },
      }),
    });

    const result = await api.auth.loginWithGoogle("google-id-token");

    expect(result.access_token).toBe("token-123");
    await expect(SecureStore.getItemAsync("user_token")).resolves.toBe("token-123");
  });

  it("throws auth errors for unauthorized profile fetches", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => "Unauthorized",
    });

    await expect(api.users.me()).rejects.toMatchObject({
      type: "AUTH",
      status: 401,
    });
  });
});
