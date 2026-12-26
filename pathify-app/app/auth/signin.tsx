import Constants from "expo-constants";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useState } from "react";
import { makeRedirectUri } from "expo-auth-session";
import * as Google from "expo-auth-session/providers/google";
import { 
  View, 
  Text, 
  Pressable, 
  Alert, 
  StyleSheet,
  Platform
} from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api } from "../../utils/api";
import { AuthLoadingScreen } from "@/components/AuthLoadingScreen";
import { THEME } from "@/constants/Theme";
import { useAuth } from "@/context/AuthContext";
import { logger } from "@/utils/logger";

WebBrowser.maybeCompleteAuthSession();

const ANDROID_PACKAGE_NAME = "com.highforce.pathify";
const ANDROID_REDIRECT_URI = `${ANDROID_PACKAGE_NAME}:/oauthredirect`;

/**
 * Main authentication screen for Pathify.
 * Currently supports a development-only one-tap login for rapid testing.
 */
export default function LoginScreen() {
  const router = useRouter();
  const { completeLogin, isAuthenticated, isHydrating } = useAuth();
  const [loading, setLoading] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState("Preparing your trailhead...");
  const [loginError, setLoginError] = useState("");
  const devLoginEnabled = __DEV__ && process.env.EXPO_PUBLIC_ENABLE_DEV_LOGIN === "true";
  const isExpoGo = Constants.executionEnvironment === "storeClient";
  const redirectUri =
    Platform.OS === "android"
      ? ANDROID_REDIRECT_URI
      : makeRedirectUri({ scheme: "pathify", path: "oauthredirect" });

  // The API verifies a Google ID token. Keep Expo's native code exchange.
  const [request, response, promptAsync] = Google.useIdTokenAuthRequest({
    androidClientId: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID,
    webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
    redirectUri,
    scopes: ["openid", "profile", "email"],
  });

  useEffect(() => {
    const finishGoogleLogin = async (idToken: string) => {
      try {
        setLoadingLabel("Finishing your Google sign-in...");
        setLoading(true);
        await api.auth.loginWithGoogle(idToken);
        await completeLogin();
        setLoadingLabel("Opening your routes...");
        router.replace("/(tabs)/home");
      } catch {
        setLoginError("Pathify couldn't finish signing you in. Check your connection and try again.");
      } finally {
        setLoading(false);
      }
    };

    if (request) {
      logger.debug("Google auth request prepared", {
        redirectUri: request.redirectUri,
        appScheme: "pathify",
        androidPackageName: ANDROID_PACKAGE_NAME,
        executionEnvironment: Constants.executionEnvironment,
      });
    }
    if (response?.type === "success") {
      const idToken =
        response.authentication?.idToken ||
        response.params?.id_token;

      if (idToken) {
        void finishGoogleLogin(idToken);
      } else {
        logger.warn("Google auth succeeded without returning an ID token");
        Alert.alert(
          "Google Login Error",
          "Google did not return an ID token. Please try again."
        );
      }
    }
    if (response?.type === "error") {
      const details =
        response.error?.description ||
        response.params?.error_description ||
        response.error?.message ||
        response.params?.error ||
        "Google rejected the request.";

      logger.warn("Google auth returned an error response");
      Alert.alert("Google Login Error", details);
    }
  }, [completeLogin, request, response, router]);

  useEffect(() => {
    if (!isHydrating && isAuthenticated && !loading) {
      router.replace("/(tabs)/home");
    }
  }, [isAuthenticated, isHydrating, loading, router]);

  const handleGooglePress = async () => {
    setLoginError("");
    if (Platform.OS === "android" && isExpoGo) {
      Alert.alert(
        "Use a development build for Google sign-in",
        "Expo Go cannot reliably claim the Android OAuth callback for this app. Install a dev build or release build so Google can return to the Pathify sign-in route."
      );
      return;
    }

    setLoadingLabel("Connecting to Google...");
    await promptAsync();
  };

  const handleDevLogin = async () => {
    try {
      setLoadingLabel("Launching dev session...");
      setLoading(true);
      await api.auth.loginDev("tester@pathify.com");
      await completeLogin();
      setLoadingLabel("Opening your routes...");
      router.replace("/(tabs)/home");
    } catch (e: any) {
      const url = process.env.EXPO_PUBLIC_API_URL || (__DEV__ ? "http://10.0.2.2:8000" : "missing");
      Alert.alert("Dev Login Error", `${e.message}\n\nApp is hitting: ${url}`);
    } finally {
      setLoading(false);
    }
  };

  if (loading || isHydrating) {
    return (
      <AuthLoadingScreen
        label={isHydrating ? "Restoring your Pathify session..." : loadingLabel}
      />
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.row}>
          <Ionicons name="trail-sign" size={38} color={THEME.primary} />
          <Text style={styles.logo}>pathify</Text>
        </View>
        <Text style={styles.tagline}>Explore the outdoors</Text>
      </View>

      <View style={styles.heroCard}>
        <Text style={styles.heroEyebrow}>Welcome back</Text>
        <Text style={styles.heroTitle}>Pick up where the trail left off.</Text>
        <Text style={styles.heroCopy}>
          Sign in with Google to sync saved hikes, activity, and your next route across devices.
        </Text>
      </View>

      <Pressable
        onPress={() => {
          void handleGooglePress();
        }}
        disabled={!request || loading}
        style={({ pressed }) => [
          styles.googleButton,
          { opacity: (pressed || !request) ? 0.8 : 1 }
        ]}
      >
        <View style={styles.row}>
          <Ionicons name="logo-google" size={20} color={THEME.on_primary} />
          <Text style={styles.googleButtonText}>
            Continue with Google
          </Text>
        </View>
      </Pressable>

      {loginError ? <Text accessibilityRole="alert" style={styles.heroCopy}>{loginError}</Text> : null}
      {devLoginEnabled ? (
        <Pressable
          onPress={() => {
            void handleDevLogin();
          }}
          style={({ pressed }) => [
            styles.devButton,
            { opacity: pressed ? 0.8 : 1 },
          ]}
        >
          <View style={styles.row}>
            <Ionicons name="flash-outline" size={18} color={THEME.secondary} />
            <Text style={styles.devButtonText}>Continue with Dev Access</Text>
          </View>
        </Pressable>
      ) : null}

      <Text style={styles.footnote}>
        By continuing, you use your Google account for secure access to Pathify.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: THEME.surface,
    paddingHorizontal: 24,
  },
  header: {
    marginBottom: 40,
    alignItems: "center",
    alignSelf: "stretch",
  },
  logo: {
    fontFamily: THEME.fonts.display,
    fontSize: 48,
    color: THEME.primary,
    letterSpacing: -2,
    textTransform: "lowercase",
  },
  tagline: {
    fontFamily: THEME.fonts.body,
    fontSize: 16,
    color: THEME.text_dim,
    marginTop: 8,
  },
  heroCard: {
    width: "100%",
    backgroundColor: THEME.surface_container_low,
    borderRadius: 18,
    paddingHorizontal: 24,
    paddingVertical: 26,
    marginBottom: 28,
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 10 },
    elevation: 2,
  },
  heroEyebrow: {
    color: THEME.secondary,
    fontFamily: THEME.fonts.title,
    fontSize: 13,
    textTransform: "uppercase",
    letterSpacing: 1.2,
  },
  heroTitle: {
    color: THEME.on_surface,
    fontFamily: THEME.fonts.display,
    fontSize: 32,
    lineHeight: 36,
    letterSpacing: -1.2,
    marginTop: 12,
  },
  heroCopy: {
    color: THEME.text_dim,
    fontFamily: THEME.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    marginTop: 14,
  },
  googleButton: {
    backgroundColor: THEME.primary,
    borderRadius: THEME.radius.md,
    paddingVertical: 16,
    width: "100%",
    alignItems: "center",
    marginBottom: 14,
  },
  googleButtonText: {
    color: THEME.on_primary,
    fontFamily: THEME.fonts.title,
    fontSize: 18,
    fontWeight: "700",
  },
  devButton: {
    width: "100%",
    alignItems: "center",
    paddingVertical: 16,
    backgroundColor: THEME.surface_container_high,
    borderRadius: THEME.radius.md,
  },
  devButtonText: {
    color: THEME.on_surface,
    fontFamily: THEME.fonts.title,
    fontSize: 17,
  },
  footnote: {
    color: THEME.text_dim,
    fontFamily: THEME.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 24,
    paddingHorizontal: 28,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
});
