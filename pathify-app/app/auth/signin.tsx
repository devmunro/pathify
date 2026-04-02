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
  ActivityIndicator, 
  StyleSheet,
  Platform
} from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api } from "../../utils/api";
import { THEME } from "@/constants/Theme";

WebBrowser.maybeCompleteAuthSession();

const ANDROID_PACKAGE_NAME = "com.highforce.pathify";
const ANDROID_REDIRECT_URI = `${ANDROID_PACKAGE_NAME}:/oauthredirect`;

/**
 * Main authentication screen for Pathify.
 * Currently supports a development-only one-tap login for rapid testing.
 */
export default function LoginScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState("Preparing your trailhead...");
  const devLoginEnabled = process.env.EXPO_PUBLIC_ENABLE_DEV_LOGIN === "true";
  const isExpoGo = Constants.executionEnvironment === "storeClient";
  const redirectUri =
    Platform.OS === "android"
      ? ANDROID_REDIRECT_URI
      : makeRedirectUri({ scheme: "pathify", path: "oauthredirect" });

  // Google Auth Request
  const [request, response, promptAsync] = Google.useAuthRequest({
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
        setLoadingLabel("Opening your routes...");
        router.replace("/(tabs)/home");
      } catch (e: any) {
        Alert.alert("Google Login Error", e.message || "Failed to authenticate.");
      } finally {
        setLoading(false);
      }
    };

    if (request) {
      console.log(`[AUTH] Redirect URI: ${request.redirectUri}`);
      console.log(`[AUTH] Auth URL: ${request.url}`);
      console.log(`[AUTH] App scheme: pathify`);
      console.log(`[AUTH] Android package: ${ANDROID_PACKAGE_NAME}`);
      console.log(`[AUTH] Expo execution environment: ${Constants.executionEnvironment}`);
      console.log(`[AUTH] For Android native OAuth, ensure the Android Client ID uses package ${ANDROID_PACKAGE_NAME} and the correct SHA-1 fingerprint.`);
    }
    if (response?.type === "success") {
      const idToken =
        response.authentication?.idToken ||
        response.params?.id_token;

      if (idToken) {
        void finishGoogleLogin(idToken);
      } else {
        console.log("[AUTH] Google success response missing id_token:", response);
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

      console.log("[AUTH] Google auth error response:", response);
      Alert.alert("Google Login Error", details);
    }
  }, [response, request, router]);

  const handleGooglePress = async () => {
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
      setLoadingLabel("Opening your routes...");
      router.replace("/(tabs)/home");
    } catch (e: any) {
      const url = process.env.EXPO_PUBLIC_API_URL || "http://10.0.2.2:8000";
      Alert.alert("Dev Login Error", `${e.message}\n\nApp is hitting: ${url}`);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.loadingScreen}>
        <View style={styles.loadingOrbPrimary} />
        <View style={styles.loadingOrbSecondary} />
        <View style={styles.loadingCard}>
          <View style={styles.loadingBadge}>
            <Ionicons name="trail-sign-outline" size={18} color={THEME.primary_fixed} />
            <Text style={styles.loadingBadgeText}>Pathify Access</Text>
          </View>
          <Text style={styles.loadingTitle}>Heading back to the trail</Text>
          <Text style={styles.loadingCopy}>{loadingLabel}</Text>
          <View style={styles.loadingMeterTrack}>
            <View style={styles.loadingMeterFill} />
          </View>
          <View style={styles.loadingFooter}>
            <ActivityIndicator size="small" color={THEME.primary_fixed} />
            <Text style={styles.loadingHint}>Securing your profile and syncing your next adventure.</Text>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.logo}>pathify</Text>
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
  loadingScreen: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: THEME.surface,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    zIndex: 20,
  },
  loadingOrbPrimary: {
    position: "absolute",
    top: "18%",
    right: -32,
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: THEME.primary_fixed,
    opacity: 0.45,
  },
  loadingOrbSecondary: {
    position: "absolute",
    bottom: "14%",
    left: -48,
    width: 210,
    height: 210,
    borderRadius: 105,
    backgroundColor: THEME.secondary_fixed,
    opacity: 0.65,
  },
  loadingCard: {
    width: "100%",
    maxWidth: 360,
    backgroundColor: THEME.primary,
    borderRadius: 18,
    paddingHorizontal: 24,
    paddingVertical: 28,
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 8,
  },
  loadingBadge: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: THEME.primary_container,
    borderRadius: THEME.radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 20,
  },
  loadingBadgeText: {
    color: THEME.primary_fixed,
    fontFamily: THEME.fonts.title,
    fontSize: 13,
  },
  loadingTitle: {
    color: THEME.on_primary,
    fontFamily: THEME.fonts.display,
    fontSize: 30,
    lineHeight: 34,
    letterSpacing: -1,
  },
  loadingCopy: {
    color: "rgba(251, 249, 241, 0.82)",
    fontFamily: THEME.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    marginTop: 12,
  },
  loadingMeterTrack: {
    width: "100%",
    height: 10,
    borderRadius: THEME.radius.md,
    backgroundColor: "rgba(251, 249, 241, 0.14)",
    marginTop: 24,
    overflow: "hidden",
  },
  loadingMeterFill: {
    width: "72%",
    height: "100%",
    borderRadius: THEME.radius.md,
    backgroundColor: THEME.primary_fixed,
  },
  loadingFooter: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 18,
  },
  loadingHint: {
    flex: 1,
    color: "rgba(251, 249, 241, 0.72)",
    fontFamily: THEME.fonts.body,
    fontSize: 13,
    lineHeight: 18,
  },
  header: {
    marginBottom: 40,
    alignItems: "center",
    alignSelf: "stretch",
    paddingLeft: 32,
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
