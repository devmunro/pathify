# Pathify Master Project Management & Engineering Dashboard

This document serves as the master coordination dashboard for the Pathify project. It aligns the [PATHIFY_CTO_AUDIT.md](file:///c:/Users/jerry/Documents/MAIN/2026/Pathify/docs/PATHIFY_CTO_AUDIT.md) roadmap with the development workflows of multiple AI engineers.

> **Status note (2026-08-17):** the numerical dashboard below is the original issue-generation snapshot and is not live implementation evidence. Use [`MVP_COMPLETION_AUDIT.md`](MVP_COMPLETION_AUDIT.md) and GitHub milestone state for current completion/deferral evidence.

---

## 1. Project Milestones

The Pathify project is organized into seven sequential milestones, matching the CTO audit recommendations exactly:

*   **Milestone 0: Location Safety and Data Integrity Foundation (M0)**
    *   *Objective:* Stop active track disclosure, align build dependencies, and define DTO boundaries before code updates.
    *   *Scope:* PATH-001 to PATH-012.
*   **Milestone 1: Durable Active Hike Recorder (M1)**
    *   *Objective:* Move location tracking out of volatile React state into a transactional local SQLite database.
    *   *Scope:* PATH-013 to PATH-026.
*   **Milestone 2: Idempotent Offline Sync and Backend Recording Ingest (M2)**
    *   *Objective:* Upload points in bounded batches through a transactional outbox with guaranteed server-side idempotency.
    *   *Scope:* PATH-027 to PATH-036.
*   **Milestone 3: Truthful Completion, Activity, Statistics, and Data Rights (M3)**
    *   *Objective:* Unify hike metrics calculation on the backend and implement user rights (GDPR exports, deletion cascades).
    *   *Scope:* PATH-037 to PATH-046.
*   **Milestone 4: Honest Route Guidance and Offline Maps (M4)**
    *   *Objective:* Build monotonic distance-along-route tracking and local Mapbox route-corridor offline caching.
    *   *Scope:* PATH-047 to PATH-056.
*   **Milestone 5: Safe Live Share V1 (M5)**
    *   *Objective:* Deliver bearer sharing capability with hashed tokens, automatic expirations, and explicit freshness states.
    *   *Scope:* PATH-057 to PATH-069.
*   **Milestone 6: Launch Hardening and Field Beta (M6)**
    *   *Objective:* Establish telemetry and alerts, deploy release pipelines, and run a 50-hike poor-signal physical beta.
    *   *Scope:* PATH-070 to PATH-080.

---

## 2. GitHub Labels Schema

The following labels are defined for issue tracking and filtering:

### Priority Labels
*   `priority:P0` - Critical launch blocker. Must be completed in the active sprint.
*   `priority:P1` - Secondary feature/improvement. Scheduled for sprint planning.
*   `priority:P2` - Non-blocking enhancement or debt. Deferred to post-launch.

### Engineer Level Labels
*   `engineer:junior` - Suitable for Luna (lightweight AI).
*   `engineer:mid` - Suitable for Terra Medium.
*   `engineer:senior` - Suitable for Terra High.
*   `engineer:architect` - Reserved for Sol Ultra.

### Platform Labels
*   `platform:frontend` - Web application interface/styling.
*   `platform:backend` - FastAPI application server logic.
*   `platform:mobile` - React Native/Expo client application.
*   `platform:api` - REST endpoint routes, DTOs, and controllers.
*   `platform:database` - MongoDB (backend) or SQLite (mobile) schemas.

### Area Labels
*   `area:gps` - Location observation, background tasks, and coordinate filters.
*   `area:recording` - Tracking state machine, pause/resume, and crash recovery.
*   `area:sync` - Transactional outbox queues and synchronization.
*   `area:route-planning` - Route creation, snapping, and guidance progress.
*   `area:live-share` - Sharing sessions, anonymous viewer layouts, and reactions.
*   `area:auth` - Authentication, sessions, and scope validation.
*   `area:ui` - General styling, screens, maps, and UX controls.
*   `area:testing` - Simulators, harnesses, and E2E scripts.
*   `area:documentation` - Markdown runbooks, legal, and setup files.
*   `area:security` - Token hashing, encryption, logging scrub filters, and GDPR cascades.
*   `area:observability` - Crash reporting, dashboards, metrics, and logs.
*   `area:release` - CI pipelines, EAS builds, CD scripts.

### Status Labels
*   `status:blocked` - Dependency task is not yet completed.
*   `status:ready` - Requirements clear, dependencies met, ready to start.
*   `status:in-progress` - Actively being worked on by an engineer.
*   `status:review` - Undergoing PR review or verification testing.
*   `status:complete` - Merged to main and verified in integrated environment.

---

## 3. Dependency Graphs

### Milestone 0: Location Safety and Data Integrity Foundation
```mermaid
flowchart TD
    PATH-001[PATH-001: Remove nearby API]
    PATH-002[PATH-002: Disable legacy share]
    PATH-003[PATH-003: Remove fake UI claims]
    PATH-004[PATH-004: Align Expo dependencies]
    PATH-005[PATH-005: Fix TypeScript imports]
    PATH-006[PATH-006: Define DTO schemas]
    PATH-007[PATH-007: Enforce API body limits]
    PATH-008[PATH-008: DB Migrations/Indexes]
    PATH-009[PATH-009: Fix TTL and Cheer bugs]
    PATH-010[PATH-010: Scrub telemetry logs]
    PATH-011[PATH-011: Setup CI build checks]
    PATH-012[PATH-012: Add Mongo container to CI]

    PATH-004 --> PATH-005
    PATH-004 --> PATH-011
    PATH-005 --> PATH-011
    PATH-006 --> PATH-007
    PATH-006 --> PATH-008
    PATH-008 --> PATH-009
    PATH-008 --> PATH-012
```

### Milestone 1: Durable Active Hike Recorder
```mermaid
flowchart TD
    PATH-013[PATH-013: SQLite Setup]
    PATH-014[PATH-014: Local DB Tables]
    PATH-015[PATH-015: State Machine]
    PATH-016[PATH-016: Location Adapter]
    PATH-017[PATH-017: Background Ingestion]
    PATH-018[PATH-018: Coordinate Metadata]
    PATH-019[PATH-019: Filter Pipelines]
    PATH-020[PATH-020: Geodesic Calculations]
    PATH-021[PATH-021: Pause/Resume Segments]
    PATH-022[PATH-022: Atomic Start/Stop]
    PATH-023[PATH-023: Session Recovery]
    PATH-024[PATH-024: Navigate by Local ID]
    PATH-025[PATH-025: Warning UI Alerting]
    PATH-026[PATH-026: Simulation Harness]

    PATH-013 --> PATH-014
    PATH-014 --> PATH-015
    PATH-014 --> PATH-017
    PATH-015 --> PATH-016
    PATH-015 --> PATH-021
    PATH-015 --> PATH-025
    PATH-016 --> PATH-017
    PATH-017 --> PATH-018
    PATH-018 --> PATH-019
    PATH-019 --> PATH-020
    
    PATH-015 --> PATH-022
    PATH-016 --> PATH-022
    PATH-017 --> PATH-022
    PATH-018 --> PATH-022
    PATH-019 --> PATH-022
    PATH-020 --> PATH-022
    PATH-021 --> PATH-022
    
    PATH-022 --> PATH-023
    PATH-022 --> PATH-024
    PATH-014 --> PATH-024
    
    PATH-016 --> PATH-026
    PATH-023 --> PATH-026
```

### Milestone 2: Idempotent Offline Sync and Backend Ingest
```mermaid
flowchart TD
    PATH-027[PATH-027: Namespace Local Data]
    PATH-028[PATH-028: Outbox Tables]
    PATH-029[PATH-029: Serial Sync Worker]
    PATH-030[PATH-030: Client UUIDs/Idempotency]
    PATH-031[PATH-031: Point Batches Schema]
    PATH-032[PATH-032: Point Ingest Route]
    PATH-033[PATH-033: Acknowledgements]
    PATH-034[PATH-034: Queue Errors Dashboard]
    PATH-035[PATH-035: Logout Data Quarantine]
    PATH-036[PATH-036: Sync Offline Tests]

    PATH-027 --> PATH-028
    PATH-028 --> PATH-029
    PATH-028 --> PATH-035
    PATH-027 --> PATH-035
    PATH-018 --> PATH-031
    PATH-031 --> PATH-032
    PATH-029 --> PATH-033
    PATH-032 --> PATH-033
    PATH-033 --> PATH-034
    PATH-035 --> PATH-036
```

### Milestone 3: Truthful Completion, Activity, Statistics, and Data Rights
```mermaid
flowchart TD
    PATH-037[PATH-037: Summary Metadata Schema]
    PATH-038[PATH-038: Backend Calculation Metric]
    PATH-039[PATH-039: Durable Finish UI]
    PATH-040[PATH-040: Paginated API Summaries]
    PATH-041[PATH-041: UI Details Metrics]
    PATH-042[PATH-042: Consolidated Lifetime Stats]
    PATH-043[PATH-043: Locale settings]
    PATH-044[PATH-044: Owner Deletion Cascade]
    PATH-045[PATH-045: GDPR Purge/Export]
    PATH-046[PATH-046: Core Journey E2E Tests]

    PATH-037 --> PATH-039
    PATH-037 --> PATH-040
    PATH-040 --> PATH-041
    PATH-038 --> PATH-042
    PATH-040 --> PATH-042
    PATH-041 --> PATH-043
    PATH-037 --> PATH-044
    PATH-044 --> PATH-045
    PATH-045 --> PATH-046
```

### Milestone 4: Honest Route Guidance and Offline Maps
```mermaid
flowchart TD
    PATH-047[PATH-047: Fix Selected Route Loops]
    PATH-048[PATH-048: Degraded Planning Client]
    PATH-049[PATH-049: Planning Boundaries]
    PATH-050[PATH-050: SQLite Routes outbox]
    PATH-051[PATH-051: Monotonic Progress logic]
    PATH-052[PATH-052: Proximity warnings]
    PATH-053[PATH-053: Corridor Maps download]
    PATH-054[PATH-054: Caching size dashboards]
    PATH-055[PATH-055: Airplane Mode tests]
    PATH-056[PATH-056: Seed routes details]

    PATH-048 --> PATH-049
    PATH-049 --> PATH-050
    PATH-049 --> PATH-051
    PATH-051 --> PATH-052
    PATH-050 --> PATH-053
    PATH-053 --> PATH-054
    PATH-054 --> PATH-055
    PATH-055 --> PATH-056
```

### Milestone 5: Safe Live Share V1
```mermaid
flowchart TD
    PATH-057[PATH-057: Live Session DB]
    PATH-058[PATH-058: Expiry Token hashing]
    PATH-059[PATH-059: Compact location snapshots]
    PATH-060[PATH-060: CAS Terminated checks]
    PATH-061[PATH-061: Sharing rehydration]
    PATH-062[PATH-062: Server Freshness status]
    PATH-063[PATH-063: Outage layouts]
    PATH-064[PATH-064: Logs redact headers checks]
    PATH-065[PATH-065: Dynamic web redirect urls]
    PATH-066[PATH-066: Start/End Privacy Zones]
    PATH-067[PATH-067: DB Purge script jobs]
    PATH-068[PATH-068: Atomic cheers counters]
    PATH-069[PATH-069: Concurrency Load Tests]

    PATH-057 --> PATH-058
    PATH-058 --> PATH-059
    PATH-058 --> PATH-061
    PATH-059 --> PATH-060
    PATH-059 --> PATH-062
    PATH-062 --> PATH-063
    PATH-058 --> PATH-064
    PATH-059 --> PATH-066
    PATH-064 --> PATH-067
    PATH-061 --> PATH-068
    PATH-068 --> PATH-069
```

### Milestone 6: Launch Hardening and Field Beta
```mermaid
flowchart TD
    PATH-070[PATH-070: Crash trace redact filter]
    PATH-071[PATH-071: Dashboard charts]
    PATH-072[PATH-072: Backups recovery test]
    PATH-073[PATH-073: Identity keys rotation]
    PATH-074[PATH-074: Legal compliance review]
    PATH-075[PATH-075: Accessible layouts]
    PATH-076[PATH-076: Repeatable CD builds]
    PATH-077[PATH-077: 50 physical walks beta]
    PATH-078[PATH-078: Latency benchmarks]
    PATH-079[PATH-079: Disaster manual books]
    PATH-080[PATH-080: Go/No-go review]

    PATH-070 --> PATH-077
    PATH-071 --> PATH-077
    PATH-072 --> PATH-077
    PATH-073 --> PATH-077
    PATH-074 --> PATH-077
    PATH-075 --> PATH-077
    PATH-076 --> PATH-077
    PATH-077 --> PATH-078
    PATH-077 --> PATH-079
    PATH-079 --> PATH-080
```

---

## 4. Suggested Sprint Plan

### Sprint 1: Security Cleanup & Dependency Alignment (M0)
*   **Focus:** Remove public coordinates APIs, delete legacy share/demo code, clean up false UI claims, fix dependencies, and configure CI.
*   **Tasks:** PATH-001, PATH-002, PATH-003, PATH-004, PATH-005, PATH-010, PATH-011
*   **Duration:** 2 Weeks
*   **Risk:** Low
*   **AIs Required:** Terra Medium, Luna

### Sprint 2: DTO Schema Design & DB Setup (M0)
*   **Focus:** Define canonical v1 schemas (Pydantic and TypeScript), lock API inputs, set up MongoDB index migrations, and start Mongo containers in CI.
*   **Tasks:** PATH-006, PATH-007, PATH-008, PATH-009, PATH-012
*   **Duration:** 2 Weeks
*   **Risk:** Medium
*   **AIs Required:** Sol Ultra (Architect), Terra Medium

### Sprint 3: SQLite Storage & Local States (M1)
*   **Focus:** Set up Expo SQLite on mobile, design local tables schemas, write the orthogonal status machine, track pause segment boundaries, and code alerts UI.
*   **Tasks:** PATH-013, PATH-014, PATH-015, PATH-021, PATH-025
*   **Duration:** 2 Weeks
*   **Risk:** Medium
*   **AIs Required:** Terra High, Terra Medium

### Sprint 4: Background GPS & Spatial Filtering (M1)
*   **Focus:** Wrap TaskManager adapter, save background coordinates to database, preserve observed metadata, filter coordinates, and implement geodesic calculations.
*   **Tasks:** PATH-016, PATH-017, PATH-018, PATH-019, PATH-020
*   **Duration:** 2 Weeks
*   **Risk:** High
*   **AIs Required:** Terra High, Terra Medium

### Sprint 5: Session Recovery & Local Outbox (M1/M2)
*   **Focus:** Ensure atomic recording starts and rollbacks, recover active sessions on restart, partition SQLite data by user account ID, write local outbox table, and build GPS simulator test harness.
*   **Tasks:** PATH-022, PATH-023, PATH-024, PATH-026, PATH-027, PATH-028
*   **Duration:** 2 Weeks
*   **Risk:** High
*   **AIs Required:** Terra High, Terra Medium

### Sprint 6: Idempotent Synchronization Ingest (M2)
*   **Focus:** Build serial outbox worker, configure endpoint idempotency gates, split database documents into bounded point batches, code sync-reconciliation checks, design sync status dashboards, and test network-loss catchups.
*   **Tasks:** PATH-029, PATH-030, PATH-031, PATH-032, PATH-033, PATH-034, PATH-035, PATH-036
*   **Duration:** 2 Weeks
*   **Risk:** High
*   **AIs Required:** Terra High, Terra Medium

### Sprint 7: Summary Metadata & History (M3)
*   **Focus:** Backend summary metadata persistence, server geodesic re-computations, Finish UI durability, paginated summaries, and details rendering.
*   **Tasks:** PATH-037, PATH-038, PATH-039, PATH-040, PATH-041, PATH-042, PATH-043
*   **Duration:** 2 Weeks
*   **Risk:** Medium
*   **AIs Required:** Terra High, Terra Medium

### Sprint 8: GDPR Deletion & E2E Integration (M3/M4)
*   **Focus:** CASCADE deletions, secure account export JSON/GPX formats, E2E journey scripts, fix selected route loops, and add route planning limits checks.
*   **Tasks:** PATH-044, PATH-045, PATH-046, PATH-047, PATH-048, PATH-049
*   **Duration:** 2 Weeks
*   **Risk:** Medium
*   **AIs Required:** Terra High, Terra Medium

### Sprint 9: Monotonic Progress & Offline Maps (M4)
*   **Focus:** Offline routes SQLite cache, monotonic progress math, accuracy-aware proximity alerts, cache route-corridor Mapbox tile packages, cache size UI, and airplane mode test sweeps.
*   **Tasks:** PATH-050, PATH-051, PATH-052, PATH-053, PATH-054, PATH-055, PATH-056
*   **Duration:** 2 Weeks
*   **Risk:** High
*   **AIs Required:** Terra High, Terra Medium

### Sprint 10: Live Share Core & Token Hashing (M5)
*   **Focus:** Live Share schemas consolidation, token hashing, compact location snapshot generation, compare-and-swap (CAS) terminated updates locks, sharing recovery on start, and atomic cheers.
*   **Tasks:** PATH-057, PATH-058, PATH-059, PATH-060, PATH-061, PATH-068
*   **Duration:** 2 Weeks
*   **Risk:** High
*   **AIs Required:** Sol Ultra (Architect), Terra High, Terra Medium

### Sprint 11: Live Share Freshness & Privacy Zones (M5)
*   **Focus:** Location freshness classifiers (Live/Delayed/Stale/Offline), error layouts, dynamic URL redirects, coordinates redactions within privacy zones, data purges scripts, and live concurrency tests.
*   **Tasks:** PATH-062, PATH-063, PATH-064, PATH-065, PATH-066, PATH-067, PATH-069
*   **Duration:** 2 Weeks
*   **Risk:** High
*   **AIs Required:** Terra High, Terra Medium

### Sprint 12: Production Observability & Security (M6)
*   **Focus:** Crash reporting with telemetry PII scrubbing, launch metrics dashboards, backup/restore drills, key rotations, legal compliance (DPIA/GDPR), and WCAG outdoor accessibility audits.
*   **Tasks:** PATH-070, PATH-071, PATH-072, PATH-073, PATH-074, PATH-075
*   **Duration:** 2 Weeks
*   **Risk:** High
*   **AIs Required:** Sol Ultra (Architect), Terra High, Terra Medium

### Sprint 13: CD Release Pipelines & Field Beta (M6)
*   **Focus:** Repeatable build and rollback scripting, run 50 physical walks beta trials, performance benchmarking, publish technical recovery runbooks, and formal launch review.
*   **Tasks:** PATH-076, PATH-077, PATH-078, PATH-079, PATH-080
*   **Duration:** 2 Weeks + 6 Weeks beta tracking (Total 8 Weeks).
*   **Risk:** High
*   **AIs Required:** Sol Ultra (Architect), Terra High, Luna

---

## 5. Live Project Dashboard

### Overall Progress
*   **Completion Rate:** `0.0%` (0 / 80 Tasks Completed)
*   **Remaining Work:** 80 Tasks (Estimated ~324 engineer-days)
*   **Current Milestone:** Milestone 0: Location Safety and Data Integrity Foundation (M0)
*   **Current Sprint:** Sprint 1: Security Cleanup & Dependency Alignment (M0)
*   **Next Recommended Task:** [PATH-001] Remove anonymous personal `/hike/nearby` (P0 Blocker)

### Milestone Completion Breakdown

| Milestone | Total Tasks | Completed | In Progress | Blocked | Ready | Status % |
|---|---|---|---|---|---|---|
| **Milestone 0** | 12 | 0 | 0 | 6 | 6 | `0.0%` |
| **Milestone 1** | 14 | 0 | 0 | 14 | 0 | `0.0%` |
| **Milestone 2** | 10 | 0 | 0 | 10 | 0 | `0.0%` |
| **Milestone 3** | 10 | 0 | 0 | 10 | 0 | `0.0%` |
| **Milestone 4** | 10 | 0 | 0 | 10 | 0 | `0.0%` |
| **Milestone 5** | 13 | 0 | 0 | 13 | 0 | `0.0%` |
| **Milestone 6** | 11 | 0 | 0 | 11 | 0 | `0.0%` |

### Task Status Registry

*   **Completed (0):** None.
*   **In Progress (0):** None.
*   **Blocked (74):** PATH-005, PATH-007, PATH-008, PATH-009, PATH-011, PATH-012, PATH-013, PATH-014, PATH-015, PATH-016, PATH-017, PATH-018, PATH-019, PATH-020, PATH-021, PATH-022, PATH-023, PATH-024, PATH-025, PATH-026, PATH-027, PATH-028, PATH-029, PATH-030, PATH-031, PATH-032, PATH-033, PATH-034, PATH-035, PATH-036, PATH-037, PATH-038, PATH-039, PATH-040, PATH-041, PATH-042, PATH-043, PATH-044, PATH-045, PATH-046, PATH-047, PATH-048, PATH-049, PATH-050, PATH-051, PATH-052, PATH-053, PATH-054, PATH-055, PATH-056, PATH-057, PATH-058, PATH-059, PATH-060, PATH-061, PATH-062, PATH-063, PATH-064, PATH-065, PATH-066, PATH-067, PATH-068, PATH-069, PATH-070, PATH-071, PATH-072, PATH-073, PATH-074, PATH-075, PATH-076, PATH-077, PATH-078, PATH-079, PATH-080.
*   **Ready (6):**
    *   [PATH-001] Remove anonymous personal `/hike/nearby` (`platform:api`, `area:security`)
    *   [PATH-002] Disable/delete legacy hike sharing and production demo (`platform:live share`, `area:general`)
    *   [PATH-003] Remove fake weather/ratings/social/rank/offline/SOS claims (`platform:product`, `area:ui`)
    *   [PATH-004] Align Expo SDK dependencies and deduplicate React (`platform:mobile build`, `area:general`)
    *   [PATH-006] Define canonical v1 User/Route/Hike/Point/Metric DTOs (`platform:domain`, `area:general`)
    *   [PATH-010] Redact capability URLs, emails, and location from logs (`platform:observability`, `area:security`)
*   **Deferred / Cancelled (0):** None.

### Critical Blockers
*   **Build Baseline:** Mismatched Expo dependencies and React duplication (blocks pipeline creation PATH-011 and local DB integration PATH-013).
*   **DTO Schemas:** Canonical schemas contract (PATH-006) must be defined before implementing constraints (PATH-007), migration CLI (PATH-008), and SQLite mobile tables (PATH-013/PATH-014).
