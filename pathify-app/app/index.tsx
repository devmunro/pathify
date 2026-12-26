import { useEffect } from "react";
import { Platform } from "react-native";
import { useRouter } from "expo-router";
import { AuthLoadingScreen } from "@/components/AuthLoadingScreen";
import { WebLanding } from "@/components/WebLanding";
import { useAuth } from "@/context/AuthContext";
import { useHike } from "@/context/HikeContext";

export default function Index() {
  return Platform.OS === "web" ? <WebLanding /> : <NativeIndex />;
}

function NativeIndex() {
  const router = useRouter();
  const { isAuthenticated, isHydrating } = useAuth();
  const { isRecorderHydrating, isRecording, isLocked, recoveredCompletionId } = useHike();

  useEffect(() => {
    if (isHydrating || isRecorderHydrating) return;
    if (!isAuthenticated) router.replace("/auth/signin");
    else if (isRecording || isLocked) router.replace("/(tabs)/map");
    else if (recoveredCompletionId) {
      router.replace({ pathname: "/hike/finish", params: { hikeId: recoveredCompletionId } });
    } else router.replace("/(tabs)/home");
  }, [isAuthenticated, isHydrating, isLocked, isRecorderHydrating, isRecording, recoveredCompletionId, router]);

  return (
    <AuthLoadingScreen
      title="Pathify"
      label={isHydrating ? "Restoring your session…" : isRecorderHydrating ? "Checking your last hike…" : "Opening Pathify…"}
    />
  );
}
