import { useState } from "react";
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

/**
 * Main authentication screen for Pathify.
 * Currently supports a development-only one-tap login for rapid testing.
 */
export default function LoginScreen() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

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

      <View style={styles.footer}>
        <Text style={styles.disabledText}>Google Login disabled for now</Text>
      </View>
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
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  footer: {
    marginTop: 32,
  },
  disabledText: {
    fontFamily: THEME.fonts.body,
    fontSize: 14,
    color: THEME.text_dim,
    fontStyle: "italic",
  },
});
