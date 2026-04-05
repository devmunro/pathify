import { useState, useMemo } from "react";
import * as Haptics from "expo-haptics";
import Mapbox from "@rnmapbox/maps";
import { getDistance, getEstimatedTime, smoothElevation } from "../utils/geo";
import { useToast } from "../components/ToastProvider";
import { logger } from "@/utils/logger";

const MAPBOX_TOKEN = process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN || "";

/**
 * Hook for managing route planning logic on the map.
 * Handles waypoints, route snapping, elevation data extraction, and planning statistics.
 * 
 * @param mapRef Reference to the Mapbox MapView for terrain query support.
 */
export function useRoutePlanning(mapRef: React.RefObject<Mapbox.MapView | null>) {
  const { showToast } = useToast();
  /** Whether the user is currently in route planning mode */
  const [isPlanning, setIsPlanning] = useState(false);
  /** Whether new waypoints should snap to known trails/roads */
  const [isSnapToPath, setIsSnapToPath] = useState(true);
  /** Whether a route is currently being calculated via Mapbox API */
  const [isRouting, setIsRouting] = useState(false);
  /** The full list of coordinates comprising the planned route */
  const [plannedRoute, setPlannedRoute] = useState<number[][]>([]);
  /** Nested arrays of coordinates grouped by segment (between waypoints) */
  const [planningSegments, setPlanningSegments] = useState<number[][][]>([]);
  /** Elevation profile for the planned route */
  const [elevationData, setElevationData] = useState<number[]>([]);
  /** Total cumulative elevation gain for the planned route */
  const [totalElevationGain, setTotalElevationGain] = useState(0);

  const planningStats = useMemo(() => {
    if (!isPlanning || plannedRoute.length < 2) return { dist: 0, time: "0m" };
    let d = 0;
    for (let i = 1; i < plannedRoute.length; i++) { 
      d += getDistance(plannedRoute[i-1][1], plannedRoute[i-1][0], plannedRoute[i][1], plannedRoute[i][0]); 
    }
    return { dist: d / 1000, time: getEstimatedTime(d) };
  }, [isPlanning, plannedRoute]);

  /**
   * Fetches a route between two points using Mapbox Directions API.
   * Falls back to a straight line if the API request fails.
   */
  const fetchSmartRoute = async (start: number[], end: number[]) => {
    setIsRouting(true);
    try {
      const query = `https://api.mapbox.com/directions/v5/mapbox/walking/${start[0]},${start[1]};${end[0]},${end[1]}?geometries=geojson&access_token=${MAPBOX_TOKEN}`;
      const response = await fetch(query);
      const json = await response.json();
      if (json.routes && json.routes.length > 0) return json.routes[0].geometry.coordinates;
    } catch (e) { 
      logger.error("Route planning request failed", e); 
    } finally { 
      setIsRouting(false); 
    }
    return [end];
  };

  /**
   * Adds a new waypoint to the planned route and calculates elevation data.
   * @param coords Longitude and Latitude of the new waypoint.
   */
  const addWaypoint = async (coords: number[]) => {
    if (!isPlanning) return;
    
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    let newSegment: number[][] = [];
    
    if (plannedRoute.length > 0) {
      newSegment = isSnapToPath 
        ? await fetchSmartRoute(plannedRoute[plannedRoute.length - 1], coords) 
        : [[...plannedRoute[plannedRoute.length - 1]], coords];
      
      setPlanningSegments((p) => [...p, newSegment]);
      setPlannedRoute((p) => [...p, ...newSegment]);
    } else { 
      newSegment = [coords];
      setPlanningSegments([[coords]]); 
      setPlannedRoute([coords]); 
    }

    // Elevation extraction
    if (mapRef.current) {
      try {
        const samples = newSegment.filter((_, i) => i % 5 === 0 || i === newSegment.length - 1);
        const elevations = await Promise.all(samples.map(async (c) => {
            try {
              return await mapRef.current?.queryTerrainElevation([c[0], c[1]]);
            } catch (e) {
              logger.warn("Elevation missing for route point", { point: c, error: e });
              return null;
            }
          }));
        
        const validElevations = elevations.filter(e => e !== null) as number[];
        
        if (validElevations.length > 0) {
          const smoothedNew = smoothElevation(validElevations);
          
          setElevationData(prev => {
            const next = [...prev, ...smoothedNew];
            let gain = 0;
            for (let i = 1; i < next.length; i++) {
              const diff = next[i] - next[i-1];
              if (diff > 0.5) gain += diff;
            }
            setTotalElevationGain(gain);
            return next;
          });
        }
        } catch (globalEleError) {
          logger.error("Failed to fetch elevation data", globalEleError);
          showToast("Terrain data still loading...", "info");
        }
    }
  };

  /**
   * Removes the last added waypoint and its associated elevation data.
   */
  const undoPlanning = () => {
    if (planningSegments.length === 0) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const newSegments = [...planningSegments];
    const removedSegment = newSegments.pop();
    setPlanningSegments(newSegments);
    setPlannedRoute(newSegments.length === 0 ? [] : newSegments.flat());
    
    if (removedSegment) {
      const removedCount = Math.ceil(removedSegment.length / 5);
      setElevationData(prev => {
        const next = prev.slice(0, Math.max(0, prev.length - removedCount));
        let gain = 0;
        for (let i = 1; i < next.length; i++) {
          const diff = next[i] - next[i-1];
          if (diff > 0.5) gain += diff;
        }
        setTotalElevationGain(gain);
        return next;
      });
    }
  };

  /**
   * Resets all planning state and exits planning mode.
   */
  const resetPlanning = () => {
    setIsPlanning(false);
    setPlannedRoute([]);
    setPlanningSegments([]);
    setElevationData([]);
    setTotalElevationGain(0);
  };

  return {
    isPlanning,
    setIsPlanning,
    isSnapToPath,
    setIsSnapToPath,
    isRouting,
    plannedRoute,
    planningSegments,
    elevationData,
    totalElevationGain,
    planningStats,
    addWaypoint,
    undoPlanning,
    resetPlanning
  };
}
