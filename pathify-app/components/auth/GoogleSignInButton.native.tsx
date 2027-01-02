import Constants from "expo-constants";
import { useRef, useState } from "react";

import GoogleSignInControl from "./GoogleSignInControl";
import { googleClients, type GoogleButtonProps } from "./googleTypes";
import { requestNativeGoogleIdToken } from "./nativeGoogle";

export default function GoogleSignInButton({ nonce, challenge, disabled, onSuccess, onError, onRetry }: GoogleButtonProps) {
  const [prompting, setPrompting] = useState(false);
  const active = useRef(false);
  return <GoogleSignInControl prompting={prompting} disabled={disabled} onPress={async () => {
    if (active.current) return;
    if (Constants.executionEnvironment === "storeClient") {
      onError("Use a Pathify development or release build for Google sign-in, not Expo Go.");
      return;
    }
    active.current = true;
    setPrompting(true);
    try {
      // Native code is loaded only when this button is used in a native build.
      const { GoogleOneTapSignIn } = await import("react-native-nitro-google-signin");
      const idToken = await requestNativeGoogleIdToken(GoogleOneTapSignIn, {
        webClientId: googleClients.webClientId ?? "", iosClientId: googleClients.iosClientId, challenge,
      });
      if (idToken) await onSuccess(idToken, nonce);
      else onRetry();
    } catch {
      onError("Google sign-in is unavailable. Check Google Play services and your Pathify build, then try again.");
      onRetry();
    } finally {
      active.current = false;
      setPrompting(false);
    }
  }} />;
}
