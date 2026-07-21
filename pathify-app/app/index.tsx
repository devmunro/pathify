import { useEffect } from "react";
import { useRouter } from "expo-router";
import { AuthLoadingScreen } from "@/components/AuthLoadingScreen";
import { useAuth } from "@/context/AuthContext";
import { useHike } from "@/context/HikeContext";

export default function Index() {
  const router = useRouter();
  const { isAuthenticated, isHydrating } = useAuth();
  const { isRecorderHydrating, isRecording, isLocked, recoveredCompletionId } = useHike();

  useEffect(() => {
    if (isHydrating || isRecorderHydrating) {
      return;
    }

    // small delay to ensure layout mounted
    const timer = setTimeout(() => {
      if (!isAuthenticated) {
        router.replace("/auth/signin");
        return;
      }

      if (isRecording || isLocked) {
        router.replace("/(tabs)/map");
        return;
      }

      if (recoveredCompletionId) {
        router.replace({
          pathname: "/hike/finish",
          params: { hikeId: recoveredCompletionId },
        });
        return;
      }

      router.replace("/(tabs)/home");
    }, 50);

    return () => clearTimeout(timer);
  }, [isAuthenticated, isHydrating, isLocked, isRecorderHydrating, isRecording, recoveredCompletionId, router]);

  return (
    <AuthLoadingScreen label="Restoring your Pathify session..." />
  );
}
