export type GoogleButtonProps = {
  nonce: string;
  challenge: string;
  disabled: boolean;
  onSuccess: (token: string, nonce: string) => Promise<void>;
  onError: (message: string) => void;
  onRetry: () => void;
};

const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
export const googleClients = { webClientId, iosClientId };

export function googleClientConfigured(platform: string): boolean {
  return Boolean(webClientId?.trim() && (platform !== "ios" || iosClientId?.trim()));
}
