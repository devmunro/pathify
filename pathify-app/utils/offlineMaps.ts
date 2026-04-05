import MapboxGL from "@rnmapbox/maps";
import { logger } from "./logger";

/**
 * Utility for managing offline map regions using Mapbox.
 */
export const offlineManager = {
  /**
   * Downloads a region for offline use.
   * @param name Unique name for the region.
   * @param sw South-West coordinates [lng, lat].
   * @param ne North-East coordinates [lng, lat].
   * @param styleURL Mapbox style URL.
   * @param minZoom Minimum zoom level.
   * @param maxZoom Maximum zoom level.
   */
  downloadRegion: async (
    name: string,
    sw: number[],
    ne: number[],
    styleURL: string = MapboxGL.StyleURL.Outdoors,
    minZoom: number = 10,
    maxZoom: number = 16
  ) => {
    try {
      const options = {
        name,
        styleURL,
        bounds: [ne, sw] as [[number, number], [number, number]],
        minZoom,
        maxZoom,
      };

      await MapboxGL.offlineManager.createPack(options, (pack, status) => {
        logger.debug("Offline map download progress", { name, percentage: status.percentage });
      });
      logger.info("Offline map download started", { name });
    } catch (e) {
      logger.error("Offline map download failed", { name, error: e });
      throw e;
    }
  },

  /**
   * Deletes a previously downloaded region.
   */
  deleteRegion: async (name: string) => {
    try {
      await MapboxGL.offlineManager.deletePack(name);
      logger.info("Offline map region deleted", { name });
    } catch (e) {
      logger.error("Offline map delete failed", { name, error: e });
    }
  },

  /**
   * Returns a list of all downloaded regions.
   */
  getPacks: async () => {
    return await MapboxGL.offlineManager.getPacks();
  }
};

/**
 * Calculates bounds [SW, NE] from a path of coordinates [[lng, lat], ...].
 */
export const getBoundsFromPath = (path: number[][]) => {
  if (!path || path.length === 0) return null;
  
  let minLng = path[0][0];
  let maxLng = path[0][0];
  let minLat = path[0][1];
  let maxLat = path[0][1];

  path.forEach(([lng, lat]) => {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  });

  // Add a small buffer (approx 1km)
  const buffer = 0.01; 
  return {
    sw: [minLng - buffer, minLat - buffer],
    ne: [maxLng + buffer, maxLat + buffer]
  };
};
