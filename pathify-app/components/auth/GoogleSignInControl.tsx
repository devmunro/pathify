import { ActivityIndicator, Pressable, StyleSheet, Text } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { THEME } from "@/constants/Theme";

export default function GoogleSignInControl({ disabled, prompting, onPress }: {
  disabled: boolean; prompting: boolean; onPress: () => void;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel="Continue with Google"
    disabled={disabled || prompting}
    style={({ pressed }) => [styles.button, (disabled || prompting || pressed) && styles.dim]}
    onPress={onPress}>
    {prompting ? <ActivityIndicator color={THEME.primary} /> : <Ionicons name="logo-google" size={20} color={THEME.primary} />}
    <Text style={styles.text}>Continue with Google</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  button: { width: "100%", minHeight: 50, borderRadius: 9, borderWidth: 1, borderColor: THEME.outline_variant, gap: 9,
    flexDirection: "row", alignItems: "center", justifyContent: "center" },
  text: { color: THEME.primary, fontFamily: THEME.fonts.title, fontSize: 15 },
  dim: { opacity: 0.65 },
});
