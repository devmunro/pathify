import { Platform } from "react-native";
import { readStoredSession } from "./authStorage";
import { getApiBase } from "./api";

export async function exportAccount(owner: string, format: "json" | "gpx") {
  const session = await readStoredSession();
  if (!session.token || session.user?.id !== owner) throw new Error("Account changed");
  const headers = { Authorization: "Bearer " + session.token };
  const url = getApiBase() + "/users/me/export/" + format;
  const name = "Pathify." + format;
  if (Platform.OS === "web") {
    const response = await fetch(url, { headers, cache: "no-store", redirect: "error" });
    if (!response.ok) throw new Error("Export failed");
    const blob = await response.blob();
    if ((await readStoredSession()).user?.id !== owner) throw new Error("Account changed");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    return;
  }
  const files = await import("expo-file-system/legacy");
  const sharing = await import("expo-sharing");
  if (!files.cacheDirectory || !await sharing.isAvailableAsync()) throw new Error("File sharing unavailable");
  const target = files.cacheDirectory + Date.now() + "-" + name;
  try {
    const result = await files.downloadAsync(url, target, { headers });
    if (result.status !== 200 || (await readStoredSession()).user?.id !== owner) throw new Error("Export failed");
    await sharing.shareAsync(target, { mimeType: format === "json" ? "application/json" : "application/gpx+xml" });
  } finally {
    await files.deleteAsync(target, { idempotent: true });
  }
}
