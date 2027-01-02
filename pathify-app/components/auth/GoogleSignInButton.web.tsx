import * as WebBrowser from "expo-web-browser";
import { makeRedirectUri } from "expo-auth-session";
import * as Google from "expo-auth-session/providers/google";
import { useEffect, useRef, useState } from "react";

import GoogleSignInControl from "./GoogleSignInControl";
import { googleClients, type GoogleButtonProps } from "./googleTypes";

if (typeof window !== "undefined") WebBrowser.maybeCompleteAuthSession();

export default function GoogleSignInButton({ nonce, challenge, disabled, onSuccess, onError, onRetry }: GoogleButtonProps) {
  const [request, response, promptAsync] = Google.useIdTokenAuthRequest({
    webClientId: googleClients.webClientId,
    redirectUri: makeRedirectUri({ path: "oauthredirect" }),
    scopes: ["openid", "profile", "email"], extraParams: { nonce: challenge },
  });
  const consumed = useRef<unknown>(null);
  const [prompting, setPrompting] = useState(false);

  useEffect(() => {
    if (!response || consumed.current === response) return;
    consumed.current = response;
    const idToken = response.type === "success" ? response.authentication?.idToken || response.params?.id_token : null;
    if (idToken) void onSuccess(idToken, nonce);
    else {
      if (response.type === "error" || response.type === "success") {
        onError("Google sign-in couldn't be completed. Please try again.");
      }
      onRetry();
    }
  }, [response, nonce, onSuccess, onError, onRetry]);

  return <GoogleSignInControl prompting={prompting} disabled={disabled || !request} onPress={() => {
    setPrompting(true);
    void promptAsync().catch(() => {
      onError("Couldn't open Google sign-in. Try again.");
      onRetry();
    }).finally(() => setPrompting(false));
  }} />;
}
