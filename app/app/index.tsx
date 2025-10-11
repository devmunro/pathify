import React from "react";
import { View, Text, Pressable } from "react-native";
import { useRouter } from "expo-router";

export default function HomePage() {
  const router = useRouter();

  return (
    <View className="flex-1 justify-center items-center bg-white">
      <Text className="text-2xl font-bold mb-4">Welcome to Pathify</Text>
      <Pressable
        className="bg-blue-500 px-6 py-3 rounded"
        onPress={() => router.push("/Map")}
      >
        <Text className="text-white font-bold text-lg">Go to Map</Text>
      </Pressable>
    </View>
  );
}
