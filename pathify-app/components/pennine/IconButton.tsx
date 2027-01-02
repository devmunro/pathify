import { Pressable } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { color, styles } from "./uiStyles";
type Icon = keyof typeof Ionicons.glyphMap;
export function IconButton({
  icon,
  label,
  onPress,
  selected = false,
  disabled = false,
}: {
  icon: Icon;
  label: string;
  onPress: () => void;
  selected?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled }}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.iconButton,
        selected && styles.iconActive,
        disabled && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      <Ionicons
        name={icon}
        size={21}
        color={selected ? color.white : color.forest}
      />
    </Pressable>
  );
}
