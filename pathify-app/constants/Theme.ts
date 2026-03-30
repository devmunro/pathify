/**
 * Design System Constants: The Elevated Explorer
 * Based on DESIGN.md
 */

export const THEME = {
  // --- COLORS: The Forest Palette ---
  primary: "#17340e", // Deep Forest Green
  primary_container: "#2d4b22",
  primary_fixed: "#c8edb5", // Positive state changes

  secondary: "#805533", // Earth Tone accents
  secondary_fixed: "#ffdcc5", // Trail Tags / Chips

  surface: "#fbf9f1", // Base Cream
  surface_container: "#efeee5",
  surface_container_low: "#f5f4eb",
  surface_container_high: "#eae8e0",
  surface_container_highest: "#e4e3da",
  surface_container_lowest: "#ffffff", // Pure white for cards on container

  on_surface: "#1b1c17", // Organic Soft Black
  on_primary: "#fbf9f1",
  on_secondary: "#fbf9f1",
  
  outline: "#73796e", // 10% opacity for grid lines
  outline_variant: "#c3c8bc", // Ghost border fallback (20% opacity)
  
  text_dim: "#73796e",
  scrim: "rgba(0,0,0,0.48)", // Editorial Overlay
  outline_low: "rgba(0,0,0,0.05)",
  
  // --- STATUS & DIFFICULTY ---
  success: "#2ecc71",
  error: "#e74c3c",

  easy: "#e8f5e9",
  easy_text: "#2e7d32",
  moderate: "#fff3e0",
  moderate_text: "#ef6c00",
  hard: "#ffebee",
  hard_text: "#c62828",

  // --- TYPOGRAPHY: Editorial Utility ---
  fonts: {
    display: "Epilogue_800ExtraBold",
    title: "WorkSans_600SemiBold",
    body: "WorkSans_400Regular",
  },

  // --- SPACING & RADIUS ---
  spacing: {
    xs: 4,
    sm: 8,
    md: 16,
    lg: 24,
    xl: 32,
    xxl: 40,
  },
  radius: {
    sm: 4,
    md: 6, // DESIGN.md: 0.375rem
    lg: 12, // DESIGN.md: large roundedness
    full: 999,
  },
};

export default THEME;
