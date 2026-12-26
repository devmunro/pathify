import React from "react";
import { AppState, Platform } from "react-native";
import { PathifyError, api } from "@/utils/api";
import type { LiveSession } from "@/types/domain";

export function isShareId(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
}

export function useLiveViewer(shareId: string) {
  const [sending, setSending] = React.useState(false);
  const [feedback, setFeedback] = React.useState("");
  const [now, setNow] = React.useState(Date.now);
  const busy = React.useRef(false);
  const cheerFloor = React.useRef(0);
  const [closed, setClosed] = React.useState(false);
  const [liveSession, setLiveSession] = React.useState<LiveSession | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const loadSession = React.useCallback(async () => {
    if (busy.current || closed) return;
    busy.current = true;
    setNow(Date.now());
    try {
      const session = await api.hikes.getLiveShare(shareId);
      if (!session.is_live) {
        setLiveSession({ ...session, path: [], planned_route: [] });
        setClosed(true);
        setErrorMessage(null);
        return;
      }
      setLiveSession({ ...session, cheer_count: Math.max(cheerFloor.current, session.cheer_count) });
      setErrorMessage(null);
    } catch (error) {
      if (error instanceof PathifyError && [401, 403, 404, 410].includes(error.status ?? 0)) {
        setLiveSession(null);
        setClosed(true);
        setErrorMessage(error.status === 410 ? "Access to this link has ended." : "This link is unavailable.");
        return;
      }
      setErrorMessage("Connection lost. Retrying automatically…");
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, [shareId, closed]);

  React.useEffect(() => {
    if (closed) return;
    const refresh = () => {
      if (Platform.OS === "web" ? !document.hidden : AppState.currentState === "active") void loadSession();
    };
    refresh();
    const interval = setInterval(refresh, 8000);
    const subscription = Platform.OS === "web" ? null : AppState.addEventListener("change", refresh);
    if (Platform.OS === "web") document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(interval);
      subscription?.remove();
      if (Platform.OS === "web") document.removeEventListener("visibilitychange", refresh);
    };
  }, [closed, loadSession]);

  const handleCheer = async () => {
    if (sending || closed) return;
    setSending(true);
    setFeedback("");
    try {
      const response = await api.hikes.cheerLiveShare(shareId);
      cheerFloor.current = response.cheer_count;
      setLiveSession(session => session && { ...session, cheer_count: Math.max(session.cheer_count, response.cheer_count) });
      setFeedback("Cheer sent!");
    } catch (error) {
      setFeedback(error instanceof PathifyError && error.status === 429
        ? "Give it a moment before cheering again." : "Cheer could not be confirmed.");
      void loadSession();
    } finally {
      setSending(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await loadSession();
    } finally {
      setRefreshing(false);
    }
  };

  const timestamp = liveSession?.path.at(-1)?.timestamp;
  const fixTime = typeof timestamp === "number" ? timestamp : Date.parse(timestamp ?? "");
  const age = Math.floor((now - fixTime) / 1000);
  const status = closed ? "HIKE COMPLETE" : errorMessage ? "LAST KNOWN LOCATION" : !liveSession?.path.length ? "WAITING FOR GPS"
    : !Number.isFinite(age) || age < -10 ? "LOCATION TIME UNKNOWN"
    : age > 60 ? "LAST KNOWN LOCATION" : "LIVE HIKE";

  return { sending, feedback, liveSession, loading, refreshing, errorMessage, closed,
    handleRefresh, handleCheer, status, fixTime };
}
