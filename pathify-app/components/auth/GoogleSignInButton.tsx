import GoogleSignInControl from "./GoogleSignInControl";
import type { GoogleButtonProps } from "./googleTypes";

export default function GoogleSignInButton({ onError }: GoogleButtonProps) {
  return <GoogleSignInControl disabled={false} prompting={false} onPress={() => onError("Google sign-in is not supported in this environment.")} />;
}
