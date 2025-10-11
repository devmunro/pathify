import { Slot } from "expo-router";
import "../styles/global.css";
import { View } from "react-native";

export default function Layout() {
  return (
    <View className="flex-1 bg-white">
      {/* Slot will render the nested route content */}
      <Slot />
    </View>
  );
}
