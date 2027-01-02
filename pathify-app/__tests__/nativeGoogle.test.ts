import { requestNativeGoogleIdToken, type NativeGoogleSdk } from "@/components/auth/nativeGoogle";

function sdk(): jest.Mocked<NativeGoogleSdk> {
  return {
    configure: jest.fn(),
    checkPlayServices: jest.fn(async () => {}),
    presentExplicitSignIn: jest.fn(async () => ({ type: "success", data: { idToken: "test-id-token" } })),
    signOut: jest.fn(async () => {}),
  };
}
const options = {
  webClientId: "example-test.apps.googleusercontent.com", challenge: "test-challenge",
};

describe("Android/iOS Google credential manager bridge", () => {
  it("uses the Web client ID, explicit account picker and challenge without persistent provider tokens", async () => {
    const mock = sdk();
    await expect(requestNativeGoogleIdToken(mock, options)).resolves.toBe("test-id-token");
    expect(mock.configure).toHaveBeenCalledWith({
      webClientId: options.webClientId, iosClientId: undefined, nonce: options.challenge,
      offlineAccess: false, autoSelectOnSignIn: false,
    });
    expect(mock.checkPlayServices).toHaveBeenCalledTimes(1);
    expect(mock.presentExplicitSignIn).toHaveBeenCalledTimes(1);
    expect(mock.signOut).toHaveBeenCalledTimes(1);
  });

  it("does not treat cancelling the native account chooser as authentication", async () => {
    const mock = sdk();
    mock.presentExplicitSignIn.mockResolvedValue({ type: "cancelled", data: null });
    await expect(requestNativeGoogleIdToken(mock, options)).resolves.toBeNull();
    expect(mock.signOut).not.toHaveBeenCalled();
  });

  it("fails clearly without configured web client or Play services", async () => {
    const mock = sdk();
    await expect(requestNativeGoogleIdToken(mock, { ...options, webClientId: "" })).rejects.toThrow("not configured");
    expect(mock.configure).not.toHaveBeenCalled();
    mock.checkPlayServices.mockRejectedValue(new Error("unavailable"));
    await expect(requestNativeGoogleIdToken(mock, options)).rejects.toThrow("unavailable");
    expect(mock.presentExplicitSignIn).not.toHaveBeenCalled();
  });

  it("rejects an incomplete response and clears any provider session", async () => {
    const mock = sdk();
    mock.presentExplicitSignIn.mockResolvedValue({ type: "success", data: {} });
    await expect(requestNativeGoogleIdToken(mock, options)).rejects.toThrow("no ID token");
    expect(mock.signOut).toHaveBeenCalledTimes(1);
  });
});
