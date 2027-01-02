import { useEffect, useState } from "react";
import { Slot, usePathname } from "expo-router";
import { View, StyleSheet, Platform } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { 
  useFonts,
  Epilogue_400Regular,
  Epilogue_700Bold,
  Epilogue_800ExtraBold 
} from "@expo-google-fonts/epilogue";
import { 
  WorkSans_400Regular, 
  WorkSans_600SemiBold 
} from "@expo-google-fonts/work-sans";
import { ToastProvider } from "../components/ToastProvider";
import { AuthProvider } from "../context/AuthContext";
import { UnitPreferencesProvider } from "../context/UnitPreferencesContext";
import { HikeProvider } from "../context/HikeContext";
import { OfflineBanner } from "../components/OfflineBanner";
import { THEME } from "../constants/Theme";
import { initializeMapboxRuntime } from "../utils/mapboxRuntime";

initializeMapboxRuntime();

// Keep the splash screen visible while we fetch resources
if (Platform.OS !== "web") void SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const pathname = usePathname();
  const [loaded, error] = useFonts({
    Epilogue_400Regular,
    Epilogue_700Bold,
    Epilogue_800ExtraBold,
    WorkSans_400Regular,
    WorkSans_600SemiBold,
  });

  const [fontTimeout, setFontTimeout] = useState(false);
  useEffect(() => {
    if (loaded || error || Platform.OS === "web") return;
    const timer = setTimeout(() => setFontTimeout(true), 4000);
    return () => clearTimeout(timer);
  }, [loaded, error]);

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(THEME.surface);
  }, []);

  if (!loaded && !error && !fontTimeout && Platform.OS !== "web") {
    return null;
  }

  return (
    <SafeAreaProvider>
      <View style={styles.appShell} onLayout={() => {
        if (Platform.OS !== "web") void SplashScreen.hideAsync().catch(() => {});
      }}>
        <StatusBar style="dark" backgroundColor={THEME.surface} />
        {pathname === "/" ? <Slot /> : <AuthProvider>
          <UnitPreferencesProvider>
            <HikeProvider>
              <ToastProvider>
                {Platform.OS !== "web" && <OfflineBanner />}
                <Slot />
              </ToastProvider>
            </HikeProvider>
          </UnitPreferencesProvider>
        </AuthProvider>}
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  appShell: {
    flex: 1,
    backgroundColor: THEME.surface,
  },
});
