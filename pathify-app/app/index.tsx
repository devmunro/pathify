import { useEffect } from "react";
import { useRouter } from "expo-router";
import { View, ActivityIndicator, StyleSheet } from "react-native";
import { THEME } from "@/constants/Theme";

export default function Index() {
  const router = useRouter();

  useEffect(() => {
    // small delay to ensure layout mounted
    const timer = setTimeout(() => {
      router.replace("/auth/signin"); // go directly to Sign-In
    }, 50);

    return () => clearTimeout(timer);
  }, []);

  return (
    <View style={styles.container}>
      <ActivityIndicator size="large" color={THEME.primary} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: THEME.surface,
  },
});
