import { useEffect } from "react";
import { useRouter } from "expo-router";
import { AuthLoadingScreen } from "@/components/AuthLoadingScreen";
import { useAuth } from "@/context/AuthContext";

export default function Index() {
  const router = useRouter();
  const { isAuthenticated, isHydrating } = useAuth();

  useEffect(() => {
    if (isHydrating) {
      return;
    }

    // small delay to ensure layout mounted
    const timer = setTimeout(() => {
      router.replace(isAuthenticated ? "/(tabs)/home" : "/auth/signin");
    }, 50);

    return () => clearTimeout(timer);
  }, [isAuthenticated, isHydrating, router]);

  return (
    <AuthLoadingScreen label="Restoring your Pathify session..." />
  );
}
