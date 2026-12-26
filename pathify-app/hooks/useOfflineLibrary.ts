import { useCallback, useEffect, useRef, useState } from "react";
import type { SavedHike } from "@/types/domain";
import { offlineMapProvider } from "@/utils/offlineMaps";
import { manageMaps, type Download, type MapAction } from "@/utils/offlineLibrary";

export function useOfflineLibrary(owner: string | undefined, focused: boolean) {
  const [snapshot, setSnapshot] = useState<{ owner: string; entries: Download[] }>();
  const [error, setError] = useState(false);
  const generation = useRef(0);
  const available = !!owner && offlineMapProvider.available;

  const update = useCallback(async (action: MapAction, route?: SavedHike) => {
    if (!owner || !available) return;
    const token = ++generation.current;
    try {
      const entries = await manageMaps(owner, action, route);
      if (generation.current === token) {
        setSnapshot({owner, entries});
        setError(false);
      }
    } catch {
      if (generation.current === token) setError(true);
    }
  }, [available, owner]);

  useEffect(() => {
    if (focused) void update("refresh");
    return () => { generation.current++; };
  }, [focused, update]);

  const entries = snapshot && snapshot.owner === owner ? snapshot.entries : [];
  useEffect(() => {
    if (!focused || !entries.some(x => x.state === "downloading")) return;
    const timer = setTimeout(() => void update("refresh"), 2500);
    return () => clearTimeout(timer);
  }, [entries, focused, update]);

  return { available, entries, update, error };
}
