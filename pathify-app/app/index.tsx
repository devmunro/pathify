import { useEffect } from "react";
import { useRouter } from "expo-router";
import { AuthLoadingScreen } from "@/components/AuthLoadingScreen";
import { useAuth } from "@/context/AuthContext";
import { useHike } from "@/context/HikeContext";

export default function Index() {
  const router = useRouter();
  const { isAuthenticated, isHydrating } = useAuth();
  const { isRecording, isLocked } = useHike();

  useEffect(() => {
    if (isHydrating) {
      return;
    }

    // small delay to ensure layout mounted
    const timer = setTimeout(() => {
      if (!isAuthenticated) {
        router.replace("/auth/signin");
        return;
      }

      router.replace(isRecording || isLocked ? "/(tabs)/map" : "/(tabs)/home");
    }, 50);

    return () => clearTimeout(timer);
  }, [isAuthenticated, isHydrating, isLocked, isRecording, router]);

  return (
    <AuthLoadingScreen label="Restoring your Pathify session..." />
  );
}
