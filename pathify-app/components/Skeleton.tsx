import React, { useEffect, useRef } from 'react';
import { StyleSheet, Animated, DimensionValue } from 'react-native';
import { THEME } from '@/constants/Theme';

interface SkeletonProps {
  width?: DimensionValue;
  height?: DimensionValue;
  borderRadius?: number;
  style?: any;
}

export const Skeleton: React.FC<SkeletonProps> = ({ 
  width = '100%', 
  height = 20, 
  borderRadius = 4,
  style 
}) => {
  const pulseAnim = useRef(new Animated.Value(0.3)).current;

  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 0.7,
          duration: 1000,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0.3,
          duration: 1000,
          useNativeDriver: true,
        }),
      ])
    ).start();
  }, [pulseAnim]);

  return (
    <Animated.View 
      style={[
        styles.base, 
        { 
          width, 
          height, 
          borderRadius, 
          opacity: pulseAnim 
        },
        style
      ]} 
    />
  );
};

const styles = StyleSheet.create({
  base: {
    backgroundColor: THEME.surface_container_highest,
  },
});
