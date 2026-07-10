# ADR-017: Canonical v1 domain contracts

- **Status:** Accepted
- **Date:** 2026-07-10
- **Decision owners:** CTO / Principal Architect
- **Work order:** PATH-006, GitHub issue #11
- **Related audit decisions:** ADR-004, ADR-006, ADR-007, ADR-011 in the CTO audit

## Context

Pathify currently has no cross-platform domain contract. The mobile client uses `alt` while the backend uses `altitude`; a broad `HikeSummary` type represents recorded hikes, planned routes, curated routes, and activity rows even though the API returns different fields; the completed-hike request includes values the legacy Pydantic model ignores; and identifiers, duration, metric versions, and coordinate shapes vary by subsystem.

This is a data-loss boundary, not a naming cleanup. Every later persistence, sync, statistics, route, and unit task depends on deciding the durable shapes before those systems store or exchange more data.

The current `/hike`, `/users`, and `/editor` endpoints predate v1 and are not declared canonical by this ADR. PATH-007 owns adopting strict contracts and bounds at API routes. PATH-037 owns persistence of canonical completed-hike metadata and metric versions.

## Decision

### One versioned contract, three checked representations

`contracts/v1/domain-contract.json` is the language-neutral v1 field, enum, example, and wire-convention manifest. `server/schemas/v1/domain.py` is the Pydantic runtime representation. `pathify-app/types/contracts/v1.ts` is the TypeScript representation. Contract tests fail when model fields or enum values diverge from the manifest, and representative DTOs must round-trip through Pydantic without losing values.

This small checked contract is preferred to adding a schema-generation toolchain before the repository has a stable CI baseline. Generation from OpenAPI may replace the mirrored TypeScript representation later, provided the manifest compatibility test remains at the published boundary.

### Wire conventions

- Top-level DTOs use `schema_version: 1` and snake_case JSON names.
- Identifiers are opaque strings. Client hike and route identifiers are stable UUID strings; the server identifier is nullable until acknowledgement.
- Timestamps are UTC RFC 3339 strings on the wire and timezone-aware datetimes in Python.
- Numeric storage and transport use SI units: metres, seconds, metres per second, and degrees. User `units` is a display preference and never changes stored values.
- Domain coordinate objects use `{lat, lng, altitude}`. Only map-library adapters use `[lng, lat, altitude]`.
- `altitude: null` means unknown. Zero is a valid altitude and must never be substituted for missing data.
- Nullable fields are present with `null`; absence is not given a second meaning in v1.

### Domain boundaries

- `CoordinateDTO` is geometry only. It intentionally has no timestamp, so planned routes never fabricate an observation time.
- `PointDTO` is an observed hike point. It preserves stable IDs, device session, sequence, segment, observed and received time, accuracy, motion fields, and processing outcome/version.
- `RouteDTO` owns planned geometry and estimates. It is separate from a private recorded hike and carries explicit source, visibility, geometry version, and client identity.
- `HikeDTO` owns lifecycle, private owner, optional planned-route reference, notes, timestamps, versioned metrics, and the latest point sequence. It does not embed the raw point log.
- `MetricDTO` distinguishes provisional from canonical results and carries SI values plus an explicit `MetricVersionDTO`. Algorithm changes create a new version; they do not silently overwrite the meaning of historical values.
- `UserDTO` contains account/profile and display preference fields. Favourite membership, consent records, sessions, and provider credentials are separate concerns and are not embedded.

These DTOs represent authenticated/private domain data. Public Live Share requires a separate minimum-publication DTO and must not serialize `HikeDTO` or `PointDTO` directly.

### Lifecycle vocabulary

The canonical hike lifecycle is `draft`, `preparing`, `recording`, `paused`, `interrupted`, `completed_local`, `sync_pending`, `synced`, `start_failed`, `discarded`, or `deleted`. GPS health, connectivity, storage health, and Live Share remain orthogonal state dimensions rather than additions to this lifecycle enum.

## Alternatives considered

### Keep the current schemas and rename `alt`

Rejected. It leaves incompatible route, activity, hike, and metric shapes and makes SQLite/outbox/API work depend on accidental legacy payloads. The migration cost becomes much higher after durable local data ships.

### Use one large hike object with embedded points and route geometry

Rejected. It repeats the current growing-document problem, conflates planned geometry with observations, and makes summaries expensive. Points remain separately batched/persisted; hikes refer to their latest sequence and summary metrics.

### Make device metrics authoritative

Rejected. Devices must provide provisional feedback, but canonical metrics require retained points and explicit backend algorithm versions so they can be verified and reprocessed.

### Add Protobuf, GraphQL, or a new shared-package/code-generation platform now

Rejected for v1. The repository has one mobile client and one Python service, no established generation pipeline, and no demonstrated need for a new protocol or package registry. The checked manifest supplies the required drift protection at lower operational cost.

## Consequences

- New v1 persistence and APIs have an explicit contract to implement without deriving schemas from UI state or legacy Mongo documents.
- Existing pre-v1 endpoints require deliberate adapters; they must not be relabelled v1 by path alone.
- Full unknown-field, length, list, body, and range enforcement remains PATH-007. Canonical DTOs reject extra keys now so contract tests cannot hide misspellings.
- Mongo validation/migration remains PATH-008; local SQLite records remain PATH-013/PATH-014; idempotent client identity remains PATH-030; completed-hike persistence remains PATH-037; display conversion remains PATH-043.
- Adding a field or enum value is a contract change: update the manifest, Python, TypeScript, compatibility policy, and tests together. Breaking changes require a new schema version.
- Legacy `alt` is accepted only inside explicit compatibility/map adapters. New producers emit `altitude`.
