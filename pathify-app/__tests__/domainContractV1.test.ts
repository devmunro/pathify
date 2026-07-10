import contract from "../../contracts/v1/domain-contract.json";
import {
  DOMAIN_V1_ENUMS,
  DOMAIN_V1_FIELDS,
  DOMAIN_V1_NULLABLE_FIELDS,
  DOMAIN_V1_SCHEMA_VERSION,
} from "../types/contracts/v1";
import type {
  CoordinateDTO,
  HikeDTO,
  MetricDTO,
  MetricVersionDTO,
  PointDTO,
  RouteDTO,
  UserDTO,
} from "../types/contracts/v1";
import { transformPath } from "../utils/geo";

const coordinateExample = {
  lat: 54.5266,
  lng: -3.0187,
  altitude: 290,
} satisfies CoordinateDTO;

const userExample = {
  schema_version: 1,
  id: "user_01J2C5P4GQZ6P2E7V0A1B2C3D4",
  email: "hiker@example.com",
  name: "Jane Hiker",
  profile_picture: null,
  bio: "Weekend hillwalker",
  location: "Cumbria, UK",
  units: "metric",
  status: "active",
  role: "user",
  provider: "google",
  created_at: "2026-07-10T09:00:00Z",
  updated_at: "2026-07-10T09:30:00Z",
} satisfies UserDTO;

const routeExample = {
  schema_version: 1,
  id: "route_01J2C5R6MH7KFW2R7N2J8T6F2S",
  client_route_id: "dcab4ab4-95f0-4ef2-b798-f46c4083aa55",
  owner_id: "user_01J2C5P4GQZ6P2E7V0A1B2C3D4",
  visibility: "private",
  source: "user",
  title: "Helvellyn Ridge",
  description: "A planned walking route.",
  difficulty: 4,
  terrain_tags: ["ridge", "fell"],
  geometry: [
    coordinateExample,
    { lat: 54.5312, lng: -3.0158, altitude: null },
  ],
  geometry_version: "route-geometry-v1",
  estimated_distance_m: 8400,
  estimated_elevation_gain_m: 620,
  estimated_duration_s: 14400,
  created_at: "2026-07-10T09:00:00Z",
  updated_at: "2026-07-10T09:30:00Z",
} satisfies RouteDTO;

const pointExample = {
  schema_version: 1,
  id: "39f17757-9ab4-4450-b4b8-f5939258f97f",
  hike_id: "a38f63c0-ad18-42b9-81d4-88d947a313b1",
  device_session_id: "0ae938b3-b8af-4287-8432-87bb28fae41d",
  sequence: 42,
  segment_id: "segment-1",
  lat: 54.5312,
  lng: -3.0158,
  altitude: 410,
  observed_at: "2026-07-10T10:05:00Z",
  received_at: "2026-07-10T10:05:02Z",
  horizontal_accuracy_m: 5.5,
  vertical_accuracy_m: 8,
  speed_m_s: 1.2,
  heading_degrees: 184,
  accepted: true,
  rejection_reason: null,
  processing_version: "point-filter-v1",
} satisfies PointDTO;

const metricVersionExample = {
  distance_algorithm: "haversine-v1",
  elevation_algorithm: "smoothed-gain-v1",
  elevation_source: "device",
  moving_time_algorithm: "segment-time-v1",
  simplification_algorithm: "douglas-peucker-v1",
  calculated_at: "2026-07-10T12:30:00Z",
  point_sequence: 239,
} satisfies MetricVersionDTO;

const metricExample = {
  schema_version: 1,
  state: "canonical",
  distance_m: 8420.5,
  elapsed_time_s: 10920,
  moving_time_s: 9840,
  paused_time_s: 1080,
  elevation_gain_m: 621.4,
  elevation_loss_m: 118.2,
  highest_altitude_m: 910,
  lowest_altitude_m: 287,
  point_count: 240,
  version: metricVersionExample,
} satisfies MetricDTO;

const hikeExample = {
  schema_version: 1,
  id: "hike_01J2C63JSZYWP1KPY7SH1EH84J",
  client_hike_id: "a38f63c0-ad18-42b9-81d4-88d947a313b1",
  owner_id: "user_01J2C5P4GQZ6P2E7V0A1B2C3D4",
  route_id: "route_01J2C5R6MH7KFW2R7N2J8T6F2S",
  route_version: "route-geometry-v1",
  title: "Helvellyn Morning",
  notes: "Cloud cleared above the ridge.",
  lifecycle: "synced",
  start_time: "2026-07-10T09:25:00Z",
  end_time: "2026-07-10T12:27:00Z",
  metrics: metricExample,
  latest_sequence: 239,
  terrain_tags: ["ridge", "fell"],
  created_at: "2026-07-10T09:25:00Z",
  updated_at: "2026-07-10T12:30:00Z",
} satisfies HikeDTO;

const typedExamples = {
  CoordinateDTO: coordinateExample,
  UserDTO: userExample,
  RouteDTO: routeExample,
  PointDTO: pointExample,
  MetricVersionDTO: metricVersionExample,
  MetricDTO: metricExample,
  HikeDTO: hikeExample,
};

describe("canonical v1 domain contract", () => {
  it("matches the language-neutral model fields", () => {
    const manifestFields = Object.fromEntries(
      Object.entries(contract.models).map(([name, model]) => [name, model.fields])
    );
    const manifestNullableFields = Object.fromEntries(
      Object.entries(contract.models).map(([name, model]) => [name, model.nullable_fields])
    );

    expect(DOMAIN_V1_FIELDS).toEqual(manifestFields);
    expect(DOMAIN_V1_NULLABLE_FIELDS).toEqual(manifestNullableFields);
  });

  it("matches the language-neutral enum values", () => {
    expect(DOMAIN_V1_ENUMS).toEqual(contract.enums);
    expect(DOMAIN_V1_SCHEMA_VERSION).toBe(contract.version);
  });

  it("type-checks the same representative values in TypeScript", () => {
    expect(typedExamples).toEqual(contract.examples);
  });

  it("preserves zero altitude and represents unknown altitude as null", () => {
    const seaLevel = { lat: 0, lng: 0, altitude: 0 } satisfies CoordinateDTO;
    const unknown = { lat: 0, lng: 0, altitude: null } satisfies CoordinateDTO;

    expect(seaLevel.altitude).toBe(0);
    expect(unknown.altitude).toBeNull();
  });

  it("does not expose the legacy alt key", () => {
    // @ts-expect-error The canonical wire contract uses altitude, never alt.
    const legacy = { lat: 0, lng: 0, alt: 0 } satisfies CoordinateDTO;

    expect(legacy.alt).toBe(0);
  });

  it("keeps legacy compatibility inside the map adapter without losing zero coordinates", () => {
    expect(transformPath([{ lng: 0, lat: 0, altitude: 0 }])).toEqual([[0, 0, 0]]);
    expect(transformPath([{ lng: -3, lat: 54, alt: 290 }])).toEqual([[-3, 54, 290]]);
  });
});
