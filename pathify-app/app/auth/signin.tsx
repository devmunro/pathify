import * as Crypto from "expo-crypto";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { AuthLoadingScreen } from "@/components/AuthLoadingScreen";
import { THEME } from "@/constants/Theme";
import { useAuth } from "@/context/AuthContext";
import { useHike } from "@/context/HikeContext";
import { api, type AuthProviders, PathifyError } from "@/utils/api";
import GoogleSignInButton from "@/components/auth/GoogleSignInButton";
import { googleClientConfigured } from "@/components/auth/googleTypes";

const hasGoogleClient = () => googleClientConfigured(Platform.OS);

const EMPTY_PROVIDERS: AuthProviders = { email: false, registration: false, email_verification: false, google: false };

export default function LoginScreen() {
  const router = useRouter();
  const { completeLogin, isAuthenticated, isHydrating } = useAuth();
  const { isRecorderHydrating, isRecording, isLocked, recoveredCompletionId } = useHike();
  const [mode, setMode] = useState<"signin" | "register">("signin");
  const [providers, setProviders] = useState<AuthProviders>(EMPTY_PROVIDERS);
  const [checking, setChecking] = useState(true);
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [nonceData, setNonceData] = useState<{ nonce: string; challenge: string }>();
  const busy = useRef(false);
  const alive = useRef(true);
  const devLoginEnabled = __DEV__ && process.env.EXPO_PUBLIC_ENABLE_DEV_LOGIN === "true";

  const loadProviders = useCallback(async () => {
    setChecking(true);
    setError("");
    try {
      const available = await api.auth.providers();
      if (alive.current) setProviders(available);
    } catch (e) {
      if (!alive.current) return;
      if (e instanceof PathifyError && e.status === 404) {
        // Older deployed Pathify backends retain the original Google route.
        setProviders({ ...EMPTY_PROVIDERS, google: true });
      } else {
        setProviders(EMPTY_PROVIDERS);
        setError("Couldn't connect to Pathify authentication. Check your connection or backend configuration.");
      }
    } finally {
      if (alive.current) setChecking(false);
    }
  }, []);

  const refreshNonce = useCallback(async () => {
    setNonceData(undefined);
    try {
      const bytes = await Crypto.getRandomBytesAsync(32);
      const nonce = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
      const challenge = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce);
      if (alive.current) setNonceData({ nonce, challenge });
    } catch {
      if (alive.current) setError("Secure Google sign-in isn't available in this environment.");
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void loadProviders();
    if (hasGoogleClient()) void refreshNonce();
    return () => { alive.current = false; };
  }, [loadProviders, refreshNonce]);

  useEffect(() => {
    if (loading || isHydrating || !isAuthenticated || isRecorderHydrating) return;
    if (isRecording || isLocked) router.replace("/(tabs)/map");
    else if (recoveredCompletionId) router.replace({ pathname: "/hike/finish", params: { hikeId: recoveredCompletionId } });
    else router.replace("/");
  }, [isAuthenticated, isHydrating, loading, isRecorderHydrating, isRecording, isLocked, recoveredCompletionId, router]);

  const setFailure = useCallback((message: string) => { setError(message); setNotice(""); }, []);
  const perform = useCallback(async (work: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setError("");
    setNotice("");
    try { await work(); }
    catch (e: unknown) {
      if (alive.current) setError(e instanceof PathifyError ? e.message : "Sign-in couldn't be completed. Please try again.");
    } finally {
      busy.current = false;
      if (alive.current) setLoading(false);
    }
  }, []);

  const finishGoogle = useCallback((token: string, nonce: string) => perform(async () => {
    try {
      await api.auth.loginWithGoogle(token, nonce);
      await completeLogin();
    } finally {
      void refreshNonce();
    }
  }), [completeLogin, perform, refreshNonce]);

  const setFormMode = (next: "signin" | "register") => {
    setMode(next); setPassword(""); setConfirmPassword(""); setError(""); setNotice("");
  };
  const submit = () => {
    if (!providers.email) { setFailure("Email authentication isn't configured yet."); return; }
    if (mode === "register" && !providers.registration) { setFailure("Registration is not currently available."); return; }
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setFailure("Enter a valid email address."); return; }
    if (!password || (mode === "register" && password.length < 12)) {
      setFailure(mode === "register" ? "Use at least 12 characters for your password." : "Enter your password."); return;
    }
    if (password.length > 1024) { setFailure("Your password is too long."); return; }
    if (mode === "register" && (!name.trim() || name.trim().length > 120)) {
      setFailure("Enter your name (up to 120 characters)."); return;
    }
    if (mode === "register" && password !== confirmPassword) {
      setFailure("The passwords don't match."); return;
    }
    void perform(async () => {
      if (mode === "register") {
        await api.auth.registerWithEmail(name, email, password);
        setMode("signin");
        setPassword("");
        setConfirmPassword("");
        setNotice("Registration request completed. Sign in with your chosen email and password. If this address already has an account, use its original sign-in method.");
      } else {
        await api.auth.loginWithEmail(email, password);
        setPassword("");
        await completeLogin();
      }
    });
  };

  if (isHydrating || (isAuthenticated && isRecorderHydrating)) {
    return <AuthLoadingScreen label={isHydrating ? "Restoring your Pathify session…" : "Checking your last hike…"} />;
  }

  return <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" bounces={false}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back to Pennine Way" style={styles.back} onPress={() => router.replace("/")}>
        <Ionicons name="chevron-back" size={20} color={THEME.primary} /><Text style={styles.backText}>Pennine Way</Text>
      </Pressable>
      <View style={styles.brand}>
        <Ionicons name="trail-sign" size={31} color={THEME.primary} />
        <Text style={styles.logo}>pathify</Text>
      </View>
      <Text style={styles.eyebrow}>THE PENNINE WAY</Text>
      <Text style={styles.title}>{mode === "signin" ? "Your next adventure starts here." : "Create your trail account."}</Text>
      <Text style={styles.copy}>{mode === "signin" ? "Sign in to keep your trail progress, saved hikes and preferences together." : "Make every mile count with a personal Pathify account."}</Text>
      <View style={styles.card}>
        <View style={styles.tabs}>
          {(["signin", "register"] as const).map((item) => <Pressable key={item} accessibilityRole="tab"
            accessibilityState={{ selected: mode === item, disabled: loading || (item === "register" && !providers.registration) }}
            disabled={loading || (item === "register" && !providers.registration)} onPress={() => setFormMode(item)}
            style={[styles.tab, mode === item && styles.selectedTab, item === "register" && !providers.registration && styles.dim]}>
            <Text style={[styles.tabText, mode === item && styles.selectedTabText]}>{item === "signin" ? "Sign in" : "Register"}</Text>
          </Pressable>)}
        </View>
        {checking ? <View style={styles.status}><ActivityIndicator size="small" color={THEME.primary} /><Text style={styles.help}>Checking sign-in options…</Text></View> : null}
        {error ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
        {notice ? <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text> : null}
        {!checking && providers.google && hasGoogleClient() && nonceData ?
          <GoogleSignInButton key={nonceData.nonce} nonce={nonceData.nonce} challenge={nonceData.challenge}
            disabled={loading} onSuccess={finishGoogle} onError={setFailure} onRetry={refreshNonce} /> :
          !checking && <Text style={styles.help}>Google sign-in needs a configured Pathify OAuth client.</Text>}
        {providers.email ? <>
          <View style={styles.divider}><View style={styles.line} /><Text style={styles.help}>OR EMAIL</Text><View style={styles.line} /></View>
          {!providers.email_verification ? <Text style={styles.previewNotice}>Private preview: email addresses are not verified. Use a test account, not a shared or sensitive email.</Text> : null}
          {mode === "register" ? <><Text style={styles.label}>Name</Text><TextInput accessibilityLabel="Name" value={name} onChangeText={setName} autoComplete="name" maxLength={120} editable={!loading} placeholder="Your name" placeholderTextColor={THEME.text_dim} style={styles.input} /></> : null}
          <Text style={styles.label}>Email</Text>
          <TextInput accessibilityLabel="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" maxLength={254} editable={!loading} placeholder="name@example.com" placeholderTextColor={THEME.text_dim} style={styles.input} />
          <Text style={styles.label}>Password</Text>
          <View style={styles.passwordRow}>
            <TextInput accessibilityLabel="Password" value={password} onChangeText={setPassword} autoCapitalize="none" autoCorrect={false} autoComplete={mode === "register" ? "new-password" : "current-password"} secureTextEntry={!showPassword} maxLength={1024} editable={!loading} placeholder={mode === "register" ? "At least 12 characters" : "Your password"} placeholderTextColor={THEME.text_dim} style={[styles.input, styles.passwordInput]} />
            <Pressable accessibilityRole="button" accessibilityLabel={showPassword ? "Hide password" : "Show password"} onPress={() => setShowPassword(!showPassword)} style={styles.eye}><Ionicons name={showPassword ? "eye-off-outline" : "eye-outline"} size={22} color={THEME.primary} /></Pressable>
          </View>
          {mode === "register" ? <><Text style={styles.label}>Confirm password</Text><TextInput accessibilityLabel="Confirm password" value={confirmPassword} onChangeText={setConfirmPassword} secureTextEntry={!showPassword} maxLength={1024} autoComplete="new-password" editable={!loading} placeholder="Repeat your password" placeholderTextColor={THEME.text_dim} style={styles.input} /></> : null}
          <Pressable accessibilityRole="button" disabled={loading} accessibilityLabel={mode === "signin" ? "Sign in with email" : "Create account"}
            onPress={submit} style={({ pressed }) => [styles.primaryButton, (loading || pressed) && styles.dim]}>
            {loading ? <ActivityIndicator color={THEME.on_primary} /> : <Text style={styles.primaryText}>{mode === "signin" ? "Sign in with email" : "Create account"}</Text>}
          </Pressable>
          {mode === "register" ? <Text style={styles.help}>Passwords are stored only as salted hashes. Email verification and password recovery are not available in this private preview.</Text> : null}
        </> : !checking ? <>
          <Text style={styles.help}>Email registration and sign-in are unavailable until the Pathify authentication service is configured.</Text>
          <Pressable accessibilityRole="button" onPress={() => void loadProviders()} style={styles.retry}><Text style={styles.retryText}>Retry connection</Text></Pressable>
        </> : null}
        {devLoginEnabled ? <Pressable accessibilityRole="button" disabled={loading} onPress={() => void perform(async () => {
          await api.auth.loginDev("tester@pathify.com");
          await completeLogin();
        })} style={styles.retry}><Text style={styles.retryText}>Development access</Text></Pressable> : null}
        <Pressable accessibilityRole="button" onPress={() => router.replace("/")} disabled={loading} style={styles.guest}><Text style={styles.retryText}>Explore without signing in</Text></Pressable>
      </View>
      <Text style={styles.footer}>Your account is used to protect your saved routes and personal trail data.</Text>
    </ScrollView>
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.surface },
  content: { alignSelf: "center", width: "100%", maxWidth: 480, padding: 24, paddingTop: 42, paddingBottom: 36, gap: 12 },
  back: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 4, minHeight: 44 },
  backText: { color: THEME.primary, fontSize: 14, fontFamily: THEME.fonts.title },
  brand: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 10, marginBottom: 14 },
  logo: { color: THEME.primary, fontFamily: THEME.fonts.display, fontSize: 39, letterSpacing: -2 },
  eyebrow: { color: THEME.secondary, fontFamily: THEME.fonts.title, letterSpacing: 2, fontSize: 12 },
  title: { color: THEME.primary, fontFamily: THEME.fonts.display, fontSize: 30, lineHeight: 36, letterSpacing: -1.2 },
  copy: { color: THEME.text_dim, fontFamily: THEME.fonts.body, fontSize: 16, lineHeight: 24, marginBottom: 9 },
  card: { backgroundColor: THEME.surface_container_lowest, borderRadius: 19, padding: 20, gap: 11, borderWidth: 1, borderColor: THEME.outline_low },
  tabs: { flexDirection: "row", padding: 4, backgroundColor: THEME.surface_container_low, borderRadius: 9, gap: 4, marginBottom: 3 },
  tab: { minHeight: 45, flex: 1, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  selectedTab: { backgroundColor: THEME.primary, elevation: 1 },
  tabText: { color: THEME.text_dim, fontFamily: THEME.fonts.title, fontSize: 14 },
  selectedTabText: { color: THEME.on_primary },
  dim: { opacity: 0.65 },
  label: { color: THEME.on_surface, fontFamily: THEME.fonts.title, fontSize: 14 },
  input: { minHeight: 49, borderWidth: 1, borderColor: THEME.outline_variant, borderRadius: 9, paddingHorizontal: 12, fontSize: 16, color: THEME.on_surface, backgroundColor: THEME.surface_container_low },
  passwordRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  passwordInput: { flex: 1 }, eye: { height: 47, width: 47, alignItems: "center", justifyContent: "center" },
  primaryButton: { backgroundColor: THEME.primary, minHeight: 53, borderRadius: 9, alignItems: "center", justifyContent: "center", marginTop: 3 },
  primaryText: { color: THEME.on_primary, fontFamily: THEME.fonts.title, fontSize: 16 },
  divider: { flexDirection: "row", alignItems: "center", gap: 10, marginVertical: 3 }, line: { height: 1, flex: 1, backgroundColor: THEME.outline_variant },
  help: { fontFamily: THEME.fonts.body, color: THEME.text_dim, fontSize: 13, lineHeight: 19 },
  status: { flexDirection: "row", gap: 8, alignItems: "center" },
  previewNotice: { backgroundColor: THEME.surface_container_low, padding: 10, borderRadius: 8, color: THEME.primary, fontSize: 13, lineHeight: 19 },
  notice: { backgroundColor: THEME.primary_fixed, color: THEME.primary, fontSize: 14, lineHeight: 21, padding: 12, borderRadius: 8 },
  error: { color: THEME.hard_text, backgroundColor: THEME.hard, padding: 12, borderRadius: 8, fontSize: 14, lineHeight: 20 },
  retry: { alignSelf: "flex-start", paddingVertical: 8, minHeight: 44, justifyContent: "center" }, retryText: { color: THEME.primary, fontFamily: THEME.fonts.title, textDecorationLine: "underline", fontSize: 14 },
  guest: { alignSelf: "center", minHeight: 44, justifyContent: "center" },
  footer: { fontFamily: THEME.fonts.body, color: THEME.text_dim, lineHeight: 20, fontSize: 13, textAlign: "center", paddingHorizontal: 12 },
});
