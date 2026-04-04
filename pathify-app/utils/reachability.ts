import { logger } from "./logger";

const CHECK_TTL_MS = 15_000;
const TIMEOUT_MS = 4_000;
const FALLBACK_DEV_BASE = "http://10.0.2.2:8000";

let lastCheckedAt = 0;
let lastResult = true;
let inFlightCheck: Promise<boolean> | null = null;

const getHealthUrl = () => {
  const baseUrl = process.env.EXPO_PUBLIC_API_URL?.trim() || (__DEV__ ? FALLBACK_DEV_BASE : "");
  return baseUrl ? `${baseUrl}/healthz` : null;
};

export const checkBackendReachability = async (force = false): Promise<boolean> => {
  const now = Date.now();
  if (!force && now - lastCheckedAt < CHECK_TTL_MS) {
    return lastResult;
  }

  if (inFlightCheck) {
    return inFlightCheck;
  }

  const healthUrl = getHealthUrl();
  if (!healthUrl) {
    return true;
  }

  inFlightCheck = (async () => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);

    try {
      const response = await fetch(healthUrl, {
        method: "GET",
        signal: controller.signal,
      });
      lastResult = response.ok;
      return response.ok;
    } catch (error) {
      logger.debug("Backend reachability check failed", { healthUrl, error });
      lastResult = false;
      return false;
    } finally {
      clearTimeout(timeoutId);
      lastCheckedAt = Date.now();
      inFlightCheck = null;
    }
  })();

  return inFlightCheck;
};
