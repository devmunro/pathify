import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { DeviceEventEmitter, Alert, Platform } from 'react-native';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import * as Haptics from 'expo-haptics';
import { getDistance } from '../utils/geo';
import { saveHikeDraft, loadHikeDraft, clearHikeDraft, HikeDraft } from '../utils/persistence';
import { syncManager } from '../utils/syncManager';

const LOCATION_TRACKING_TASK = 'hike-location-tracking';
const LOCATION_UPDATE_EVENT = 'location-update';
const ALPHA = 0.4; // Low-pass filter for smoothing

// Define the background task outside the component
TaskManager.defineTask(LOCATION_TRACKING_TASK, async ({ data, error }: any) => {
  if (error) {
    console.error('[TaskManager] Task Error:', error);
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
  startRecording: () => Promise<void>;
  pauseRecording: () => void;
  resumeRecording: () => void;
  finishRecording: () => void;
  lastUpdateTime: number;
}

const HikeContext = createContext<HikeContextType | undefined>(undefined);

export const HikeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recordedRoute, setRecordedRoute] = useState<number[][]>([]);
  const [currentDistance, setCurrentDistance] = useState(0);
  const [startTime, setStartTime] = useState<number | null>(null);
  const [elapsedTime, setElapsedTime] = useState(0);
  const [lastUpdateTime, setLastUpdateTime] = useState<number>(Date.now());
  
  const lastLocation = useRef<number[] | null>(null);
  const emaLocation = useRef<number[] | null>(null);
  const [totalElevationGain, setTotalElevationGain] = useState(0);
  const timerRef = useRef<any>(null);
  const [isInitializing, setIsInitializing] = useState(true);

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
              distanceInterval: 10,
              foregroundService: {
                notificationTitle: "Pathify: Resuming Hike",
                notificationBody: "Tracking your journey...",
                notificationColor: "#17340e"
              }
            });
          } catch (e) {
            console.error('[HikeContext] Error resuming location updates:', e);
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

  // Listen for location updates (foreground or background bridged)
  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener(LOCATION_UPDATE_EVENT, (coords) => {
      handleNewLocation(coords);
    });
    return () => subscription.remove();
  }, [isRecording, isPaused]);

  // Timer logic for elapsed time (only active when not paused)
  useEffect(() => {
    if (isRecording && !isPaused) {
      timerRef.current = setInterval(() => {
        setElapsedTime(prev => prev + 1);
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isRecording, isPaused]);

  const handleNewLocation = (coords: any) => {
    if (!isRecording || isPaused) return;

    const { longitude, latitude, altitude } = coords;
    
    // Smoothing logic
    if (!emaLocation.current) {
      emaLocation.current = [longitude, latitude, altitude || 0];
    } else {
      emaLocation.current = [
        (longitude * ALPHA) + (emaLocation.current[0] * (1 - ALPHA)),
        (latitude * ALPHA) + (emaLocation.current[1] * (1 - ALPHA)),
        ((altitude || 0) * ALPHA) + (emaLocation.current[2] * (1 - ALPHA))
      ];
    }
    
    const [currLng, currLat, currAlt] = emaLocation.current;
    
    if (lastLocation.current) {
      const d = getDistance(lastLocation.current[1], lastLocation.current[0], currLat, currLng);
      // Only record if moved more than 5 meters to filter horizontal jitter
      if (d > 5) { 
        setCurrentDistance(p => p + d); 
        
        // Vertical gain logic with threshold (filter vertical jitter)
        const vDiff = currAlt - lastLocation.current[2];
        if (vDiff > 1.5) { // 1.5m threshold for genuine ascent
          setTotalElevationGain(p => p + vDiff);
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
      setLastUpdateTime(Date.now());
    }
  };

  const startRecording = async () => {
    const { status: foreStatus } = await Location.requestForegroundPermissionsAsync();
    if (foreStatus !== 'granted') return;
    
    try {
      const isBackgroundAvailable = await Location.isBackgroundLocationAvailableAsync();
      if (!isBackgroundAvailable) {
        console.warn('[HikeContext] Background location is not available on this device/emulator.');
      }

      const { status: backStatus } = await Location.requestBackgroundPermissionsAsync();
      if (backStatus !== 'granted') {
         Alert.alert(
           "Background Tracking",
           "For the best experience, Pathify needs 'Always' location access to track your hike even when the screen is off or you use other apps. Please enable this in Settings.",
           [{ text: "OK" }]
         );
         console.warn('[HikeContext] Background permission not granted.');
      }
    } catch (e) {
      console.warn('[HikeContext] Error requesting background permissions:', e);
    }

    setRecordedRoute([]);
    setCurrentDistance(0);
    setTotalElevationGain(0);
    setStartTime(Date.now());
    setElapsedTime(0);
    setIsRecording(true);
    setIsPaused(false);
    lastLocation.current = null;
    emaLocation.current = null;
    
    await Location.startLocationUpdatesAsync(LOCATION_TRACKING_TASK, {
      accuracy: Location.Accuracy.BestForNavigation,
      timeInterval: 5000,
      distanceInterval: 10,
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
    try {
      await Location.stopLocationUpdatesAsync(LOCATION_TRACKING_TASK);
    } catch (e) {
      console.error('[HikeContext] Error stopping location updates:', e);
    }
    await clearHikeDraft();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  return (
    <HikeContext.Provider value={{
      isRecording, isPaused, recordedRoute, currentDistance, startTime, elapsedTime, totalElevationGain,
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
