/**
 * Native Credential Manager bridge. A narrow injected interface keeps
 * deterministic tests independent from an Android/iOS native runtime.
 */
export type NativeCredentialResponse = { type: string; data: { idToken?: string } | null };
export interface NativeGoogleSdk {
  configure(options: {
    webClientId: string;
    iosClientId?: string;
    offlineAccess: false;
    autoSelectOnSignIn: false;
    nonce: string;
  }): void;
  checkPlayServices(): Promise<void>;
  presentExplicitSignIn(): Promise<NativeCredentialResponse>;
  signOut(): Promise<void>;
}

export async function requestNativeGoogleIdToken(
  sdk: NativeGoogleSdk,
  { webClientId, iosClientId, challenge }: {
    webClientId: string; iosClientId?: string; challenge: string;
  },
): Promise<string | null> {
  if (!webClientId?.trim() || !challenge) throw new Error("Native Google client is not configured");
  sdk.configure({ webClientId, iosClientId, nonce: challenge, offlineAccess: false, autoSelectOnSignIn: false });
  await sdk.checkPlayServices();
  // One explicit user-initiated account picker. Do not silently choose a
  // Google account, request additional scopes, or create a Google account.
  const result = await sdk.presentExplicitSignIn();
  if (result.type !== "success") return null;
  try {
    if (typeof result.data?.idToken !== "string" || !result.data.idToken) throw new Error("Google returned no ID token");
    return result.data.idToken;
  } finally {
    // The app uses its own Pathify JWT, not a persistent Google session.
    // Clear the SDK's local credential cache (no Google-account revocation).
    await sdk.signOut().catch(() => {});
  }
}
