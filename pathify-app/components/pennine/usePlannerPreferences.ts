import { useEffect, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  defaultProgress,
  isPublicMapboxToken,
  parseProgress,
  type SessionProgress,
} from "./model";

const tokenKey = "pathify:pennine:mapbox-public-token:v1";
const configured = process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN?.trim() ?? "";
const defaultToken = isPublicMapboxToken(configured) ? configured : "";

export function usePlannerPreferences(owner: string | null) {
  const key =
    "pathify:pennine:progress:v1:" +
    (owner ? encodeURIComponent(owner) : "guest");
  const [state, setState] = useState<{
    key: string;
    progress: SessionProgress;
    dirty: boolean;
  } | null>(null);
  const writeQueue = useRef(Promise.resolve());
  const [token, setToken] = useState(defaultToken);
  const [storageError, setStorageError] = useState(false);

  useEffect(() => {
    let current = true;
    void AsyncStorage.getItem(key)
      .then((raw) => {
        if (current)
          setState({ key, progress: parseProgress(raw), dirty: false });
      })
      .catch(() => {
        if (current) {
          setStorageError(true);
          setState({ key, progress: defaultProgress, dirty: false });
        }
      });
    return () => {
      current = false;
    };
  }, [key]);

  useEffect(() => {
    let current = true;
    void AsyncStorage.getItem(tokenKey)
      .then((raw) => {
        if (current && raw && isPublicMapboxToken(raw)) setToken(raw.trim());
      })
      .catch(() => {
        if (current) setStorageError(true);
      });
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    if (state?.key !== key || !state.dirty) return;
    const payload = JSON.stringify(state.progress);
    writeQueue.current = writeQueue.current
      .then(() => AsyncStorage.setItem(key, payload))
      .catch(() => {
        setStorageError(true);
      });
  }, [state, key]);

  const progress = state?.key === key ? state.progress : defaultProgress;
  function updateProgress(update: (p: SessionProgress) => SessionProgress) {
    setState((s) =>
      s?.key === key ? { key, progress: update(s.progress), dirty: true } : s,
    );
  }
  async function saveToken(value: string) {
    const trimmed = value.trim();
    if (trimmed && !isPublicMapboxToken(trimmed))
      throw new Error(
        "Enter a public Mapbox token beginning with pk. Never use a secret token.",
      );
    if (trimmed) await AsyncStorage.setItem(tokenKey, trimmed);
    else await AsyncStorage.removeItem(tokenKey);
    setToken(trimmed || defaultToken);
  }
  return {
    progress,
    updateProgress,
    token,
    saveToken,
    loaded: state?.key === key,
    storageError,
  };
}
