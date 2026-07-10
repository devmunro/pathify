export const DOMAIN_V1_SCHEMA_VERSION = 1 as const;

export const UNIT_SYSTEMS = ["metric", "imperial"] as const;
export type UnitSystem = (typeof UNIT_SYSTEMS)[number];

export const USER_STATUSES = ["active", "disabled", "deletion_pending"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const USER_ROLES = ["user", "editor", "admin"] as const;
export type V1UserRole = (typeof USER_ROLES)[number];

export const ROUTE_VISIBILITIES = ["private", "curated", "published"] as const;
export type RouteVisibility = (typeof ROUTE_VISIBILITIES)[number];

export const ROUTE_SOURCES = ["user", "curated", "imported"] as const;
export type RouteSource = (typeof ROUTE_SOURCES)[number];

export const HIKE_LIFECYCLES = [
  "draft",
  "preparing",
  "recording",
  "paused",
  "interrupted",
  "completed_local",
  "sync_pending",
  "synced",
  "start_failed",
  "discarded",
  "deleted",
] as const;
export type HikeLifecycle = (typeof HIKE_LIFECYCLES)[number];

export const METRIC_STATES = ["provisional", "canonical"] as const;
export type MetricState = (typeof METRIC_STATES)[number];

export const ELEVATION_SOURCES = ["device", "barometer", "terrain", "fused", "unknown"] as const;
export type ElevationSource = (typeof ELEVATION_SOURCES)[number];

export type CoordinateDTO = {
  lat: number;
  lng: number;
  altitude: number | null;
};

export type UserDTO = {
  schema_version: typeof DOMAIN_V1_SCHEMA_VERSION;
  id: string;
  email: string;
  name: string;
  profile_picture: string | null;
  bio: string | null;
  location: string | null;
  units: UnitSystem;
  status: UserStatus;
  role: V1UserRole;
  provider: string;
  created_at: string;
  updated_at: string;
};

export type RouteDTO = {
  schema_version: typeof DOMAIN_V1_SCHEMA_VERSION;
  id: string | null;
  client_route_id: string;
  owner_id: string;
  visibility: RouteVisibility;
  source: RouteSource;
  title: string;
  description: string | null;
  difficulty: number | null;
  terrain_tags: string[];
  geometry: CoordinateDTO[];
  geometry_version: string;
  estimated_distance_m: number | null;
  estimated_elevation_gain_m: number | null;
  estimated_duration_s: number | null;
  created_at: string;
  updated_at: string;
};

export type PointDTO = {
  schema_version: typeof DOMAIN_V1_SCHEMA_VERSION;
  id: string;
  hike_id: string;
  device_session_id: string;
  sequence: number;
  segment_id: string;
  lat: number;
  lng: number;
  altitude: number | null;
  observed_at: string;
  received_at: string;
  horizontal_accuracy_m: number | null;
  vertical_accuracy_m: number | null;
  speed_m_s: number | null;
  heading_degrees: number | null;
  accepted: boolean | null;
  rejection_reason: string | null;
  processing_version: string | null;
};

export type MetricVersionDTO = {
  distance_algorithm: string;
  elevation_algorithm: string;
  elevation_source: ElevationSource;
  moving_time_algorithm: string;
  simplification_algorithm: string;
  calculated_at: string;
  point_sequence: number | null;
};

export type MetricDTO = {
  schema_version: typeof DOMAIN_V1_SCHEMA_VERSION;
  state: MetricState;
  distance_m: number;
  elapsed_time_s: number;
  moving_time_s: number;
  paused_time_s: number;
  elevation_gain_m: number;
  elevation_loss_m: number;
  highest_altitude_m: number | null;
  lowest_altitude_m: number | null;
  point_count: number;
  version: MetricVersionDTO;
};

export type HikeDTO = {
  schema_version: typeof DOMAIN_V1_SCHEMA_VERSION;
  id: string | null;
  client_hike_id: string;
  owner_id: string;
  route_id: string | null;
  route_version: string | null;
  title: string;
  notes: string | null;
  lifecycle: HikeLifecycle;
  start_time: string;
  end_time: string | null;
  metrics: MetricDTO;
  latest_sequence: number | null;
  terrain_tags: string[];
  created_at: string;
  updated_at: string;
};

export const DOMAIN_V1_ENUMS = {
  UnitSystem: UNIT_SYSTEMS,
  UserStatus: USER_STATUSES,
  UserRole: USER_ROLES,
  RouteVisibility: ROUTE_VISIBILITIES,
  RouteSource: ROUTE_SOURCES,
  HikeLifecycle: HIKE_LIFECYCLES,
  MetricState: METRIC_STATES,
  ElevationSource: ELEVATION_SOURCES,
} as const;

export const DOMAIN_V1_FIELDS = {
  CoordinateDTO: ["lat", "lng", "altitude"],
  UserDTO: [
    "schema_version",
    "id",
    "email",
    "name",
    "profile_picture",
    "bio",
    "location",
    "units",
    "status",
    "role",
    "provider",
    "created_at",
    "updated_at",
  ],
  RouteDTO: [
    "schema_version",
    "id",
    "client_route_id",
    "owner_id",
    "visibility",
    "source",
    "title",
    "description",
    "difficulty",
    "terrain_tags",
    "geometry",
    "geometry_version",
    "estimated_distance_m",
    "estimated_elevation_gain_m",
    "estimated_duration_s",
    "created_at",
    "updated_at",
  ],
  PointDTO: [
    "schema_version",
    "id",
    "hike_id",
    "device_session_id",
    "sequence",
    "segment_id",
    "lat",
    "lng",
    "altitude",
    "observed_at",
    "received_at",
    "horizontal_accuracy_m",
    "vertical_accuracy_m",
    "speed_m_s",
    "heading_degrees",
    "accepted",
    "rejection_reason",
    "processing_version",
  ],
  MetricVersionDTO: [
    "distance_algorithm",
    "elevation_algorithm",
    "elevation_source",
    "moving_time_algorithm",
    "simplification_algorithm",
    "calculated_at",
    "point_sequence",
  ],
  MetricDTO: [
    "schema_version",
    "state",
    "distance_m",
    "elapsed_time_s",
    "moving_time_s",
    "paused_time_s",
    "elevation_gain_m",
    "elevation_loss_m",
    "highest_altitude_m",
    "lowest_altitude_m",
    "point_count",
    "version",
  ],
  HikeDTO: [
    "schema_version",
    "id",
    "client_hike_id",
    "owner_id",
    "route_id",
    "route_version",
    "title",
    "notes",
    "lifecycle",
    "start_time",
    "end_time",
    "metrics",
    "latest_sequence",
    "terrain_tags",
    "created_at",
    "updated_at",
  ],
} as const;

export const DOMAIN_V1_NULLABLE_FIELDS = {
  CoordinateDTO: ["altitude"],
  UserDTO: ["profile_picture", "bio", "location"],
  RouteDTO: [
    "id",
    "description",
    "difficulty",
    "estimated_distance_m",
    "estimated_elevation_gain_m",
    "estimated_duration_s",
  ],
  PointDTO: [
    "altitude",
    "horizontal_accuracy_m",
    "vertical_accuracy_m",
    "speed_m_s",
    "heading_degrees",
    "accepted",
    "rejection_reason",
    "processing_version",
  ],
  MetricVersionDTO: ["point_sequence"],
  MetricDTO: ["highest_altitude_m", "lowest_altitude_m"],
  HikeDTO: ["id", "route_id", "route_version", "notes", "end_time", "latest_sequence"],
} as const;

type KeysMatch<Keys, Fields extends readonly PropertyKey[]> =
  Exclude<Keys, Fields[number]> extends never
    ? Exclude<Fields[number], Keys> extends never
      ? true
      : false
    : false;
type FieldsMatch<T, Fields extends readonly PropertyKey[]> = KeysMatch<keyof T, Fields>;
type NullableKeys<T> = {
  [Key in keyof T]-?: null extends T[Key] ? Key : never;
}[keyof T];
type OptionalKeys<T> = {
  [Key in keyof T]-?: object extends Pick<T, Key> ? Key : never;
}[keyof T];
type Assert<T extends true> = T;

export type DomainV1FieldCoverage = [
  Assert<FieldsMatch<CoordinateDTO, typeof DOMAIN_V1_FIELDS.CoordinateDTO>>,
  Assert<FieldsMatch<UserDTO, typeof DOMAIN_V1_FIELDS.UserDTO>>,
  Assert<FieldsMatch<RouteDTO, typeof DOMAIN_V1_FIELDS.RouteDTO>>,
  Assert<FieldsMatch<PointDTO, typeof DOMAIN_V1_FIELDS.PointDTO>>,
  Assert<FieldsMatch<MetricVersionDTO, typeof DOMAIN_V1_FIELDS.MetricVersionDTO>>,
  Assert<FieldsMatch<MetricDTO, typeof DOMAIN_V1_FIELDS.MetricDTO>>,
  Assert<FieldsMatch<HikeDTO, typeof DOMAIN_V1_FIELDS.HikeDTO>>,
];

export type DomainV1NullabilityCoverage = [
  Assert<KeysMatch<NullableKeys<CoordinateDTO>, typeof DOMAIN_V1_NULLABLE_FIELDS.CoordinateDTO>>,
  Assert<KeysMatch<NullableKeys<UserDTO>, typeof DOMAIN_V1_NULLABLE_FIELDS.UserDTO>>,
  Assert<KeysMatch<NullableKeys<RouteDTO>, typeof DOMAIN_V1_NULLABLE_FIELDS.RouteDTO>>,
  Assert<KeysMatch<NullableKeys<PointDTO>, typeof DOMAIN_V1_NULLABLE_FIELDS.PointDTO>>,
  Assert<
    KeysMatch<NullableKeys<MetricVersionDTO>, typeof DOMAIN_V1_NULLABLE_FIELDS.MetricVersionDTO>
  >,
  Assert<KeysMatch<NullableKeys<MetricDTO>, typeof DOMAIN_V1_NULLABLE_FIELDS.MetricDTO>>,
  Assert<KeysMatch<NullableKeys<HikeDTO>, typeof DOMAIN_V1_NULLABLE_FIELDS.HikeDTO>>,
];

export type DomainV1RequiredFieldCoverage = [
  Assert<OptionalKeys<CoordinateDTO> extends never ? true : false>,
  Assert<OptionalKeys<UserDTO> extends never ? true : false>,
  Assert<OptionalKeys<RouteDTO> extends never ? true : false>,
  Assert<OptionalKeys<PointDTO> extends never ? true : false>,
  Assert<OptionalKeys<MetricVersionDTO> extends never ? true : false>,
  Assert<OptionalKeys<MetricDTO> extends never ? true : false>,
  Assert<OptionalKeys<HikeDTO> extends never ? true : false>,
];
