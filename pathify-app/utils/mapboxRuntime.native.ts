import Mapbox from "@rnmapbox/maps";
import { logger } from "./logger";

let initialization: Promise<boolean> | undefined;

export function initializeMapboxRuntime(): Promise<boolean> {
  if (initialization) return initialization;
  initialization = (async () => {
    Mapbox.setTelemetryEnabled(false);
    const accessToken = process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN?.trim() || "";
    if (!accessToken) {
      logger.error("Mapbox access token is missing");
      return false;
    }
    try {
      await Mapbox.setAccessToken(accessToken);
      return true;
    } catch {
      logger.error("Mapbox access token initialization failed");
      return false;
    }
  })();
  return initialization;
}
