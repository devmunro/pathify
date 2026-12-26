export type UserRole = "user" | "editor" | "admin" | (string & {});
export type UnitSystem = "metric" | "imperial";

export type {
  CoordinateDTO,
  HikeDTO,
  MetricDTO,
  MetricVersionDTO,
  PointDTO,
  RouteDTO,
  UserDTO,
} from "./contracts/v1";

export type StoredUser = {
  id: string;
  email: string;
  name?: string;
  profile_picture?: string | null;
  role?: UserRole;
  units?: UnitSystem;
  [key: string]: unknown;
};

export type UserProfile = StoredUser & {
  faved_hike_ids?: string[];
  provider?: string;
  created_at?: string;
};

export type UserCoordinates = {
  latitude: number;
  longitude: number;
};

export type RoutePoint = {
  lat: number;
  lng: number;
  altitude?: number | null;
  timestamp?: string | number | null;
};

export type HikeSummary = {
  id: string;
  title: string;
  description?: string;
  path: RoutePoint[];
  distance_km: number;
  duration_minutes: number;
  elevation_gain_m: number;
  difficulty: number;
  terrain_tags: string[];
  created_at?: string;
  start_time?: string;
  image_url?: string;
  is_pending?: boolean;
  highest_altitude_m?: number | null;
};

export type SavedHike = HikeSummary & {
  savedType: "faved" | "planned";
  created_at: string;
};

export type ActivityItem = Omit<HikeSummary, "difficulty"> & {
  difficulty: number | null;
  type?: "recorded" | "planned";
  start_time: string;
};

export type ActivityFeed = {
  items: ActivityItem[];
  total_hikes: number;
  total_miles: number;
  total_elevation: number;
};

export type LiveSessionStartResponse = {
  share_id: string;
  share_url: string;
};

export type LiveSession = {
  ended_at?: string | null;
  title: string;
  start_time: string;
  distance_km: number;
  elevation_gain_m: number;
  path: RoutePoint[];
  planned_route: RoutePoint[];
  terrain_tags: string[];
  is_live: boolean;
  cheer_count: number;
};
