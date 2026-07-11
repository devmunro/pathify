import React, { createContext, useCallback, useContext, useState, useEffect, useRef } from 'react';
import { DeviceEventEmitter, Alert } from 'react-native';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import * as Haptics from 'expo-haptics';
import { getDistance } from '../utils/geo';
import { saveHikeDraft, loadHikeDraft, clearHikeDraft, HikeDraft } from '../utils/persistence';
import { syncManager } from '../utils/syncManager';
import { logger } from '../utils/logger';

const LOCATION_TRACKING_TASK = 'hike-location-tracking';
const LOCATION_UPDATE_EVENT = 'location-update';
const ALPHA = 0.8; // Reduced smoothing (higher responsiveness)

// Define the background task outside the component
TaskManager.defineTask(LOCATION_TRACKING_TASK, async ({ data, error }: any) => {
  if (error) {
    logger.error("TaskManager location task error", error);
    return;
  }
  if (data) {
    const { locations } = data;
    const loc = locations[0];
    if (loc) {
      DeviceEventEmitter.emit(LOCATION_UPDATE_EVENT, loc.coords);
    }
  }
});

interface HikeContextType {
  isRecording: boolean;
  isPaused: boolean;
  recordedRoute: number[][];
  currentDistance: number;
  startTime: number | null;
  elapsedTime: number;
  totalElevationGain: number;
  isLocked: boolean;
  setIsLocked: (locked: boolean) => void;
  startRecording: (initialPoint?: number[] | null) => Promise<void>;
  pauseRecording: () => void;
  resumeRecording: () => void;
  finishRecording: () => void;
  lastUpdateTime: number;
}

const HikeContext = createContext<HikeContextType | undefined>(undefined);

const ALTITUDE_ALPHA = 0.15; // More aggressive smoothing for altitude (longer memory)

export const HikeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [recordedRoute, setRecordedRoute] = useState<number[][]>([]);
  const [currentDistance, setCurrentDistance] = useState(0);
  const [startTime, setStartTime] = useState<number | null>(null);
  const [elapsedTime, setElapsedTime] = useState(0);
  const elapsedTimeRef = useRef(0);
  const [lastUpdateTime, setLastUpdateTime] = useState<number>(Date.now());
  
  const lastLocation = useRef<number[] | null>(null);
  const emaLocation = useRef<number[] | null>(null);
  const elevationHistory = useRef<number[]>([]);
  const [totalElevationGain, setTotalElevationGain] = useState(0);
  const timerRef = useRef<any>(null);
  const [isInitializing, setIsInitializing] = useState(true);

  useEffect(() => {
    elapsedTimeRef.current = elapsedTime;
  }, [elapsedTime]);

  // Load draft on mount
  useEffect(() => {
    const init = async () => {
      // Process any pending offline syncs
      syncManager.processQueue();
      
      const draft = await loadHikeDraft();
      if (draft) {
        setIsRecording(draft.isRecording);
        setIsPaused(draft.isPaused);
        setRecordedRoute(draft.recordedRoute);
        setCurrentDistance(draft.currentDistance);
        setStartTime(draft.startTime);
        setElapsedTime(draft.elapsedTime);
        setTotalElevationGain(draft.totalElevationGain);
        
        // Resume background task if it was recording
        if (draft.isRecording) {
          try {
            await Location.startLocationUpdatesAsync(LOCATION_TRACKING_TASK, {
              accuracy: Location.Accuracy.BestForNavigation,
              timeInterval: 5000,
              distanceInterval: 2,
              foregroundService: {
                notificationTitle: "Pathify: Resuming Hike",
                notificationBody: "Tracking your journey...",
                notificationColor: "#17340e"
              }
            });
          } catch (e) {
            logger.error("Failed to resume location updates", e);
          }
        }
      }
      setIsInitializing(false);
    };
    init();
  }, []);

  // Save draft whenever critical state changes
  useEffect(() => {
    if (isInitializing) return;

    const draft: HikeDraft = {
      isRecording,
      isPaused,
      recordedRoute,
      currentDistance,
      startTime,
      elapsedTime,
      totalElevationGain
    };

    if (isRecording) {
      saveHikeDraft(draft);
    }
  }, [isRecording, isPaused, recordedRoute, currentDistance, startTime, elapsedTime, totalElevationGain, isInitializing]);

  // Timer logic for elapsed time (only active when not paused)
  useEffect(() => {
    if (isRecording && !isPaused) {
      // Calculate a "virtual" start time that accounts for time already elapsed
      const virtualStartTime = Date.now() - (elapsedTimeRef.current * 1000);
      
      timerRef.current = setInterval(() => {
        const now = Date.now();
        const totalElapsed = Math.floor((now - virtualStartTime) / 1000);
        setElapsedTime(totalElapsed);
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isRecording, isPaused]);

  const lastHapticDistance = useRef(0);
  const lastHapticElevation = useRef(0);

  const handleNewLocation = useCallback((coords: any) => {
    if (!isRecording || isPaused) return;

    const { longitude, latitude, altitude } = coords;
    
    // Smoothing logic
    if (!emaLocation.current) {
      emaLocation.current = [longitude, latitude, altitude || 0];
    } else {
      // Mixed smoothing: Standard for lat/lng, aggressive for altitude
      emaLocation.current = [
        (longitude * ALPHA) + (emaLocation.current[0] * (1 - ALPHA)),
        (latitude * ALPHA) + (emaLocation.current[1] * (1 - ALPHA)),
        ((altitude || 0) * ALTITUDE_ALPHA) + (emaLocation.current[2] * (1 - ALTITUDE_ALPHA))
      ];
    }
    
    const [currLng, currLat, currAlt] = emaLocation.current;
    
    if (lastLocation.current) {
      const d = getDistance(lastLocation.current[1], lastLocation.current[0], currLat, currLng);
      // Only record if moved more than 2 meters to filter horizontal jitter
      if (d > 2) { 
        const newDistance = currentDistance + d;
        setCurrentDistance(newDistance); 
        
        // --- ENHANCED ELEVATION FILTERING ---
        // 1. Vertical Speed Cap: Human hikers rarely climb > 0.5m/s (2.5m per 5s)
        const vDiff = currAlt - lastLocation.current[2];
        const timeDiff = (Date.now() - lastUpdateTime) / 1000;
        const maxExpectedClimb = Math.max(1.5, timeDiff * 0.6); // Base 1.5m or 0.6 m/s
        
        if (Math.abs(vDiff) < maxExpectedClimb) {
           // 2. Ascent Hysteresis: Store in history to confirm it's not noise
           elevationHistory.current.push(currAlt);
           if (elevationHistory.current.length > 3) elevationHistory.current.shift();
           
           // Only count gain if the last 3 points show a consistent trend above a threshold
           const avgAlt = elevationHistory.current.reduce((a, b) => a + b, 0) / elevationHistory.current.length;
           const historicalDiff = avgAlt - lastLocation.current[2];
           
           if (historicalDiff > 1.0) { // genuine ascent threshold
             const newElevationGain = totalElevationGain + historicalDiff;
             setTotalElevationGain(newElevationGain);
             
             // Haptic Milestones for elevation
             if (newElevationGain - lastHapticElevation.current >= 100) {
               Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
               lastHapticElevation.current = Math.floor(newElevationGain / 100) * 100;
             }
           }
        } else {
          logger.debug("Filtered vertical noise while recording", { verticalJumpMeters: vDiff.toFixed(1) });
        }

        // Haptic Milestones for distance
        if (newDistance - lastHapticDistance.current >= 1000) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          lastHapticDistance.current = Math.floor(newDistance / 1000) * 1000;
        }

        const timestamp = new Date().toISOString();
        setRecordedRoute(p => [...p, [currLng, currLat, currAlt, timestamp as any]]); 
        lastLocation.current = [currLng, currLat, currAlt]; 
        setLastUpdateTime(Date.now());
      }
    } else { 
      const timestamp = new Date().toISOString();
      lastLocation.current = [currLng, currLat, currAlt]; 
      setRecordedRoute([[currLng, currLat, currAlt, timestamp as any]]); 
      elevationHistory.current = [currAlt];
      setLastUpdateTime(Date.now());
      lastHapticDistance.current = 0;
      lastHapticElevation.current = 0;
    }
  }, [currentDistance, isPaused, isRecording, lastUpdateTime, totalElevationGain]);

  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener(LOCATION_UPDATE_EVENT, handleNewLocation);
    return () => subscription.remove();
  }, [handleNewLocation]);

  const startRecording = async (initialPoint?: number[] | null) => {
    const { status: foreStatus } = await Location.requestForegroundPermissionsAsync();
    if (foreStatus !== 'granted') return;
    
    try {
      const isBackgroundAvailable = await Location.isBackgroundLocationAvailableAsync();
      if (!isBackgroundAvailable) {
        logger.warn("Background location is not available on this device or emulator");
      }

      const { status: backStatus } = await Location.requestBackgroundPermissionsAsync();
      if (backStatus !== 'granted') {
         Alert.alert(
           "Background Tracking",
           "For the best experience, Pathify needs 'Always' location access to track your hike even when the screen is off or you use other apps. Please enable this in Settings.",
           [{ text: "OK" }]
         );
         logger.warn("Background permission was not granted");
      }
    } catch (e) {
      logger.warn("Error requesting background permissions", e);
    }

    setRecordedRoute([]);
    setCurrentDistance(0);
    setTotalElevationGain(0);
    setStartTime(Date.now());
    setElapsedTime(0);
    setIsRecording(true);
    setIsPaused(false);
    setIsLocked(false);
    lastLocation.current = null;
    emaLocation.current = null;
    elevationHistory.current = [];

    try {
      const timestamp = new Date().toISOString();
      if (initialPoint) {
        const [longitude, latitude, altitude] = initialPoint;
        const initialAltitude = altitude || 0;
        lastLocation.current = [longitude, latitude, initialAltitude];
        emaLocation.current = [longitude, latitude, initialAltitude];
        elevationHistory.current = [initialAltitude];
        setRecordedRoute([[longitude, latitude, initialAltitude, timestamp as any]]);
      } else {
        const initialLocation = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.BestForNavigation,
        });
        const { longitude, latitude, altitude } = initialLocation.coords;
        const initialAltitude = altitude || 0;

        lastLocation.current = [longitude, latitude, initialAltitude];
        emaLocation.current = [longitude, latitude, initialAltitude];
        elevationHistory.current = [initialAltitude];
        setRecordedRoute([[longitude, latitude, initialAltitude, timestamp as any]]);
      }
      setLastUpdateTime(Date.now());
    } catch (e) {
      logger.warn("Could not seed initial recording location", e);
    }
    
    await Location.startLocationUpdatesAsync(LOCATION_TRACKING_TASK, {
      accuracy: Location.Accuracy.BestForNavigation,
      timeInterval: 5000,
      distanceInterval: 2,
      foregroundService: {
        notificationTitle: "Pathify: Recording Hike",
        notificationBody: "Tracking your journey...",
        notificationColor: "#17340e"
      }
    });
    
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const pauseRecording = () => {
    setIsPaused(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  };

  const resumeRecording = () => {
    setIsPaused(false);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  };

  const finishRecording = async () => {
    setIsRecording(false);
    setIsPaused(false);
    setIsLocked(false);
    try {
      await Location.stopLocationUpdatesAsync(LOCATION_TRACKING_TASK);
    } catch (e) {
      logger.error("Failed to stop location updates", e);
    }
    await clearHikeDraft();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  return (
    <HikeContext.Provider value={{
      isRecording, isPaused, isLocked, setIsLocked, recordedRoute, currentDistance, startTime, elapsedTime, totalElevationGain,
      startRecording, pauseRecording, resumeRecording, finishRecording, lastUpdateTime
    }}>
      {children}
    </HikeContext.Provider>
  );
};

export const useHike = () => {
  const context = useContext(HikeContext);
  if (context === undefined) {
    throw new Error('useHike must be used within a HikeProvider');
  }
  return context;
};
