import { useEffect } from "react";
import { Slot } from "expo-router";
import { View, StyleSheet } from "react-native";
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
import { HikeProvider } from "../context/HikeContext";
import { OfflineBanner } from "../components/OfflineBanner";
import { THEME } from "../constants/Theme";

// Keep the splash screen visible while we fetch resources
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts({
    Epilogue_400Regular,
    Epilogue_700Bold,
    Epilogue_800ExtraBold,
    WorkSans_400Regular,
    WorkSans_600SemiBold,
  });

  useEffect(() => {
    if (loaded || error) {
      SplashScreen.hideAsync();
    }
  }, [loaded, error]);

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(THEME.surface);
  }, []);

  if (!loaded && !error) {
    return null;
  }

  return (
    <SafeAreaProvider>
      <View style={styles.appShell}>
        <StatusBar style="dark" backgroundColor={THEME.surface} />
        <AuthProvider>
          <HikeProvider>
            <ToastProvider>
              <OfflineBanner />
              <Slot />
            </ToastProvider>
          </HikeProvider>
        </AuthProvider>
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
