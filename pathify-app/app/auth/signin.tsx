import Constants from "expo-constants";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useState } from "react";
import { makeRedirectUri } from "expo-auth-session";
import * as Google from "expo-auth-session/providers/google";
import { 
  View, 
  Text, 
  Pressable, 
  TextInput, 
  Alert, 
  ActivityIndicator, 
  StyleSheet,
  KeyboardAvoidingView,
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
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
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
        setLoading(true);
        await api.auth.loginWithGoogle(idToken);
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

    await promptAsync();
  };

  const handleLogin = async () => {
    if (!email) {
      Alert.alert("Error", "Please enter an email to proceed.");
      return;
    }
    
    try {
      setLoading(true);
      await api.auth.loginDev(email);
      router.replace("/(tabs)/home");
    } catch (e: any) {
      const url = process.env.EXPO_PUBLIC_API_URL || "http://10.0.2.2:8000";
      Alert.alert("Login Error", `${e.message}\n\nApp is hitting: ${url}\n\nTip: Use 127.0.0.1 for iOS simulator, or your local IP for physical devices.`);
    } finally {
      setLoading(false);
    }
  };

  const handleEasyLogin = async () => {
    try {
      setLoading(true);
      await api.auth.loginDev("tester@pathify.com");
      router.replace("/(tabs)/home");
    } catch (e: any) {
      const url = process.env.EXPO_PUBLIC_API_URL || "http://10.0.2.2:8000";
      Alert.alert("Easy Login Error", `${e.message}\n\nApp is hitting: ${url}\n\nTip: Use 127.0.0.1 for iOS simulator, or your local IP for physical devices.`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView 
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={styles.container}
    >
      <View style={styles.header}>
        <Text style={styles.logo}>pathify</Text>
        <Text style={styles.tagline}>Explore the outdoors</Text>
      </View>

      {devLoginEnabled ? (
        <>
          <View style={styles.form}>
            <TextInput
              placeholder="Email (dummy)"
              value={email}
              onChangeText={setEmail}
              style={styles.input}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholderTextColor={THEME.text_dim}
            />
            <TextInput
              placeholder="Password (dummy)"
              value={password}
              onChangeText={setPassword}
              style={styles.input}
              secureTextEntry
              placeholderTextColor={THEME.text_dim}
            />
          </View>

          <Pressable
            onPress={handleLogin}
            disabled={loading}
            style={({ pressed }) => [
              styles.button,
              { backgroundColor: pressed ? THEME.primary_container : THEME.primary },
              loading && { opacity: 0.7 }
            ]}
          >
            {loading ? (
              <ActivityIndicator color={THEME.on_primary} />
            ) : (
              <Text style={styles.buttonText}>
                Login with Email
              </Text>
            )}
          </Pressable>
        </>
      ) : null}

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
          <Ionicons name="logo-google" size={20} color={THEME.primary} />
          <Text style={styles.googleButtonText}>
            Continue with Google
          </Text>
        </View>
      </Pressable>

      {devLoginEnabled ? (
        <Pressable
          onPress={handleEasyLogin}
          disabled={loading}
          style={({ pressed }) => [
            styles.easyLoginButton,
            { opacity: pressed ? 0.8 : 1 }
          ]}
        >
          <View style={styles.row}>
            <Ionicons name="flash" size={18} color="white" />
            <Text style={styles.easyLoginText}>
              One-Tap Dev Login
            </Text>
          </View>
        </Pressable>
      ) : null}
    </KeyboardAvoidingView>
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
    marginBottom: 48,
    alignItems: "center",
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
  form: {
    width: "100%",
    gap: 16,
  },
  input: {
    width: "100%",
    backgroundColor: THEME.surface_container_highest,
    borderRadius: THEME.radius.md,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontFamily: THEME.fonts.body,
    fontSize: 16,
    color: THEME.on_surface,
  },
  button: {
    borderRadius: THEME.radius.md,
    paddingVertical: 14,
    marginTop: 24,
    width: "100%",
    alignItems: "center",
  },
  buttonText: {
    color: THEME.on_primary,
    fontFamily: THEME.fonts.title,
    fontSize: 18,
    fontWeight: "700",
  },
  easyLoginButton: { 
    backgroundColor: THEME.secondary, 
    borderRadius: THEME.radius.md,
    paddingVertical: 14,
    marginTop: 16,
    width: "100%",
    alignItems: "center",
  },
  easyLoginText: {
    color: "white",
    fontFamily: THEME.fonts.title,
    fontSize: 18,
    fontWeight: "700",
  },
  googleButton: {
    backgroundColor: "white",
    borderRadius: THEME.radius.md,
    borderWidth: 1,
    borderColor: THEME.surface_container_highest,
    paddingVertical: 14,
    marginTop: 24,
    width: "100%",
    alignItems: "center",
  },
  googleButtonText: {
    color: THEME.on_surface,
    fontFamily: THEME.fonts.title,
    fontSize: 18,
    fontWeight: "700",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
});
