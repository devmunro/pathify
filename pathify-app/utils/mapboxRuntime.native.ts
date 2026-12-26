import Mapbox from "@rnmapbox/maps";
import { logger } from "./logger";

let initialized = false;

export function initializeMapboxRuntime(): void {
  if (initialized) return;
  initialized = true;

  Mapbox.setTelemetryEnabled(false);
  const accessToken = process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN || "";
  void Mapbox.setAccessToken(accessToken).catch(() => {
    logger.error("Mapbox access token initialization failed");
  });
}
