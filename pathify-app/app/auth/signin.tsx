import { useState } from "react";
import { View, Text, Pressable, TextInput, Alert, Image, ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api } from "../../utils/api";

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
    <View className="flex-1 justify-center items-center bg-white px-6">
      <View className="mb-10 items-center">
        <Text className="text-3xl font-bold text-green-700">Pathify</Text>
        <Text className="text-gray-500 mt-2">Explore the outdoors</Text>
      </View>

      <View className="w-full space-y-4">
        <TextInput
          placeholder="Email (dummy)"
          value={email}
          onChangeText={setEmail}
          className="w-full border border-gray-300 rounded-lg px-4 py-3 bg-gray-50"
          autoCapitalize="none"
          keyboardType="email-address"
        />
        <TextInput
          placeholder="Password (dummy)"
          value={password}
          onChangeText={setPassword}
          className="w-full border border-gray-300 rounded-lg px-4 py-3 bg-gray-50"
          secureTextEntry
        />
      </View>

      <Pressable
        onPress={handleLogin}
        disabled={loading}
        className="bg-green-600 rounded-lg px-4 py-3 mt-6 shadow-md w-full active:bg-green-700 disabled:bg-green-300"
      >
        {loading ? (
          <ActivityIndicator color="white" />
        ) : (
          <Text className="text-white font-bold text-center text-lg">
            Login with Email
          </Text>
        )}
      </Pressable>

      <Pressable
        onPress={handleEasyLogin}
        disabled={loading}
        style={{ backgroundColor: "#3498db" }}
        className="rounded-lg px-4 py-3 mt-4 shadow-md w-full active:opacity-80"
      >
        <View className="flex-row items-center justify-center gap-2">
          <Ionicons name="flash" size={18} color="white" />
          <Text className="text-white font-bold text-center text-lg">
            One-Tap Dev Login
          </Text>
        </View>
      </Pressable>

      <View className="mt-8">
        <Text className="text-gray-400 italic">Google Login disabled for now</Text>
      </View>
    </View>
  );
}
