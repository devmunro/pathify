# Pathify CTO takeover audit and production plan

**Audit date:** 10 July 2026  
**Repository state audited:** `develop` at `941dd19`, one commit ahead of `origin/develop`, plus the uncommitted working-tree changes listed below  
**Decision:** **Do not release Pathify to real hikers.** The current build is a visually developed, end-to-end prototype whose most important promises—durable GPS recording, offline continuity, and trustworthy Live Share freshness—are not yet reliable.

## 0. Executive verdict

Pathify is not an unfinished version of a production hiking platform. It is a coherent prototype shell around several disconnected or unsafe implementations:

- The navigation, branded mobile UI, Mapbox map, basic route drawing, authenticated APIs, owner checks, and simple Live Share page are real.
- The GPS recorder is not a dependable long-running subsystem. Normal recording miscalculates cumulative distance and elevation because the location callback captures stale React state. Background delivery has no durable write path. Crash recovery can replace the recovered route with one new point.
- Finishing a hike deletes the only recovery draft before save succeeds, then passes the entire track through route parameters.
- The generic offline mutation queue is not account-scoped or idempotent and can lose, duplicate, misclassify, or upload one user's location data under another account.
- Live Share is polling over a growing MongoDB document. It has no viewer freshness timestamp, expiry, revocation, sequence, monotonic terminal state, recoverable hiker session, or privacy configuration. A stale location can be labelled `LIVE HIKE` indefinitely.
- A public `/hike/nearby` endpoint exposes complete personal recorded tracks without authentication or publication consent.
- Product surfaces claim capabilities that do not exist: offline-ready routes without offline maps, trail snapping that is generic walking routing and silently becomes a straight line, fake weather, fake ratings/social participants, and an `SOS` control that only opens a share sheet.
- The client/server hike contract discards notes, duration, difficulty, completion state, and device-computed summaries. Activity then displays zero duration and labels miles as kilometres.

The strongest part is the mobile map experience and the amount of happy-path UI already connected. The weakest part is **truthfulness under failure**. A hiking application must become less confident when GPS, power, storage, connectivity, or the backend fail. Pathify currently does the opposite.

**Overall Production Readiness Score: 21/100.**

The next milestone must be **Location Safety and Data Integrity Foundation**. Freeze feature expansion until recording durability, ownership, schemas, offline sync, and truthful freshness states are in place.

## 1. Audit basis, evidence, and limitations

### 1.1 What was inspected

The audit covered every tracked source/configuration/test file in:

- `pathify-app/app`, `components`, `context`, `hooks`, `types`, `utils`, and tests;
- `server/routes`, `schemas`, `services`, `utils`, startup/configuration, and tests;
- root documentation, environment examples, EAS configuration, and GitHub Actions;
- the current Git history and working-tree diff.

The codebase is small enough that the major flows were traced directly rather than inferred from filenames.

### 1.2 Dirty-working-tree caveat

The following files were already modified before this audit and were not changed by it:

- frontend auth/cache hardening in `pathify-app/utils/api.ts`, `authStorage.ts`, and their tests;
- backend startup, proxy trust, auth error redaction, Google email verification, and associated tests;
- untracked `.env.example` and `review_report.md.resolved`.

These changes are part of the current filesystem state but are **not a committed or deployed baseline**. Where they improve a finding, the report says so explicitly.

### 1.3 Verification performed

| Check | Result | Interpretation |
|---|---|---|
| Backend tests | **38/38 passed** via `python server/run_tests.py` | Useful route/service coverage, primarily with fakes; not a production database or full deployment test. |
| Frontend tests, isolated run | **19/19 passed**, 6 suites | Minimal coverage. React emitted an `act(...)` warning. No recording, mapping, route, GPS, Live Share, or physical-device test exists. |
| Frontend tests under concurrent validation load | 2 timing failures | The isolated result is authoritative for pass/fail; the timing failure shows fragility, not a proven product bug. |
| TypeScript | **Failed** | Platform module imports are unresolved and the web Live Share `fitBounds` call is invalid. |
| Expo lint | 0 errors, 4 hook-dependency warnings | Not a launch gate alone, but the baseline is not warning-free. |
| Expo Doctor | **16/18 checks passed** | Duplicate React plus Expo SDK dependency mismatches, including `jest-expo` major mismatch. |
| Expo static web export | **Succeeded** | Bundle generation works. Dynamic `/live/{shareId}` hosting/rewrite is not configured in the repository. |
| Static Live Share direct-path browser check | `/live/demo` returned 404 on a normal static host | The export produces literal `live/[shareId].html` and an empty redirects file. A production rewrite/server deployment is required and **Not verified**. |
| Android/iOS physical recording | **Not verified** | No real-device walk, lock-screen, background, process-kill, battery-optimization, or reboot test was available. |
| Production Google OAuth | **Not verified** | Code and configuration path exist; a production sign-in was not performed. |
| Deployed Mongo collections/indexes/backups | **Not verified** | No migration manifest or database evidence exists in the repository. |
| Production policy URLs/app-store delivery | **Not verified** | URLs are optional environment variables; the CI only builds an Android APK. |

### 1.4 Status definitions

- **Not Started:** no usable implementation exists.
- **Mocked:** visible behaviour is static, fabricated, demo-only, or inert.
- **Prototype:** a happy path exists, but lifecycle and failure behaviour are incomplete or unsafe.
- **Partially Implemented:** multiple layers exist, but the end-to-end user outcome breaks.
- **Functionally Implemented:** the normal happy path is connected and usable.
- **Technically Complete:** contracts, persistence, failure handling, offline behaviour, security, tests, and operations are defined.
- **Production Ready:** field-tested, recoverable, observable, accessible, privacy-ready, and safe to trust outdoors.

No major Pathify journey is technically complete or production ready.

## 2. Current State Matrix

| Feature/system | Current status | Frontend | Backend | Database | Integration | Tests | Production readiness | Main problems | Recommended next action |
|---|---|---|---|---|---|---|---|---|---|
| Google authentication | Functionally Implemented | OAuth screen, secure native token storage, auth gating | Google ID-token verification and JWT issue | User documents | Connected | Some unit/route tests | Low | No refresh/revocation/session records; production flow **Not verified** | Keep for V1; add account identity uniqueness and session policy |
| Onboarding/consent | Not Started | OS prompts only | None | None | Disconnected | None | 0 | No staged location/background/live-share education | Add concise first-run and just-in-time consent flow |
| Discovery | Prototype/Mocked | Featured and nearby cards; search/filter/View All inert | Curated endpoints exist | `editor_routes` | Partly connected | Backend only | Low | First DB item is “featured”; fabricated ratings/difficulty/images; nearby cards inert | Remove fake controls/data; ship a small truthful curated catalogue |
| Personal recorded-hike discovery | Dangerous/Remove | Not a core client flow | Public `/hike/nearby` | Personal `hikes` | Publicly exposed | No abuse test | 0 | Complete private GPS tracks can be enumerated | Remove endpoint; separate private recordings from publishable routes |
| Route planning | Prototype | Tap waypoints, undo, generic walking routing, elevation, save | Saves planned route | `user_routes` | Happy path | None | Low | Effect loop on selected route; silent straight-line fallback; no route validation | Stabilise route state and label online/degraded routing honestly |
| Guided route | Prototype | Route overlay, remaining route, off-route badge | No navigation service | Reuses saved geometry | Partly connected | None | Low | Progress is vertex-based/non-monotonic; false trailhead seed; no persisted guidance | Distance-based monotonic progress and real start semantics |
| Saved routes/favourites | Partially Implemented | Tabs, cached reads, deletion | Owner-scoped endpoints and limits | User strings plus `user_routes` | Connected online | Some route tests | Low | Offline saves disappear; response contract mismatch; hard cap 10 | Add local read model and canonical DTOs |
| GPS recording | Prototype/Broken | React-context recorder | Completed-hike create/update | Embedded paths | End-to-end happy path appears wired | None | 0 | Stale closures corrupt metrics; no accuracy/speed/order handling | Replace with durable recorder service and append-only point log |
| Background recording | Prototype/Broken | Expo TaskManager emits in-process event | None during recording | None locally beyond whole draft | Disconnected when React is absent | None | 0 | No durable task write; batched points discarded; iOS mode **Not verified** | Background task writes every sample transactionally to SQLite |
| Pause/resume | Partially Implemented | Boolean and timer | No lifecycle events | Draft flag | UI only | None | Very low | OS tracking continues; paused movement is connected on resume | Persist segment boundaries and separate elapsed/moving/paused time |
| Crash recovery | Prototype/Broken | Whole draft restored | None | AsyncStorage JSON | Fragile | None | 0 | Recorder refs not restored; next point replaces route; finish has no recovery | Recover by local hike ID from database; test kill/relaunch |
| Finish/save | Partially Implemented/Broken | Rich summary/form | Create endpoint | `hikes` | Contract broken | None | 0 | Draft cleared before durable completion; full track in URL params | Persist local completed hike first, then navigate by ID |
| Activity/history | Prototype/Incorrect | Latest five and detail view | Latest five endpoint | `hikes` | Connected | No behaviour tests | Very low | Duration discarded; miles labelled km; fake participants; pending queue pollution | Canonical summaries, pagination, accurate lifetime aggregate |
| Long-term statistics | Mocked/Incorrect | Three totals and fake rank | Separate simple aggregate exists but unused | Derived from hikes | Inconsistent | Minimal service tests | 0 | Two sources of truth; no algorithm version; units wrong | Versioned canonical metrics and one aggregate API |
| Offline API reads | Partially Implemented | AsyncStorage cache | Normal API | Device cache | Connected | Some API tests | Low | Expired cache is still returned; freshness often lost; public live cache unsafe | Cache metadata plus explicit offline/stale UI; never cache live location as live |
| Offline mutation sync | Prototype/Unsafe | Global JSON queue | Normal endpoints | Device AsyncStorage | Connected opportunistically | Queue unit tests | 0 | No owner, idempotency, mutex, reconnect worker, dead letter, or durable acknowledgement | Replace with account-scoped outbox and idempotent server protocol |
| Offline maps | Not Started | Unused utility; settings says coming soon | None | Mapbox packs possible | Disconnected | None | 0 | “OFFLINE READY” badge is false | Build route-corridor download or remove claim |
| Live Share hiker | Prototype | Create/share/update/stop from Map screen | Session CRUD | `live_sessions` | Happy path | Backend route tests only | 0 | Screen timer, full-track uploads, no recovery/privacy/expiry/stale feedback | Rebuild after recording foundation with persistent share state |
| Live Share viewer web | Prototype | Anonymous map, polling, cheers | Public snapshot | `live_sessions` | Buildable; deployment route **Not verified** | None | 0 | No freshness, identity, ETA/progress, outage distinction, or safe old-link state | Compact no-store snapshot with explicit state and timestamps |
| Live Share reactions | Prototype/Disconnected | Viewer increments counter | Non-atomic counter update | Counter on session | Hiker never sees it | Minimal | 0 | Lost concurrent increments; no delivery to hiker | Atomic `$inc`; defer messages/viewer presence |
| Security controls | Partially Implemented | SecureStore native; bearer auth | Owner filters, startup checks, rate limits | No validators/migrations | Mixed | Some auth tests | Low | Public track disclosure, indefinite links, cross-account queue, logs contain capability paths | Complete P0 security milestone |
| Privacy/data rights | Not Started | Policy buttons only | No delete/export endpoints | Indefinite location retention | Disconnected | None | 0 | No retention, consent record, account/hike deletion, export, or Live Share history controls | DPIA/legal review plus deletion/export/retention implementation |
| Observability | Prototype | Development-only logger | Text logs and request IDs | None | Partial | None | Very low | No metrics, mobile crash reporting, alerting, latency, freshness, or sync telemetry | Add privacy-safe launch metrics and crash/error reporting |
| CI/release | Prototype | Android APK build | No backend CI/deploy definition | None | Incomplete | Build workflow runs no tests | Low | Typecheck fails; dependency mismatch; no iOS/web/backend/test jobs | Make checks mandatory before any production artifact |

## 3. End-to-end user journey audit

### 3.1 Verified navigation map

```text
/
├── unauthenticated → /auth/signin
├── authenticated + restored recording → /(tabs)/map
└── authenticated → /(tabs)/home

Explore
├── Quick Start → Map with auto-start
├── Featured route → Map with route JSON in params
├── Nearby route → inert
├── Search / Filter / View All → inert
└── Favourite → backend or queue

Map
├── direct recording
├── tap route planning → save modal
├── guided preview → recording
├── active recording → pause / share / finish
└── finish → /hike/finish with full path in params

Finish
├── save → backend or generic mutation queue → Activity
├── discard → Map
└── back → Map, but recording and draft are already ended

Anonymous viewer
└── /live/{shareId} → polling map and cheer button
```

### 3.2 New user: first open to first reviewed hike

| Step | Current behaviour | Friction/risk | V1 requirement |
|---|---|---|---|
| First open | Google sign-in screen | No product/safety/onboarding choice; guest discovery absent | Explain value and data use in under three screens |
| Account creation | Automatic on Google login | No terms/privacy acknowledgement evidence | Link notices and record applicable policy versions |
| Foreground location | Requested by Home immediately | Request precedes user intent and education | Ask when user invokes nearby/map, after rationale |
| Background location | Requested during `startRecording` | The high-friction OS prompt appears at the moment of commitment | Explain before the OS prompt and support foreground-only degraded mode truthfully |
| Notifications | Not requested/modelled | No check-in or Live Share update channel | Not required for recorder V1; required before notification features |
| Map introduction | None | Complex map controls appear without guidance | One contextual coach mark, not a long tutorial |
| Discover route | Only first featured card is dependable | Search/filter/nearby affordances lie | Small curated list with working detail and start actions |
| Select/plan | Sends JSON through route params | Selected-route effect can loop; no proper route-detail screen | Navigate by local/server route ID |
| Start hike | Immediate after permissions/GPS | Recorder reports active before OS tracking succeeds | `preparing` state and atomic start/rollback |
| Record | Map and stats appear live | Metrics can be wrong; recording can silently stop | Persistent status, gap detection, quality and storage indicators |
| Pause/resume | UI toggles boolean | Movement during pause may be counted as a connecting segment | Persist pause interval and begin a new segment on resume |
| Off route | Badge after repeated >40 m calculations | Accuracy ignored; no audio/haptic escalation; progress can jump | Accuracy-aware, monotonic deviation status |
| Finish | Stops task, clears draft, opens summary | Data is no longer durable/recoverable | Durable local completion before leaving active screen |
| Save | Backend or queue success toast | Backend silently discards fields; queue persistence can fail silently | Canonical DTO and acknowledged durable outbox |
| Review | Activity/detail show plausible cards | Duration/altitude/units can be wrong; generic image/social fiction | Accurate summary and recorded path only |

### 3.3 Returning user

What works:

- a stored authenticated session is restored;
- an `isRecording` draft routes the user back to Map;
- saved, activity, and cached content tabs exist.

What is missing or misleading:

- Home has no recent hike, next planned route, unsynced hike, or recovery card.
- Activity exposes five items and calls their aggregate lifetime-like totals.
- A pending completed hike is invisible when there is no prior activity cache.
- An unsaved Finish screen has no recovery path.
- Unit preference exists in the backend but kilometres, miles, metres, feet, and US dates are mixed.
- Continuing an unfinished recording can destroy its prior route on the next point.

### 3.4 Live Share hiker

Current path: start recording → tap a small share icon → create a session → open native share sheet → send entire current track every five seconds from a screen timer.

Broken/missing steps:

- no privacy, precision, expiry, or destination disclosure choice;
- no stable re-share/copy/manage surface;
- no viewer count or meaningful cheer reception;
- share ID is not persisted with the hike;
- no “last delivered to server” state;
- manual stop failure can clear local control anyway;
- an in-flight update can reactivate a stopped session;
- crash/background can orphan an indefinitely `is_live=true` record;
- finishing has no confirmed terminal handshake.

### 3.5 Live Share viewer

Current path: open anonymous link → see planned/recorded path, distance, elevation, `LIVE HIKE`/`HIKE ENDED`, and a cheer count.

The viewer cannot answer the safety-critical questions:

- Who is hiking, and is this the expected person?
- When was the location observed and when did the server receive it?
- Is it live, delayed, stale, offline, ended, revoked, or just temporarily unreachable?
- How much route remains, what is the approximate ETA, and is the hiker off route?
- Did the cheer reach the hiker?
- What does an old or leaked link reveal?

On web, a failed refresh clears an existing session and can turn a temporary outage into “not found.” On native, the generic API cache can retain an old `is_live=true` response and present it again. Both behaviours are unacceptable for safety-adjacent information.

## 4. GPS recording system deep review

### 4.1 Verified current lifecycle defects

1. **Cumulative metrics are not cumulative.** The location-listener effect only depends on `isRecording` and `isPaused` (`pathify-app/context/HikeContext.tsx:126-132`). Its callback reads captured `currentDistance`, `lastUpdateTime`, and `totalElevationGain` at lines 179, 185, and 198. Subsequent location updates generally calculate from stale state, so distance becomes approximately the latest segment and elevation fails to accumulate.
2. **Background points are not durable.** `TaskManager.defineTask` takes only `locations[0]` and emits `DeviceEventEmitter` (`HikeContext.tsx:16-27`). With no mounted listener, there is no write. Other batched points and source timestamps are discarded.
3. **Recovery overwrites the track.** The draft restores React state but not `lastLocation`, EMA state, or elevation history (`HikeContext.tsx:68-105`). The next point takes the first-point branch and calls `setRecordedRoute([[point]])` (`:222-230`).
4. **Start is not atomic.** `isRecording` becomes true before seeding and `startLocationUpdatesAsync` succeed (`:256-303`). The caller discards the promise (`hooks/useHikeRecording.ts:53`).
5. **Pause is cosmetic.** The OS task continues. Resume does not create a segment boundary, so the distance between pre-pause and post-resume locations can be counted.
6. **Finish destroys the recovery boundary.** `finishRecording` clears the draft (`HikeContext.tsx:318-328`) before navigation/save. The full route is then encoded into route params (`hooks/useHikeRecording.ts:64-78`).
7. **Draft writes are inefficient and racy.** Every elapsed-second update triggers a fire-and-forget full-route JSON rewrite (`HikeContext.tsx:107-124`), creating O(n) serialization each second and possible out-of-order completion.
8. **Stall detection cannot age by itself.** `Date.now()` is inside a memo whose dependencies do not change when GPS simply stops (`MapTabScreen.native.tsx:265-268`).
9. **Filtering is incomplete.** There is a two-metre threshold and smoothing, but no use of horizontal/vertical accuracy, provider timestamp, speed, heading, duplicate key, sequence, out-of-order handling, or impossible-movement rule.
10. **Only processed points survive.** Raw observations are discarded, so a corrected algorithm cannot reproduce authoritative statistics later.
11. **iOS background capability is not configured in the repository.** `app.json` enables Android background location, while the resolved iOS configuration contains no background-location mode. Actual iOS background operation is therefore **Not verified** and should not be promised.

### 4.2 Recommended state model

Do **not** make `Offline`, `GPS Degraded`, and `Recovering` mutually exclusive primary states. A hike can be recording, offline, GPS-degraded, and Live Sharing simultaneously. Model independent dimensions:

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> Preparing: user confirms start
    Preparing --> Recording: local session committed + OS task confirmed
    Preparing --> StartFailed: permission/GPS/task/storage failure
    Recording --> Paused: manual pause
    Paused --> Recording: resume creates new segment
    Recording --> Finishing: finish intent committed
    Paused --> Finishing: finish intent committed
    Finishing --> CompletedLocal: final local transaction succeeds
    Finishing --> Recording: finalisation rollback/retry
    CompletedLocal --> Syncing
    Syncing --> Synced: server acknowledgement
    Syncing --> PendingSync: offline/backoff
    PendingSync --> Syncing
    CompletedLocal --> Discarded: explicit confirmed discard
    StartFailed --> Draft
    Synced --> [*]
    Discarded --> [*]
```

Orthogonal status fields:

- `gps_health`: `good | degraded | unavailable`;
- `connectivity`: `online | offline | syncing | backoff`;
- `storage_health`: `healthy | low_space | write_failed`;
- `live_share`: `disabled | starting | active | ending | ended | revoked | expired | error`.

The UI derives one clear headline from these fields but never destroys the underlying states.

### 4.3 Source of truth and storage placement

| Data | In memory | AsyncStorage | Local SQLite | Backend | Realtime/public snapshot |
|---|---|---|---|---|---|
| Current display projection | Yes | No | Rebuildable | No | No |
| Raw GPS observations | Small working window | No | **Authoritative while active** | Accepted batches after sync | Never full raw record |
| Accepted/rejected flags | Working window | No | Yes, with reason/version | Accepted points + quality summary | Latest accepted point only |
| Lifecycle and pause events | Projection | No | **Authoritative** | Synced audit/lifecycle | Terminal/public status subset |
| Provisional metrics | Yes | No | Checkpointed | No | Compact latest summary |
| Canonical final metrics | Cache | No | Stored with version | **Authoritative after processing** | Approved public subset |
| Sync/outbox state | Queue projection | No | **Transactional outbox** | Idempotency acknowledgement | No |
| Settings/non-sensitive preferences | Optional | Yes | Optional | Account preferences | No |
| Live Share token | Memory only when needed | No | Encrypted/secure reference | Hashed token and session | Capability in viewer URL only |

Data that must never be lost without an explicit discard:

- local hike ID, owner ID, device session ID;
- every received raw location sample and original device timestamp;
- monotonic local sequence and segment ID;
- accuracy, altitude accuracy, speed, heading where supplied;
- recording/pause/resume/finish lifecycle events;
- last committed local point and last server-acknowledged sequence;
- finalisation intent and sync/idempotency keys.

### 4.4 Point ingestion pipeline

For each OS-delivered batch:

1. Persist **all** samples in one local transaction before doing heavy work.
2. Validate finite coordinates, latitude/longitude ranges, timestamp plausibility, and device-session ownership.
3. Assign a monotonic local sequence; preserve original observed time and local received time.
4. Detect exact duplicates by stable local point ID or device timestamp + coordinates; keep an audit flag rather than silently deleting evidence.
5. Sort calculations by sequence/observed time while retaining out-of-order arrival metadata.
6. Apply accuracy-aware filters. Never draw/count a point whose uncertainty exceeds the current rule without showing degraded quality.
7. Reject impossible segment speed/acceleration and large time gaps from distance, but keep the raw point and rejection reason.
8. Split at manual pause/resume and interruption gaps; do not connect segments.
9. Calculate provisional distance with Haversine/geodesic segments and a versioned algorithm.
10. Calculate moving time separately from wall-clock elapsed and paused time. Avoid auto-pause in V1; slow hiking makes it error-prone.
11. Smooth elevation over a window and use vertical accuracy/barometer where available. Backend recalculates final gain with the same versioned rules.
12. Update the local summary checkpoint and outbox atomically.

### 4.5 Lifecycle and failure behaviour

| Event | Required behaviour |
|---|---|
| Screen locks/app minimises | OS task continues writing locally; UI need not be mounted. |
| Process is killed | If the OS invokes the background task, it writes locally. On reopen, surface any gap; never imply uninterrupted tracking. Force-stop guarantees are platform-dependent and must be documented. |
| Device reboots | Preserve session and show “recording interrupted”; automatic restart is **Not verified** and should not be promised. |
| Connectivity lost | Recording is unchanged; outbox grows locally; Live Share freshness ages on the server. |
| Storage write fails | Raise a persistent critical banner/haptic, stop claiming healthy recording, retry safely, and preserve the last committed sequence. |
| GPS accuracy degrades | Continue raw capture, exclude/flag poor points, show degraded state and last reliable fix age. |
| App restarts | Load session, events, points, last sequence, segment, and share ID from SQLite; reconcile OS task state before showing `Recording`. |
| Finish tapped | Commit finish intent, stop tracker, calculate/checkpoint, create durable completed-local record, then navigate by local ID. |
| Upload fails | Remain `CompletedLocal/PendingSync`; user can review/export/retry. |
| Server receives duplicate batch | Unique idempotency key returns the prior acknowledgement; no duplicate points or hike. |

## 5. Live Share architecture deep dive

### 5.1 Current architecture

```text
Expo location task
  → DeviceEventEmitter
  → React HikeContext
  → Map-screen setInterval every 5 seconds
  → authenticated PATCH with the entire growing path
  → one Mongo live_sessions document
  → anonymous GET every 8 seconds
  → viewer renders the entire growing path
```

This is polling, not realtime infrastructure. The device is the active source of truth; Mongo holds a client-supplied snapshot; the eventual completed hike is a separate, unlinked record.

Verified defects:

- cumulative upload, write, and per-viewer download cost is O(n²) over a session;
- foreground React timers are not a reliable background uploader;
- failed updates are logged only and not queued;
- full snapshots have no sequence/version, so older requests can arrive last and move progress backwards;
- stop and update race because every update writes `is_live=true`;
- `updated_at` is stored but excluded from the public schema;
- stopping does not revoke access or remove history;
- tokens are UUIDv4 (adequate entropy) but never expire and are logged in request paths;
- old sessions and exact paths remain publicly retrievable;
- web/native UI derives “live” only from a Boolean;
- client sends `alt`, backend expects `altitude`, so Live Share point elevation becomes zero;
- cheers use read-then-`$set`, losing concurrent increments;
- legacy `/hike/hikes/{id}/share` and newer `live_sessions` are duplicated and incompatible;
- when `PUBLIC_SHARE_BASE_URL` is absent the backend returns a truthy relative `/live/{token}` and the mobile share flow can distribute that unusable relative link instead of its deep-link fallback;
- static web hosting for dynamic tokens is **Not verified**.

### 5.2 V1 architecture recommendation

Keep FastAPI and MongoDB. Do not add Kafka, Kubernetes, or a bespoke realtime cluster. Use idempotent point batches plus compact polling first.

```mermaid
flowchart LR
    GPS["OS GPS batch"] --> LDB["SQLite raw point transaction"]
    LDB --> FILTER["Versioned validation and metrics"]
    FILTER --> OUTBOX["Account-scoped outbox"]
    OUTBOX -->|"new point batches + sequence"| API["FastAPI ingest"]
    API --> BATCH["hike_point_batches"]
    API --> HIKE["hike summary"]
    API --> SNAP["compact live_share snapshot"]
    SNAP -->|"ETag / version polling"| VIEW["anonymous viewer web page"]
    VIEW --> STATE["Live / delayed / stale / offline / ended"]
```

Detailed flow:

1. The OS task writes the full batch locally, even with no React UI.
2. The local processor produces accepted points and provisional metrics without deleting raw evidence.
3. The outbox creates bounded point batches (for example 50–200 points) with `device_session_id`, `batch_id`, sequence range, and idempotency key.
4. `POST /v1/hikes/{hikeId}/point-batches` validates ownership, size, ordering, duplicates, terminal status, and coordinate quality.
5. A unique index makes retries return the previous acknowledgement.
6. The backend stores the accepted batch and atomically advances the hike's `last_sequence` and compact Live Share snapshot only if the version is newer.
7. The snapshot contains only approved public fields, latest accepted point, route progress, quality, observed time, server-received time, and monotonically increasing version.
8. The public viewer polls a compact endpoint every roughly 8–15 seconds with ETag/`If-None-Match`. Polling is sufficient for limited V1 fan-out.
9. Freshness is derived from **server received time**, not the persisted lifecycle Boolean.
10. SSE or managed realtime becomes justified only when measured polling latency/fan-out/cost is a problem.

### 5.3 Session and freshness states

Session lifecycle must be monotonic:

```text
active → ended
active → revoked
active → expired
```

No point-ingest endpoint may change that lifecycle. Use an expected-version/compare-and-set transition. Older updates after a terminal transition receive `409` or are ignored without changing public state.

Initial freshness thresholds to validate in field tests:

| Viewer state | Server received age | UI contract |
|---|---:|---|
| Live | 0–30 seconds | Green, “Updated N seconds ago” |
| Delayed | 31–120 seconds | Amber, explicitly delayed |
| Stale | 2–5 minutes | Red/amber, “Do not treat this as current” |
| Offline | Over 5 minutes | Grey/red, last known location and time only |
| Ended | Terminal end received | Completion time; no live pulse |
| Revoked | Token revoked | 410-style ended-access screen; no map history |
| Expired | Expiry reached | 410-style expired screen; no map history |

The server computes the state; the viewer also ages it locally between polls.

### 5.4 Failure matrix

| Failure | Hiker behaviour | Viewer behaviour | Server behaviour |
|---|---|---|---|
| Hiker loses signal | Continue local recording and outbox | Progress ages delayed → stale → offline | Keep last snapshot and received time; never fabricate heartbeat |
| Viewer loses signal | No effect | Show browser offline plus age of last fetched data; remove live styling | No effect |
| App backgrounds | Local OS task persists; bounded uploads where platform permits | Freshness reflects actual delivery | Accept idempotent catch-up |
| GPS becomes inaccurate | Raw capture continues; quality indicator degrades | Last reliable fix remains with warning | Reject/flag poor point from public current position |
| Battery low | Continue unless OS intervenes; show local warning | Do not expose battery in V1 | Battery data absent unless separately opted in |
| App crashes | Restore hike/share ID on reopen | Snapshot naturally becomes stale | Auto-expire after heartbeat/expiry rule |
| Backend unavailable | Queue locally; never claim delivered | Distinguish service outage from invalid token and retain aged snapshot in UI | Recover from durable database; alert on errors |
| Old link opened | N/A | Ended grace page or 410 revoked/expired; no indefinite exact history | Enforce expiry/retention |
| Hiker ends hike | Durable local finish then terminal API with retry | `Ended` only after server acknowledgement; otherwise stale | Terminal CAS; late points cannot reactivate |
| Hiker disables share | Persist revoke intent and retry | Access removed promptly | `revoked` terminal, token unusable |

### 5.5 Privacy and personal-safety controls

Required before launch:

- explicit opt-in each session and a clear statement that this shares precise location;
- default expiry and one-tap revoke; completed public views expire after a short product-defined grace period;
- hashed capability tokens at rest; token values excluded from application logs and analytics;
- no search/indexing: `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, and an equivalent page meta policy;
- `Cache-Control: no-store` for exact live-location APIs/pages;
- owner identity and internal IDs excluded from public payloads;
- optional approximate location and default start/end privacy zones (for example 200–500 m, validated with users);
- an explicit warning before sharing the planned destination;
- no battery disclosure in V1;
- clear invalid, revoked, expired, ended, outage, delayed, stale, and offline states;
- rate limits on public reads/reactions without retaining raw IP/token identifiers indefinitely;
- retention and deletion jobs with auditable outcomes.

Anonymous access is appropriate for V1 because it is the core value, but the link is a bearer capability. “Anyone with this link can see this session until [time]” must be product copy, not an implementation detail.

## 6. Route planning system

### 6.1 What actually exists

- map taps create waypoints;
- Mapbox Directions `walking` profile connects points;
- direct-line mode exists;
- the last segment can be undone;
- distance and a constant 4.5 km/h time estimate are computed;
- terrain elevation is sampled from the rendered map;
- title, description, manual difficulty, geometry, and estimates can be saved;
- saved/curated geometry can be reopened as a guided route.

This is a road-style walking waypoint prototype, not yet a hiking route planner.

### 6.2 Verified problems

- `useRoutePlanning.ts:46-59` has no timeout, cancellation, `response.ok` check, or token/config validation.
- Any routing failure silently returns a direct endpoint segment while the UI continues to say `SNAP TO TRAIL`.
- `isRouting` is not used to lock input; rapid taps can calculate from stale closures and append out of order.
- a selected route can cause a deterministic React effect loop because the effect sets a new `guidedRoute` and depends on callbacks that themselves depend on `guidedRoute` (`MapTabScreen.native.tsx:283-308`).
- saving does not require two distinct points or non-zero distance.
- undo sample counts do not exactly match the elevation sampling rule.
- progress is based on vertex index, not cumulative route distance (`MapTabScreen.native.tsx:333-336`), so uneven vertices distort percentage.
- nearest-segment progress can jump backwards or forwards at loops/crossings.
- a fixed 40 m off-route threshold ignores GPS accuracy.
- “Go To Trailhead” starts recording at a remote synthetic coordinate instead of guiding the user there.
- valid zero-valued latitude/longitude can become `undefined` because `transformPath` uses `||` (`utils/geo.ts:93-98`).

### 6.3 Strict V1 scope

Required:

- create a route with start, end, and optional waypoints;
- online walking routing labelled **Walking route**, unless the chosen provider can actually guarantee trail routing;
- explicit degraded/direct-line state on routing failure;
- validate finite geometry, at least two distinct points, maximum points/length, and plausible totals;
- save a route locally first and sync it to the account;
- open saved geometry and map tiles offline after an explicit download;
- route summary with distance, ascent, rough time, download status, and last update/source;
- start from current location or physically near the route start—never seed a false point;
- monotonic distance-along-route progress and accuracy-aware off-route state;
- route work recovery after crash or navigation.

Immediately after launch:

- GPX import/export with bounded parsing and clear data validation;
- route reversal;
- duplication;
- a real route-detail screen and search/filter when the catalogue warrants it.

Postpone to V2:

- automatic loop/out-and-back generation;
- draggable fine editing;
- surface/access/right-of-way analysis;
- alternative-route comparison;
- route version history and collaborative editing.

Hiking differs from road navigation because the route graph, access rights, seasonal closures, surfaces, steepness, sparse connectivity, and consequence of error are different. Do not call generic walking directions “trail routing.”

## 7. Offline-first review

### 7.1 Capability classification

| Feature | Must work offline | Partial offline is acceptable | Internet required |
|---|---:|---:|---:|
| Start/pause/resume/finish recording | **Yes** | No | No |
| GPS track and provisional stats | **Yes** | No | No |
| Crash recovery/review pending hike | **Yes** | No | No |
| Open a deliberately downloaded saved route | **Yes** | No | No |
| Map around a downloaded route | **Yes** | No | No |
| Undownloaded map tiles | No | Cached remnants only | Yes |
| Route geometry already saved | **Yes** | No | No |
| New route snapping | No | Direct planning only when explicitly selected | Yes |
| Discovery/search | No | Cached catalogue with visible age | Yes |
| Activity/history | No | Cached local/server summaries | Yes for refresh |
| Authentication | Existing valid session may continue | Token refresh deferred | First sign-in requires internet |
| Live Share | Local hike continues | Viewer sees last known state; catch-up later | Current delivery requires internet |
| Statistics | Local hike summary yes | Cross-device/lifetime cache | Server refresh requires internet |

### 7.2 Current sync defects

- `pathify_sync_queue` and `pathify_draft_hike` are global keys without user ownership.
- logout does not clear or quarantine the queue/draft.
- startup may process the queue before authentication and drop it on a 401.
- replay uses the currently stored bearer token, so User A's hike can upload to User B.
- enqueues use unguarded read-modify-write and can overwrite each other.
- multiple queue processors have no mutex and can replay the same request.
- random short IDs are not server idempotency keys.
- a server commit followed by a lost response can duplicate a hike.
- queue persistence errors are swallowed, while the API still returns `{queued: true}`.
- 4xx and exhausted retries are silently dropped and counted as synced.
- no automatic worker starts on normal reconnection while the app remains open.
- every queued mutation becomes a pending Activity hike, including favourites and deletes.
- offline planned routes are not added to the Saved read model.
- sensitive tracks/outbox payloads are plaintext whole JSON in AsyncStorage.

### 7.3 Recommended synchronisation protocol

Use SQLite tables sharing one transaction boundary:

- `hikes_local` — lifecycle, owner, route, provisional/final local summary;
- `location_points` — append-only raw/processed point facts;
- `hike_events` — start/pause/resume/finish/interruption;
- `outbox` — owner, entity, operation, idempotency key, payload version, attempts, next retry, last error, state;
- `server_ack` or fields on entities — server ID/version/last acknowledged sequence;
- local read models for Saved, Activity, and active hike.

Rules:

1. Generate stable UUIDs on the client; use the same ID on the server or map it exactly once.
2. Namespace every local record and outbox item by immutable account ID.
3. Never process an outbox until the authenticated account matches its owner.
4. Serialize the sync worker with a lease/mutex.
5. Commit local state and its outbox operation atomically.
6. Make every create/batch endpoint idempotent with unique keys.
7. Use exponential backoff with jitter and reachability/app-active triggers.
8. Keep terminal failures in a visible dead-letter state; never report them as synced.
9. Resolve conflicts by entity rule, not generic last-write-wins:
   - append-only point batches: unique batch/sequence;
   - terminal hike state: monotonic compare-and-set;
   - profile fields: server version + user choice on conflict;
   - favourite membership: idempotent add/remove operation;
   - route edits: immutable revision or expected version.
10. Validate checksums/counts after partial sync and retain local data until server acknowledgement plus retention window.

## 8. Maps and geospatial architecture

### 8.1 Current strategy

- native rendering: `@rnmapbox/maps` with Mapbox styles;
- web Live Share: MapLibre with public demo tiles;
- route geometry: arrays/GeoJSON-like objects;
- nearby lookup: MongoDB `2dsphere` on start points;
- elevation: Mapbox rendered-terrain queries;
- offline manager utility: present but unused;
- map attribution is disabled in several views; provider/licensing compliance is **Not verified**.

### 8.2 Recommended V1

- Keep Mapbox/native and MongoDB 2dsphere for the current catalogue scale.
- Standardise coordinate order at boundaries: domain DTO `{lat, lng, altitude}`; map adapter `[lng, lat, altitude]`.
- Validate all GeoJSON and centralise transformations.
- Store planned display routes as encoded polyline or bounded GeoJSON plus a geometry version.
- Store raw recordings in bounded point batches; derive a simplified display polyline for lists/sharing.
- Use Douglas–Peucker or an equivalent versioned simplifier for display, never as the only retained recording.
- Download a bounded corridor pack around a route, show size/progress/expiry, and verify it opens in airplane mode.
- Record elevation source/version. Terrain estimates and device altitude are not interchangeable.

Do **not** add PostGIS now. It becomes justified when Pathify needs complex spatial intersection, route-corridor search, trail-segment topology, map matching, spatial analytics across a large catalogue, or when Mongo query/consistency limits are measured. Likewise, custom vector tiles are justified only when provider cost/licensing, custom trail data, or offline distribution requires them.

GPX is an interchange format, not the canonical database model. GeoJSON is useful at API/map boundaries. Encoded polylines are useful for compact display transfer. None replaces a typed, versioned raw point record.

## 9. Statistics and hiking analytics

### 9.1 Verified current defects

- backend activity converts kilometres to `total_miles`, while UI labels it `KILOMETERS`;
- totals are computed from the five-item activity cursor, not all hikes;
- pending kilometres are added directly to the miles field;
- finish sends duration/difficulty/description/elevation/completion, but `HikeCreate` ignores them;
- saved hikes have no end time, so activity duration becomes zero;
- detail reads object points as arrays for maximum altitude, producing zero;
- calories are `distanceKm * 65`, which is not a defensible calculation;
- device and backend use different elevation paths and no algorithm version;
- only processed/smoothed points survive locally.

### 9.2 Calculation ownership

| Metric | During hike/on device | Backend finalisation | Store or derive |
|---|---|---|---|
| Distance | Provisional, responsive | Canonical recomputation | Store final + algorithm version |
| Elapsed time | From lifecycle events | Verify | Store start/end/events; cache summary |
| Paused time | From pause events | Verify | Store |
| Moving time | Provisional | Canonical from accepted points/rules | Store final + version |
| Current/average/max speed | Provisional | Canonical | Store final summary; raw points retained |
| Pace | Display derivation | Canonical summary | Derive from distance/moving time |
| Elevation gain/loss | Provisional smoothed | Canonical versioned calculation | Store final + source/version |
| Highest/lowest elevation | Provisional | Canonical | Store summary |
| Calories | Do not show in V1 | Postpone until inputs/model exist | Not stored now |
| Weekly/monthly/yearly totals | Local cache optional | Aggregate owner summaries | Derive initially |
| Personal records | No need during recording | Aggregate eligible completed hikes | Derive; cache later if measured |

Recommended `metric_version` fields:

- `distance_algorithm`;
- `elevation_algorithm` and elevation source;
- `moving_time_algorithm`;
- `simplification_algorithm` for display geometry;
- `calculated_at` and point sequence/version used.

When an algorithm changes, do not silently mutate historical numbers. Reprocess raw accepted points into a new metric revision, retain the old version for audit, and tell the product which revision is displayed. For V1, one active revision and a reprocessing job are enough; a complex event-sourcing platform is unnecessary.

## 10. Recommended domain model and database audit

### 10.1 Problems in the current model

- completed hikes, routes, and live sessions each embed similar but incompatible point shapes;
- `alt` versus `altitude` silently loses data;
- `ObjectId` and string identifiers are mixed;
- favourites live as strings on the user document, while routes are separate documents;
- personal hikes and discoverable routes are conflated by `/hike/nearby`;
- legacy and current sharing models coexist;
- live sessions are not linked to a hike;
- there are no schema validators or migration/version records;
- unbounded arrays risk document-size and rewrite cost;
- no deletion/retention relationships exist;
- current indexes do not support the primary owner/time queries.

### 10.2 V1 domain model

| Entity/collection | Purpose and important fields | Relationships/ownership | Lifecycle/retention |
|---|---|---|---|
| `users` | provider subject, normalised email, profile, units, status, policy versions | Owns all private data | Until account deletion/legal retention; unique provider subject |
| `routes` | owner/editor, visibility, title, description, bounded geometry, distance/ascent estimate, source/version, download metadata | Private user route or curated/published route; never inferred from hike | Soft-delete only if needed for sync; revisions after launch |
| `hikes` | client UUID, owner, lifecycle, route reference, timestamps, segment/event summary, canonical metrics/version, latest sequence | One owner; optional planned route | Active → completed/deleted; privacy retention applies |
| `hike_point_batches` | hike ID, device session, batch ID, sequence range, bounded typed points, checksum | Child of owner hike; unique `(hike, device_session, batch_id)` | Raw retention policy; cascades only through explicit account/hike deletion job |
| `live_share_sessions` | hike/owner IDs, token hash, active/terminal status, expiry, privacy settings, last observed/received time, compact snapshot/version, cheer count | Exactly one hike/owner; public capability view | Active → ended/revoked/expired; public data expires automatically |
| `consent_records` | user, purpose, policy version, action, time, platform | User-owned audit fact | Retain according to documented legal policy |
| `idempotency_records` (optional) | key, owner, operation, result reference, expiry | Supports create/finalise calls not covered by entity unique keys | Short bounded TTL using BSON dates |

Do not create a `GPSPoint` document per point. Batches balance idempotency, Mongo write volume, queryability, and document limits. Do not create `SavedRoute` as a duplicate entity; “saved” can be ownership/favourite membership. Do not create achievements or notifications until their product behaviour exists.

### 10.3 Required indexes

- unique `(provider, provider_subject)` and policy-defined unique normalised email;
- `hikes(owner_id, start_time desc)` and unique `(owner_id, client_hike_id)`;
- unique `hike_point_batches(hike_id, device_session_id, batch_id)`;
- `hike_point_batches(hike_id, first_sequence)`;
- `routes(owner_id, updated_at desc)` and curated visibility/location indexes;
- unique `live_share_sessions(token_hash)`;
- `live_share_sessions(owner_id, status, created_at desc)`;
- TTL on explicit BSON `expires_at` fields where deletion semantics are correct.

Avoid database cascades hidden in ODM configuration. There is no ODM now; implement explicit, idempotent deletion jobs that can be audited and retried.

## 11. API and backend review

### 11.1 Current strengths

- FastAPI routers/services are separated reasonably for the repository size;
- most private endpoints reload the database user and filter object plus owner;
- editor access is checked from the user record rather than a JWT role claim;
- Google audience and verified-email checks exist in the current working tree;
- production startup validates secrets, CORS/hosts, docs, dev auth, and public share URL;
- exception responses are mostly generic and request IDs exist.

### 11.2 Current API problems

- no `/v1` version boundary;
- personal hike lists return full tracks rather than summaries;
- no cursor pagination;
- no delete hike/account/export APIs;
- no request/idempotency key protocol;
- almost no string/list/body/route-size constraints;
- Pydantic silently ignores extra client fields, hiding contract drift;
- hike update appends then reloads/recalculates the full path;
- live update replaces the full path and trusts client metrics;
- no sequence, ordering, duplicate, device-clock, or terminal-state checks;
- one malformed historical document can fail an entire list;
- index creation occurs in every application worker startup;
- no database migration/schema-validation mechanism;
- readiness exposes exception text;
- public endpoints and live writes lack comprehensive rate/body limits;
- deployment timeouts/backups/restore are **Not verified**.

### 11.3 Recommended modular monolith

```text
server/
  modules/
    auth/
    users/
    routes/
    recordings/
    live_share/
    statistics/
    privacy/
  infrastructure/
    database/
    observability/
    rate_limit/
  api/v1/
```

This is organisational, not a microservice rewrite. Keep one deployable FastAPI application and one MongoDB database.

Recommended core endpoints:

```text
POST   /v1/auth/google
GET    /v1/users/me
PATCH  /v1/users/me
POST   /v1/users/me/export
DELETE /v1/users/me

POST   /v1/hikes                         # client UUID, idempotent
POST   /v1/hikes/{id}/point-batches      # bounded + sequenced
POST   /v1/hikes/{id}/pause
POST   /v1/hikes/{id}/resume
POST   /v1/hikes/{id}/finish             # expected version, idempotent
GET    /v1/hikes?cursor=...
GET    /v1/hikes/{id}
DELETE /v1/hikes/{id}

POST   /v1/routes
GET    /v1/routes?scope=mine|curated&cursor=...
GET    /v1/routes/{id}
PATCH  /v1/routes/{id}
DELETE /v1/routes/{id}

POST   /v1/hikes/{id}/live-share
GET    /v1/hikes/{id}/live-share         # owner management
POST   /v1/hikes/{id}/live-share/end
POST   /v1/hikes/{id}/live-share/revoke
GET    /v1/public/live/{capability}
POST   /v1/public/live/{capability}/cheer
```

Use strict schemas (`extra='forbid'` at external boundaries), bounded arrays/strings, canonical error codes, normalised pagination, and generic externally safe error messages.

## 12. Frontend and mobile architecture

The visual code has useful components/hooks, but the critical architecture boundary is wrong:

- `HikeContext.tsx` combines permissions, OS task lifecycle, filtering, metrics, timers, persistence, haptics, and UI state;
- `MapTabScreen.native.tsx` owns camera, route parsing/planning, navigation progress, recording orchestration, off-route logic, and Live Share;
- `MapControls.tsx` is roughly 967 lines and mixes presentation and operational behaviour;
- server cache, local durable state, recording state, and Live Share state have no explicit ownership;
- the recorder is mounted as part of a normal React provider and is not account-scoped;
- `ErrorBoundary` exists but is not wired to the root;
- map and live platform modules are unresolved by TypeScript;
- loading/error/offline states exist in normal screens but not in the safety-critical recorder/share protocol.

Recommended layers:

```text
UI screens/components
  ↓ observe/dispatch
feature controllers (recording, route guidance, live share)
  ↓
domain services/state machines
  ↓
SQLite repositories + transactional outbox
  ↓
platform adapters (Expo Location/TaskManager, SecureStore, Mapbox)
  ↓
typed API client
```

React should observe an active-hike service by local hike ID. It must not own the recorder's source of truth. Server state should use one explicit query/cache layer; durable local entities should be queried from SQLite; short-lived visual state remains in components.

## 13. Practical security audit

### 13.1 Critical

No verified remote code execution, database injection, or correctly configured production authentication bypass was found. That does **not** make the application safe to launch; the High findings expose sensitive location data or can mislead safety decisions.

### 13.2 High

| Finding | Realistic attack/failure scenario | Required fix |
|---|---|---|
| Anonymous full personal tracks via `/hike/nearby` | Sweep coordinates/radii to reconstruct homes, routines, and exact timestamped routes | Remove endpoint; only explicitly published/redacted route entities are discoverable |
| Stale Live Share labelled live | App dies or loses signal; family acts on an old point believing it is current | Server-derived freshness, timestamps, no-store, explicit states |
| Links cannot revoke/expire | Link leaks in chat/history and reveals exact route indefinitely | Hashed expiring capability, revoke/410, retention job |
| Stop/update reactivation race | In-flight PATCH writes `is_live=true` after stop | Lifecycle separate from point ingest; monotonic CAS |
| Cross-account offline replay | User A logs out with a queued track; User B logs in and uploads it | Immutable owner namespace and account-gated outbox |
| Finish/save data loss | Storage/network/app failure after draft clear permanently destroys a hike | Durable local completion before navigation/acknowledgement |

### 13.3 Medium

- Mongo rate-limit TTL stores Unix float rather than BSON Date, so records may never expire (`services/rate_limit.py:73-103`).
- Public/live/write endpoints have incomplete rate and request-body limits.
- JWTs are 18-hour symmetric bearer tokens without issuer/audience, rotation, server sessions, token ID, or revocation; `is_active` is not enforced.
- `APP_ENV` defaults to development; a missing/misspelled production value can enable dev auth/docs.
- Google identity queries by unnormalised email without a unique provider-subject index.
- request logs include full paths containing Live Share capability tokens; audit logs include email.
- precise tracks/outbox are plaintext in AsyncStorage.
- `/readyz` returns internal exception text.
- CORS production validation does not explicitly reject wildcard origins while credentials are enabled.
- schemas have weak length/range/time/list validation and Mongo arrays can grow toward document limits.

### 13.4 Low/not currently applicable

- CSRF is low relevance while authentication is an explicit bearer header and not ambient cookies.
- No file/GPX upload exists, so upload/XML/zip-bomb risk is future work, not a current finding.
- React text rendering provides normal escaping; no current stored-XSS path was proven.
- No SQL database is used, so SQL injection is not applicable. Mongo query inputs are mostly constructed from typed primitives; no direct query-operator injection was found.

### 13.5 Positive controls to preserve

- owner filters on private hikes and planned routes;
- database user reload for protected requests/editor role;
- native SecureStore token storage;
- adequate UUIDv4 unpredictability (lifecycle, not entropy, is the link flaw);
- startup validation and generic exception responses in the current working tree;
- auth/editor/cheer rate-limit intent and request IDs.

## 14. Privacy and legal readiness

This is a product/engineering readiness assessment, not legal advice.

Pathify tracks precise offline/online geolocation and a breach can create physical-safety harm. Current ICO guidance treats geolocation tracking combined with another high-risk criterion as a DPIA trigger and explicitly discusses risk of physical harm; Pathify should conduct and document a DPIA before public launch. See [ICO DPIA guidance](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/accountability-and-governance/data-protection-impact-assessments-dpias/examples-of-processing-likely-to-result-in-high-risk/) and [the ICO high-risk screening guidance](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/accountability-and-governance/data-protection-impact-assessments-dpias/when-do-we-need-to-do-a-dpia/).

The repository has no implementation for erasure, export/portability, retention, or access workflows. Current ICO guidance says privacy information should state retention periods/criteria and applicable individual rights; observed location data can fall within portability where the legal conditions apply. See [ICO privacy information requirements](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/individual-rights/the-right-to-be-informed/what-privacy-information-should-we-provide/), [right to erasure](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/individual-rights/individual-rights/right-to-erasure/), and [data portability](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/individual-rights/individual-rights/right-to-data-portability/). EU users are also subject to the corresponding GDPR framework; [the official EUR-Lex text](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A32016R0679) covers erasure, portability, data protection by design, and DPIAs.

Before launch, obtain professional UK/EU review and decide/document:

- controller identity/contact and target age policy;
- lawful bases separately for account service, recording, background location, Live Share, analytics, and marketing;
- whether consent is the appropriate basis for each purpose—do not use one blanket consent;
- just-in-time notices for background tracking and precise public sharing;
- processors, hosting regions, map/auth/crash/analytics vendors, international transfers, and contracts;
- retention for raw points, completed hikes, Live Share snapshots/tokens, logs, rate-limit identifiers, backups, and deleted accounts;
- user access, correction, deletion, restriction, objection, and portable export workflows;
- data-breach response, particularly link leakage/precise-location disclosure;
- children/vulnerable-user implications;
- analytics/cookie/SDK consent where applicable;
- map imagery/attribution and route-data licence obligations.

Engineering launch blockers:

- no account or hike deletion API;
- no export (JSON/GPX is a sensible user format);
- no consent/policy-version records;
- exact public history retained indefinitely;
- tokens/locations in logs and local plaintext;
- no retention jobs or deletion verification;
- optional privacy/terms URLs may be unset;
- no processor inventory or telemetry policy in the repository.

## 15. Reliability and failure analysis: Pathify Risk Register

| ID | Risk | User impact | Likelihood | Severity | Detection | Prevention | Recovery |
|---|---|---|---|---|---|---|---|
| R-01 | Recorder UI says active but OS task failed | Entire hike missing | High | Critical | Start acknowledgement metric; no-point timer | Atomic preparing/start rollback | Retry start; retain draft |
| R-02 | Stale closure corrupts distance/elevation | False stats; valid hike rejected | Certain in current design | Critical | GPS simulation golden traces | Durable processor with functional/versioned calculation | Recompute from raw points |
| R-03 | Background sample not persisted | Track gaps/loss | High | Critical | Sequence-gap metric; task-write telemetry | Task writes all batch points to SQLite | Surface gap; retain partial hike |
| R-04 | Crash recovery replaces route | Nearly all track disappears | High after crash | Critical | Kill/relaunch integration test | Rehydrate refs from DB or remove mutable refs as truth | Restore from append log |
| R-05 | Finish clears only durable copy | Completed hike lost | High | Critical | Finish-without-local-record invariant | Transactional completed-local entity | Resume pending completion |
| R-06 | Stale Live Share shown as live | Family misjudges safety | High | Critical | Freshness/stale session metric | Server received time and explicit thresholds | Age last point; never restore live badge from cache |
| R-07 | Public personal track enumeration | Stalking/home inference | High exposure if endpoint reachable | Critical | Anonymous API security test/log alert | Remove endpoint; publication model | Incident response, token/data review, notify as required |
| R-08 | Cross-account queue replay | Location disclosed to wrong account | Medium | Critical | Owner mismatch assertion/metric | Account-scoped DB/outbox | Quarantine; reassign only with authenticated original owner |
| R-09 | Duplicate hike after retry | Corrupt history/stats | High under poor signal | High | Duplicate client ID metric | Client UUID and idempotency | Merge/delete duplicate with audit |
| R-10 | Out-of-order Live Share update moves backwards | Viewer confusion | Medium | High | Rejected-version metric | Monotonic snapshot version | Keep latest accepted version |
| R-11 | Stop update reactivates share | Location remains exposed | Medium | Critical | Terminal transition test/alert | CAS terminal lifecycle | Revoke token; incident audit |
| R-12 | Straight line shown as trail route | User follows unsafe geometry | Medium | Critical | Routing-degraded telemetry | Explicit failure mode; no silent fallback | Warn/block start; retain waypoints |
| R-13 | Pause includes paused movement | Inflated path/distance | High | High | Pause simulation | Segment boundary on resume | Recompute excluding boundary |
| R-14 | Storage full/queue write swallowed | Silent loss after success toast | Medium | Critical | Storage-write failure telemetry | Propagate failure; local DB transaction/space check | Keep active record; export/retry |
| R-15 | Mongo document grows too large | Live/finish writes fail late | Medium on long hikes | High | Document-size/batch metrics | Bounded point batches | Split/migrate document; keep local source |
| R-16 | Backend/database outage | Save/share unavailable | Medium | High | Readiness, p95/error alerts | Timeouts, retry, restore drills | Local-first backlog; recover service |
| R-17 | GPS drift/impossible jumps | False distance/location | High | High | Rejection/accuracy metrics | Accuracy/speed/time filters with raw retention | Reprocess with new algorithm |
| R-18 | Fake SOS interpretation | User expects emergency contact | Medium | Critical | UX research/support incidents | Rename to “Share current location” or remove | Clear disclaimer; provide emergency guidance |
| R-19 | Old Live link leaks history | Long-term stalking/privacy | Medium | High | Expired-link tests and retention report | Expiry/revoke/privacy zones/no-store | Revoke/delete and audit access |
| R-20 | Metrics change after algorithm update | Trust/history disputes | Medium | Medium | Version distribution | Metric version/revisions | Reprocess transparently; preserve revision |
| R-21 | Dependency/build drift | Release build breaks unexpectedly | Medium | High | Doctor/type/build CI | Expo-aligned versions and lockfile `npm ci` | Pin/rollback known build |
| R-22 | No production telemetry | Failures stay invisible | High | High | This is the absence itself | Launch metrics/crash alerts | Support-driven recovery and postmortem |

## 16. Testing strategy

### 16.1 Highest-value tests first

1. A deterministic trace accumulates correct distance across 100 points; no stale state.
2. Every background-delivered point is committed when no React tree is mounted.
3. A batched callback persists every point, including out-of-order/duplicate metadata.
4. Pause/resume creates a segment boundary and excludes the gap movement.
5. Kill/relaunch restores the complete active route, sequence, time, and share ID.
6. Finish creates a durable local completed record before navigation; app kill on Finish loses nothing.
7. Storage failure never returns “saved locally.”
8. A 60-minute hike with 20 minutes offline uploads exactly once with no missing/duplicate points.
9. Logout/account switch cannot read or replay the previous owner's draft/outbox/cache.
10. Duplicate/lost-response point batches and hike creation are idempotent.
11. Stale Live Share is never labelled live.
12. End/revoke remains terminal when an older update finishes later.
13. Anonymous callers cannot retrieve any personal hike without a valid unexpired capability.
14. Concurrent cheers increment atomically.
15. Selected-route navigation renders once and does not loop.
16. Route-service failure cannot display a direct line as snapped/trail-routed.
17. Client/server contract preserves duration, notes, point altitude, end time, and metric version.
18. Units and lifetime totals are correct over more than five hikes.

### 16.2 Test layers

| Layer | What to test |
|---|---|
| Unit | coordinate/time validation; Haversine; accuracy/speed filters; elevation smoothing; moving time; state reducers; freshness classifier; progress projection; metric version fixtures |
| Local integration | SQLite transactions; TaskManager adapter; crash recovery; outbox mutex; owner namespace; storage full/corruption; local read models |
| API | strict validation; auth; every ownership boundary; idempotency; pagination; terminal CAS; expiry/revoke; body limits; headers |
| Database integration | Real Mongo indexes/uniqueness/TTL dates; concurrent auth creation; atomic cheer; duplicate batches; delete/retention jobs |
| Mobile component | permission education; preparing/degraded/offline/storage states; accessible labels/targets; Finish recovery; pending sync UX |
| End-to-end | sign in → plan/download → record → pause → offline → finish → sync → activity/detail; hiker → anonymous viewer → stale/end/revoke |
| GPS simulation | urban drift, mountain switchbacks, slow ascent, stationary jitter, tunnel/gap, impossible teleport, poor altitude, clock rollback, out-of-order batch |
| Physical field | Android/iOS foreground, screen lock, background, process kill, low-power mode, battery optimisation, 2–8 hour walks, poor signal |
| Load/realtime | 6–12 hour tracks, multiple viewers, poll conditional responses, catch-up batches, database outage/recovery |

CI must run lint with zero warnings, TypeScript, frontend tests, backend tests, database integration tests, and a web export before building artifacts. Nightly or pre-release jobs can run emulator and load suites. Physical field evidence cannot be replaced by unit coverage.

## 17. Observability and production monitoring

Current observability is request IDs and text logs. Mobile production logging is effectively absent. Do not launch without privacy-safe crash/error reporting and a small metrics dashboard.

### 17.1 Launch metrics—the genuinely small set

1. **Recording start success rate**: OS task + first local point within threshold.
2. **Recording completion durability rate**: finish intents that reach `CompletedLocal`; separately, server-sync success and oldest pending age.
3. **GPS gap/quality rate**: active minutes with no accepted point, plus rejection reason distribution.
4. **Completed-hike save failure/duplicate rate**: local and server.
5. **Live Share freshness**: delivery latency p50/p95 and percentage of active sessions delayed/stale/offline.
6. **API health**: error rate and p95 latency by normalised route, plus database readiness.

Secondary operational metrics: outbox retry/dead-letter count, point-batch idempotent replay count, public 404/410/rate-limit rate, app crash-free recording sessions, and offline-map download/open failures.

### 17.2 Required telemetry rules

- structured JSON logs with normalised route names and request IDs;
- no coordinates, capability tokens, full URLs, raw emails, or full IPs in general logs;
- crash reports scrub route params, auth headers, and AsyncStorage/SQLite payloads;
- alert on recording/save regressions, stale-share rate, oldest outbox age, API error/latency, and database readiness;
- record algorithm/app/API versions with metrics;
- retention and access controls for telemetry itself;
- backup/restore and deletion-job reports, not just “backup enabled.”

## 18. Performance and scalability

The near-term problem is not request count alone; it is full-track transfer and document replacement.

Assumption for order-of-magnitude planning only: 1% of users Live Sharing concurrently, three viewers each, five-second hiker writes, eight-second viewer polls.

| Total users | Active shares | Hiker writes/sec | Viewer reads/sec | Current architecture assessment |
|---:|---:|---:|---:|---|
| 100 | 1 | 0.2 | 0.38 | Request count trivial; correctness blockers dominate |
| 1,000 | 10 | 2 | 3.75 | Serviceable after correctness fixes |
| 10,000 | 100 | 20 | 37.5 | Full-document paths/missing indexes visibly costly |
| 100,000 | 1,000 | 200 | 375 | Current Live Share/list APIs unsuitable |
| 1,000,000 | 10,000 | 2,000 | 3,750 | Requires measured ingest/fan-out/cache redesign |

What will break first:

1. recording correctness/data loss—before scale;
2. full-track Live Share bandwidth and Mongo rewrites;
3. Mongo document limits on long sessions;
4. owner lists returning every full path;
5. map tile/routing cost and provider limits;
6. missing indexes/stat aggregation at larger histories.

Expensive-to-reverse decisions to get right now:

- stable client IDs and idempotency;
- point sequence/batch schema;
- separation of personal hikes, routes, and public sharing;
- metric algorithm versioning/raw point retention;
- Live Share token/privacy/terminal lifecycle;
- local database as active source of truth.

Postpone pub/sub, SSE, PostGIS, vector-tile infrastructure, statistics warehouses, and microservices until metrics justify them.

## 19. Product gaps and competitor-level thinking

### 19.1 Real-hiker gaps worth solving

| Problem | Recommendation | Timing |
|---|---|---|
| Poor signal | Durable offline recording, map/route download, explicit sync/share age | Launch |
| Battery anxiety | Sampling/batching policy, screen-off operation, local battery warning | Launch; no viewer battery sharing |
| Route deviation | Accuracy-aware deviation and remaining route | Launch for guided routes |
| “When should I be back?” | Optional expected finish/check-in, with careful non-emergency framing | Immediately after launch |
| Weather changes | Timestamped/provenance weather and offline last update | V2; remove fake weather now |
| Emergency uncertainty | Rename current SOS; later nominated contacts/check-in escalation after legal/product design | Current removal; V2 system |
| Route suitability | Honest distance/ascent/difficulty and later surface/accessibility data | Basic launch; rich V2 |
| GPX ecosystem | Safe import/export | Immediately after launch |
| Group hikes/gear | Only after core reliability | Long-term/distraction now |

### 19.2 Product identity

Pathify currently lacks meaningful differentiation. Attractive styling, generic walking routing, recording, and an early polling share page are table stakes or prototypes, not a defensible identity.

The credible identity is:

> **Pathify is the hiking app that honestly tells the hiker and their family what is known, what is delayed, and what remains safe offline.**

Potential core advantage:

- recording integrity in poor signal;
- explicit uncertainty rather than a false green dot;
- anonymous Live Share designed around privacy and stale-state truth;
- seamless local-first recovery.

Table stakes:

- reliable recording/pause/finish;
- saved route geometry and offline map access;
- accurate summaries/history;
- authentication/data controls;
- basic planning/guidance.

Distractions now:

- achievements/rank;
- fake or premature social/group features;
- broad competitor-style discovery marketplace;
- advanced 3D polish at the expense of reliability;
- messaging/notifications before Live Share state is safe;
- calorie estimates without a model.

## 20. Technical debt audit

### Immediate

| Debt | Why it matters / consequence if ignored | Fix |
|---|---|---|
| Stale recorder closures | Corrupts the core activity | Replace calculation ownership; short-term patch only as containment |
| Non-durable background task | Loses wilderness data | SQLite task writes |
| Finish draft deletion | Irrecoverable completed hikes | Durable completed-local transaction |
| Public personal nearby API | Precise-location disclosure | Remove now |
| Cross-account generic queue | Privacy/data corruption | Account-scoped outbox |
| Client/server DTO drift | Silent data loss and false UI | Strict canonical schema |
| Live Share no freshness/expiry | Safety/privacy harm | Rebuild lifecycle/snapshot |
| Route effect loop/silent fallback | Broken/unsafe guidance | Stabilise IDs/state and degraded mode |
| TypeScript failures/Expo mismatch | Build/test unpredictability | Align SDK packages and type resolution |

### Before launch

- split `HikeContext` and `MapTabScreen` into recorder, guidance, and share controllers;
- remove full routes from navigation params and list responses;
- add database schema/index migrations;
- fix rate-limit TTL date, atomic cheer, and production config guards;
- add pagination, deletion/export, retention, and policy/consent records;
- centralise units, coordinate adapters, and metric versions;
- wire root error/crash reporting and privacy-safe observability;
- validate offline map provider/licensing and test route packs;
- remove fake content and add accessibility metadata/minimum targets;
- consolidate legacy/current share systems.

### After launch

- factor shared native/web Live Share data controller;
- route revisions/duplication/reversal;
- richer statistics materialisation;
- trail-specific routing and surface data;
- managed realtime/SSE only if polling metrics justify it.

### Acceptable debt

- modular monolith rather than microservices;
- MongoDB rather than PostGIS at current query complexity;
- conditional polling rather than WebSockets for limited V1;
- a constant rough duration estimate when clearly labelled;
- a small curated catalogue rather than comprehensive discovery.

Do not rewrite working presentation components for style purity. Refactor only where state ownership, safety, testability, or active maintenance requires it.

## 21. Production readiness scores

| Area | Score | Explanation |
|---|---:|---|
| Product completeness | **25/100** | Major screens exist, but discovery, finish, analytics, offline maps, privacy, and Live Share management break or mislead. |
| UX completeness | **24/100** | Strong visual direction; onboarding, accessibility, failure truth, recovery, and safety language are absent. |
| Mobile architecture | **25/100** | Reasonable component surface, but the long-running recorder is React state and critical ownership is split. |
| Backend architecture | **38/100** | Small modular service and owner filters are useful; protocols, pagination, strict schemas, migrations, and failure bounds are missing. |
| Database design | **25/100** | Basic collections and geospatial indexes work; embedded unbounded tracks, missing indexes/validators/retention and duplicate domains do not. |
| GPS reliability | **10/100** | Core metric, background, pause, recovery, and finish defects; no field tests. |
| Offline reliability | **15/100** | Cache/queue intent exists, but ownership, durability, idempotency, reconnect, and offline maps fail the product promise. |
| Live Share architecture | **15/100** | Demonstrable anonymous page and owner endpoint, but no safe freshness, lifecycle, privacy, recovery, or scaling protocol. |
| Security | **28/100** | Positive owner/auth controls coexist with anonymous personal-track disclosure and capability/queue flaws. |
| Privacy | **10/100** | Sensitive data is collected/shared, but consent evidence, retention, rights, deletion/export, DPIA, and processor controls are absent. |
| Testing | **28/100** | 57 automated tests pass across both projects, but almost none protect the mission-critical behaviours. |
| Observability | **8/100** | Request logs only; no mobile production telemetry, product metrics, dashboards, or alerts. |
| Scalability | **25/100** | Fine for a tiny prototype; full-track O(n²) transfer/write and missing indexes are expensive quickly. |

**Overall: 21/100.** This is not a simple average in product terms: GPS, offline, Live Share, security, and privacy are gating dimensions. Any one near-zero gate blocks approval.

## 22. What should be removed or postponed

### Remove or disable immediately

- public personal-hike `/hike/nearby`;
- the legacy hike `share_id` flow alongside `live_sessions`;
- production-accessible `/live/demo` behaviour;
- hardcoded `18°C • Clear`;
- fabricated ratings/difficulty and unrelated generic route imagery presented as route facts;
- fake activity participants and `+2`;
- static `Legend / Explorer` rank;
- `OFFLINE READY` unless a verified offline map pack exists;
- inert Search, Filter, View All, and nearby-card affordances;
- `SOS` language—the current feature is only “Share current location”;
- unversioned calorie estimates;
- claims that a generic walking/straight fallback is a snapped trail route.

### Postpone until after launch

- GPX import/export (first post-launch group, not before core integrity);
- route reversal/duplication;
- weekly/monthly/personal-record dashboards;
- Live Share messages/viewer presence/notifications;
- broad search/filter and catalogue tooling;
- weather integration;
- rich route detail and accessibility/surface metadata.

### Postpone to V2/long term

- social feed, group hikes, achievements, ranks;
- loop/out-and-back generation and advanced route editor;
- community publishing/moderation;
- advanced turn-by-turn navigation;
- nominated-contact escalation/check-in system;
- custom trail graph, PostGIS, custom vector tiles, pub/sub, microservices.

### Premature/over-engineered today

Pathify is not heavily over-engineered in infrastructure. The premature complexity is **duplicated and generic mechanisms**:

- two Live Share data models;
- a generic offline mutation queue applied to operations with different conflict semantics;
- multiple statistics endpoints/read models that disagree;
- presentation-heavy 3D/map polish ahead of recording correctness;
- UI abstractions for social/rank/weather data that does not exist.

## 23. The real Pathify V1

### Required for launch

1. Google sign-in with unique provider identity, safe production configuration, logout/account switching, and a concise privacy/permission introduction.
2. Durable local-first recording on supported Android and iOS devices: atomic start, every background batch persisted, pause/resume segments, screen-lock/background operation, crash recovery, and truthful interruption/gap state.
3. Accuracy-aware, versioned provisional and final distance/time/elevation calculations with raw point retention.
4. Durable finish: a completed hike remains locally reviewable/exportable until server acknowledgement or explicit discard.
5. Account-scoped transactional outbox with automatic reconnect, idempotent point/hike sync, dead-letter visibility, and no duplicate/lost/cross-account records.
6. One canonical hike/point/route DTO across mobile/backend, strict validation, body limits, and API versioning.
7. Accurate Activity and detail: complete paginated history, correct units/duration/altitude, truthful summaries, and no fabricated content.
8. Basic route create/save/open/follow with explicit online/degraded routing and valid start semantics.
9. Explicit route-corridor offline map download and airplane-mode opening. If provider/licensing makes this unavailable, launch only as a closed beta with an unmissable limitation—not as an offline hiking platform.
10. One Live Share system linked to the hike: explicit opt-in, persisted owner controls, expiring/revocable capability, compact sequenced updates, terminal end, privacy controls, and recovery after restart.
11. Anonymous viewer with last observed/received time, route progress, Live/Delayed/Stale/Offline/Ended states, outage distinction, and no-store/noindex controls.
12. Removal of anonymous personal-hike discovery and all false safety/offline/trail/social/weather claims.
13. Hike/account deletion, machine-readable export, documented retention, configured privacy/terms, DPIA and professional UK/EU review.
14. Accessible operational controls: labels/roles, 44–48 px targets, screen-reader flow, outdoor-readable states.
15. Privacy-safe crash reporting, six launch metrics, alerts, database backup/restore proof, and mandatory CI/release checks.
16. Field beta evidence on real devices and poor-signal routes.

### Immediately after launch

- GPX import/export UI;
- route detail, duplication, and reversal;
- useful search/filter once there is enough curated data;
- re-share link and optional non-identifying viewer count;
- weekly/monthly stats and personal records;
- optional expected-finish/check-in reminder with careful non-emergency language.

### V2

- trail-specific routing with access/surface data;
- loop/out-and-back generation;
- richer deviation guidance;
- timestamped weather from a real provider;
- reactions/messages/notifications;
- accessibility and suitability metadata;
- nominated-contact safety workflow after specialist product/legal design.

### Long term

- community route publishing and moderation;
- group hikes;
- advanced navigation;
- meaningful achievements/progression;
- dedicated geospatial/realtime infrastructure only after measured need.

## 24. Implementation roadmap

### Planning assumptions

Complexity is relative: `S` (days), `M` (roughly one focused engineer-week), `L` (several engineer-weeks), `XL` (cross-system milestone). Calendar estimates are deliberately not promised without team capacity. The complete launch scope represents roughly **45–70 focused engineering-weeks plus 6–8 weeks of field beta**. One unusually broad senior engineer should expect approximately 12–18 months; a focused senior mobile + backend + product/QA team can parallelise toward roughly 5–8 calendar months, subject to app-store, provider, field, and legal work. These are capacity-planning ranges, not delivery commitments.

### Milestone 0 — Location Safety and Data Integrity Foundation

**Objective:** stop active disclosure/misrepresentation and establish one contract and migration path before building more features.  
**Why now:** current public-track exposure, schema drift, false UX claims, and red build baseline contaminate every later milestone.  
**Existing code involved:** `server/routes/hikes.py`, `schemas/*`, `services/hikes_service.py`, `pathify-app/types/domain.ts`, `utils/api.ts`, fake UI components, CI/EAS configuration.  
**Features/work:** remove personal nearby API and legacy sharing; disable demo/fake claims; define canonical v1 DTOs and strict bounds; introduce migration/index tooling; fix TTL/atomic cheer/log redaction; align Expo dependencies and green CI.  
**Refactoring:** contract adapters may temporarily support old records, but no broad rewrite.  
**Dependencies:** none.  
**Tests required:** anonymous access matrix; DTO round-trip; oversized/invalid input; TTL/atomic increment; complete test/type/lint/export gates.  
**Definition of done:**

- anonymous `/hike/nearby` no longer returns personal data;
- one sharing implementation remains enabled;
- every external DTO rejects unknown/oversized invalid fields;
- notes, duration, altitude, and IDs round-trip in contract tests;
- capability values/coordinates are absent from logs;
- TypeScript, lint with zero warnings, frontend/backend tests, Expo dependency checks, and web export pass in CI;
- all false/fake safety, offline, weather, rating, social, and SOS claims are removed or relabelled.

**Complexity:** L. **Risk:** Medium; data compatibility requires care.

### Milestone 1 — Durable Active Hike Recorder

**Objective:** make the device a dependable source of truth independent of React.  
**Why now:** every product system, especially Live Share and statistics, depends on valid durable points.  
**Existing code involved:** `HikeContext.tsx`, `useHikeRecording.ts`, `persistence.ts`, Expo Location/TaskManager configuration, Map recording UI.  
**Features/work:** SQLite schema; lifecycle/events; platform location adapter; transactional background writes; raw/accepted points; segment-aware metrics; atomic start/finish; crash recovery; storage/GPS/interruption UI.  
**Refactoring:** reduce `HikeContext` to an observer/controller facade; Map UI reads a local hike ID.  
**Dependencies:** Milestone 0 contract decisions.  
**Tests required:** deterministic traces, batched/background delivery, duplicates/order, pause, storage failure, process kill/relaunch, long-duration simulation, Android/iOS field matrix.  
**Definition of done:**

- a 60-minute simulated hike with 20 minutes screen-locked records every delivered point and correct segments;
- killing/relaunching the React process restores all committed points, lifecycle, elapsed/paused time, and current sequence;
- distance/elevation golden fixtures remain within documented tolerances;
- start cannot show `Recording` until local transaction and OS task succeed;
- finish survives an app kill before upload and reopens as `CompletedLocal`;
- no whole-route write occurs every second and no full track is placed in navigation parameters.

**Complexity:** XL. **Risk:** High; requires physical-device validation.

### Milestone 2 — Idempotent Offline Sync and Backend Recording Ingest

**Objective:** synchronise without loss, duplication, ownership leakage, or unbounded documents.  
**Why now:** a durable recorder is only useful if completed data reaches the account safely.  
**Existing code involved:** `syncManager.ts`, `api.ts`, `OfflineBanner.tsx`, current hike create/update endpoints and Mongo collections.  
**Features/work:** account-scoped transactional outbox; serial worker; reconnect triggers; dead-letter UX; stable client UUIDs; point-batch collection/indexes; idempotent ingest/finish; acknowledgements/checksums; catch-up protocol.  
**Refactoring:** replace the generic JSON queue; keep normal API reads separate from outbox commands.  
**Dependencies:** Milestones 0–1.  
**Tests required:** account switch, concurrent worker, lost response, duplicate/out-of-order batches, 20-minute offline catch-up, server/database outage, partial ack, dead letter.  
**Definition of done:**

- a 60-minute hike including 20 offline minutes syncs with exactly the expected accepted point count and no duplicate sequence;
- repeating every request yields the same server result;
- User B cannot see/process User A's outbox under any logout/login order;
- a terminal failure remains visible and is never counted as synced;
- a server commit followed by a lost response does not create a duplicate hike;
- no recording or Live Share path depends on a single growing Mongo array.

**Complexity:** XL. **Risk:** High.

### Milestone 3 — Truthful Completion, Activity, Statistics, and Data Rights

**Objective:** make saved history accurate, complete, recoverable, and controllable by the user.  
**Why now:** this closes the core record → finish → review promise before route/share expansion.  
**Existing code involved:** `hike/finish.tsx`, Activity/Saved/detail screens, user stats, hike serializers/schemas.  
**Features/work:** canonical finalisation; metric versions; local pending records; paginated summaries/detail; correct units; one lifetime aggregate; hike deletion; account export/deletion; retention jobs.  
**Refactoring:** eliminate duplicate activity/stat sources and fake pending cards.  
**Dependencies:** Milestones 1–2.  
**Tests required:** full contract, more-than-five totals, units, algorithm revisions, finish crash, export/deletion/cascade/backup retention.  
**Definition of done:**

- title, notes, start/end, elapsed/moving/paused time, distance, elevation, point count, route and metric versions survive round-trip;
- Activity paginates all hikes and lifetime totals match database fixtures;
- a pending local hike is reviewable with no prior cache and becomes the same server hike after sync;
- export contains machine-readable profile/routes/hikes/points; deletion removes/revokes data according to the documented policy and produces an auditable result;
- no fabricated participant/rank/calorie/weather value remains.

**Complexity:** L. **Risk:** Medium.

### Milestone 4 — Honest Route Guidance and Offline Maps

**Objective:** provide a bounded planning/guidance experience that remains usable in poor signal.  
**Why now:** reliable recording/history is established; saved geometry can now share the local-first foundation.  
**Existing code involved:** `useRoutePlanning.ts`, Map screen/layers/controls, `SaveHikeModal.tsx`, `offlineMaps.ts`, route APIs.  
**Features/work:** route IDs/local DB, route validation/recovery, bounded routing client, degraded direct mode, progress by distance, accuracy-aware deviation, corridor pack manager/download state.  
**Refactoring:** remove JSON route params and selection effect loop; isolate route-guidance controller.  
**Dependencies:** local DB/outbox and map-provider/licence decision.  
**Tests required:** routing outage, rapid taps/cancellation, loops/crossings, coordinate zero, airplane-mode open, failed/partial map pack, route start semantics.  
**Definition of done:**

- route selection renders once without an effect loop;
- routing failure is visibly degraded and cannot be described as trail/snapped routing;
- only valid routes can save/start;
- progress is monotonic and distance-based on loop/crossing fixtures;
- a downloaded route and its mapped corridor open after restart in airplane mode;
- no remote trailhead coordinate is recorded as the user's location.

**Complexity:** L/XL. **Risk:** High due to provider/offline behaviour.

### Milestone 5 — Safe Live Share V1

**Objective:** deliver Pathify's differentiator without presenting stale or overexposed location as current.  
**Why now:** Live Share consumes the durable recorder/ingest and cannot safely precede them.  
**Existing code involved:** Map live state/timer, native/web viewer, live routes/schemas, legacy share fields.  
**Features/work:** linked session schema; token hash/expiry/revoke/privacy zones; compact sequenced snapshot; terminal CAS; persisted hiker controls; freshness state; conditional polling; deployment routing; no-store/noindex; atomic cheers visible to hiker; retention.  
**Refactoring:** delete legacy sharing and remove full-track timer uploads.  
**Dependencies:** Milestones 0–4 plus web hosting decision.  
**Tests required:** hiker/viewer network loss, background/crash, stale thresholds, stop race, old links, token logging, privacy redaction, conditional polling, concurrent cheers, multiple viewers/load.  
**Definition of done:**

- incognito anonymous link resolves in the deployed web environment;
- every viewer shows observed/received age and one of Live/Delayed/Stale/Offline/Ended/Revoked/Expired;
- a backend/app/network failure can never leave a green live indicator beyond the threshold;
- end/revoke is terminal under forced update races;
- restart restores owner control of the session;
- start/end privacy rules and expiry are enforced server-side;
- public responses are no-store/noindex and tokens/coordinates are absent from logs;
- a six-hour load fixture remains within body/document/latency targets without O(n²) full-track transfer.

**Complexity:** XL. **Risk:** High.

### Milestone 6 — Launch Hardening and Field Beta

**Objective:** prove the system in the environments where users will trust it.  
**Why now:** correctness is implemented; production evidence, not more features, is the last gate.  
**Existing code involved:** whole product, CI/EAS, deployment, logging.  
**Features/work:** crash/metrics/alerts; accessibility; backup/restore; security/privacy review; release pipelines; Android/iOS beta; support/runbooks; performance/cost checks.  
**Refactoring:** only defects found by beta; no feature expansion.  
**Dependencies:** all prior milestones.  
**Tests required:** complete automated matrix, field hikes, low power/background/process kill, restore drill, load/security/privacy acceptance.  
**Definition of done:**

- at least 50 representative beta recordings, including 10 poor-signal and 10 two-hour-or-longer hikes, meet documented point/duration/save integrity targets;
- zero known P0/P1 safety/privacy/data-loss defects remain;
- recording completion durability and Live Share stale-state dashboards/alerts operate in production;
- backup restore and user deletion/export drills succeed;
- accessibility acceptance and privacy/legal sign-off are recorded;
- Android, iOS, web viewer, backend and database deployment paths are repeatable and rollbackable;
- a written go/no-go review approves launch metrics and known limitations.

**Complexity:** L. **Risk:** Medium; discoveries can extend the beta.

## 25. Master Pathify backlog

Complexity: `S/M/L/XL`. Risk is implementation/product risk, not security severity.

| ID | Task | System | Priority | Milestone | Dependency | Complexity | Risk | Reason |
|---|---|---|---|---|---|---:|---:|---|
| PATH-001 | Remove anonymous personal `/hike/nearby` | API/security | P0 | M0 | None | S | M | Stops precise-track enumeration |
| PATH-002 | Disable/delete legacy hike sharing and production demo | Live Share | P0 | M0 | None | S | M | One lifecycle/source of truth |
| PATH-003 | Remove fake weather/ratings/social/rank/offline/SOS claims | Product/UI | P0 | M0 | None | M | L | Restore user trust |
| PATH-004 | Align Expo SDK dependencies and deduplicate React | Mobile build | P0 | M0 | None | M | M | Reproducible native/test builds |
| PATH-005 | Fix platform module TypeScript resolution and web bounds type | Mobile/web | P0 | M0 | PATH-004 | S | L | Green static contract |
| PATH-006 | Define canonical v1 User/Route/Hike/Point/Metric DTOs | Domain | P0 | M0 | None | L | H | Stops silent contract loss |
| PATH-007 | Forbid unknown API fields and add string/list/body/range bounds | API | P0 | M0 | PATH-006 | M | M | Validation and document safety |
| PATH-008 | Add migration/index/schema-validation command | Database | P0 | M0 | PATH-006 | M | M | Reproducible production state |
| PATH-009 | Fix TTL BSON date, atomic cheer, health error redaction | Backend | P0 | M0 | PATH-008 | S | M | Correct retention/concurrency/exposure |
| PATH-010 | Redact capability URLs, emails, and location from logs | Observability/security | P0 | M0 | None | M | M | Protect sensitive telemetry |
| PATH-011 | Create mandatory CI: types, zero-warning lint, tests, web export | CI | P0 | M0 | PATH-004–005 | M | L | Prevent red builds from shipping |
| PATH-012 | Add API/DB integration environment to CI | CI/backend | P0 | M0 | PATH-008 | M | M | Test real indexes/atomic behaviour |
| PATH-013 | Add Expo SQLite and local database migration framework | Mobile data | P0 | M1 | PATH-004, PATH-006 | M | M | Durable active source of truth |
| PATH-014 | Create local hike, point, event, summary, and outbox schemas | Mobile data | P0 | M1 | PATH-013 | L | H | Foundation for recording/sync |
| PATH-015 | Implement orthogonal lifecycle/GPS/connectivity/storage/share state | Recording domain | P0 | M1 | PATH-014 | L | H | Avoid ambiguous combinatorial state |
| PATH-016 | Isolate Expo Location/TaskManager platform adapter | Mobile platform | P0 | M1 | PATH-015 | M | H | Testable OS boundary |
| PATH-017 | Persist every background batch point transactionally | Recording | P0 | M1 | PATH-014, PATH-016 | L | H | Prevent background data loss |
| PATH-018 | Preserve observed/received time, accuracy, speed, heading, sequence | GPS data | P0 | M1 | PATH-017 | M | M | Filtering/audit/reprocessing |
| PATH-019 | Implement versioned validation, duplicate/order/speed filters | GPS engine | P0 | M1 | PATH-018 | L | H | Reject drift without losing evidence |
| PATH-020 | Implement cumulative distance/elevation/time golden algorithms | Statistics | P0 | M1 | PATH-019 | L | H | Correct core metrics |
| PATH-021 | Persist pause/resume segment and timing events | Recording | P0 | M1 | PATH-015 | M | M | Accurate pause semantics |
| PATH-022 | Make recorder start/stop/finalise atomic with rollback | Recording | P0 | M1 | PATH-015–021 | L | H | Truthful active/completed state |
| PATH-023 | Recover active session, refs/projection, gaps, and task state | Recording | P0 | M1 | PATH-022 | L | H | Crash/restart continuity |
| PATH-024 | Navigate active/finish UI by local hike ID | Mobile navigation | P0 | M1 | PATH-014, PATH-022 | M | M | Remove full-track params/data loss |
| PATH-025 | Add GPS/storage/degraded/interrupted UI and accessibility labels | Recording UX | P0 | M1 | PATH-015 | M | M | Honest operational status |
| PATH-026 | Build deterministic GPS simulation and process-kill test harness | Testing | P0 | M1 | PATH-016–023 | L | H | Protect mission-critical lifecycle |
| PATH-027 | Namespace/migrate local data by immutable account ID | Mobile privacy | P0 | M2 | PATH-014 | M | H | Prevent cross-account disclosure |
| PATH-028 | Replace JSON queue with transactional typed outbox | Sync | P0 | M2 | PATH-014, PATH-027 | L | H | Durable command sync |
| PATH-029 | Add serial sync-worker lease, reconnect/app-active triggers, jitter | Sync | P0 | M2 | PATH-028 | M | M | Prevent duplicate/stalled replay |
| PATH-030 | Add stable client hike IDs and idempotent create/finalise | API/database | P0 | M2 | PATH-006, PATH-008 | L | H | Retry without duplicate hikes |
| PATH-031 | Add bounded `hike_point_batches` collection and indexes | Database | P0 | M2 | PATH-008, PATH-018 | L | H | Avoid unbounded documents |
| PATH-032 | Implement owner/bounds/sequence/idempotency point ingest | Backend recording | P0 | M2 | PATH-031 | L | H | Safe canonical ingestion |
| PATH-033 | Add acknowledgements, checksums, catch-up, and final sequence | Sync/backend | P0 | M2 | PATH-029, PATH-032 | L | H | Detect partial/missing sync |
| PATH-034 | Add dead-letter state, retry/export UI, truthful queue counts | Sync UX | P0 | M2 | PATH-028–033 | M | M | Never silently drop work |
| PATH-035 | Quarantine/clear owned local data correctly on logout | Auth/privacy | P0 | M2 | PATH-027–028 | M | H | Safe account switching |
| PATH-036 | Test 60-minute/20-minute-offline, lost response, account switch | Testing | P0 | M2 | PATH-027–035 | L | H | Measurable sync acceptance |
| PATH-037 | Persist canonical completed-hike metadata and metric versions | Backend/domain | P0 | M3 | PATH-006, PATH-030–033 | M | M | Stop field loss |
| PATH-038 | Implement backend final metric processor/revision | Statistics | P0 | M3 | PATH-020, PATH-032 | L | H | Canonical trustworthy summaries |
| PATH-039 | Rebuild Finish as durable local completion/retry view | Mobile UX | P0 | M3 | PATH-022, PATH-028, PATH-037 | M | M | Recoverable finish journey |
| PATH-040 | Add paginated hike summary endpoint without full paths | API/performance | P0 | M3 | PATH-037 | M | M | Complete scalable history |
| PATH-041 | Correct Activity/detail altitude, duration, units, images, pending state | Mobile | P0 | M3 | PATH-037–040 | L | M | Truthful review |
| PATH-042 | Consolidate lifetime statistics into one owner aggregate | Statistics | P1 | M3 | PATH-038, PATH-040 | M | M | Remove conflicting totals |
| PATH-043 | Implement unit/locale preference end to end | Product/domain | P1 | M3 | PATH-006, PATH-041 | M | L | Consistent presentation |
| PATH-044 | Add owner hike deletion with explicit point/share cleanup | Privacy/API | P0 | M3 | PATH-031, PATH-037 | M | H | User control/data minimisation |
| PATH-045 | Add secure account export and account deletion jobs | Privacy/API | P0 | M3 | PATH-044 | L | H | Rights/launch readiness |
| PATH-046 | Add record→finish→offline sync→activity→detail E2E | Testing | P0 | M3 | PATH-039–045 | L | H | Protect core product journey |
| PATH-047 | Replace selected-route JSON params/effect loop with route ID | Route/mobile | P0 | M4 | PATH-013, PATH-024 | M | M | Stable navigation |
| PATH-048 | Build bounded cancellable routing client and degraded mode | Route planning | P0 | M4 | PATH-006 | M | M | No silent unsafe straight line |
| PATH-049 | Validate route geometry/start/end/limits before save/start | Route domain | P0 | M4 | PATH-048 | M | M | Prevent invalid routes |
| PATH-050 | Store routes locally first and sync through typed outbox | Route/offline | P0 | M4 | PATH-028, PATH-049 | L | M | Offline saved-route truth |
| PATH-051 | Implement distance-based monotonic route progress | Guidance | P0 | M4 | PATH-049 | L | H | Correct loops/crossings |
| PATH-052 | Implement accuracy-aware off-route status and segment guidance | Guidance | P1 | M4 | PATH-019, PATH-051 | M | M | Useful deviation signal |
| PATH-053 | Implement offline corridor pack repository/download lifecycle | Offline maps | P0 | M4 | Provider/licence ADR, PATH-050 | L | H | Core poor-signal requirement |
| PATH-054 | Add pack size/progress/failure/delete/settings UI | Offline maps UX | P0 | M4 | PATH-053 | M | M | Manage storage honestly |
| PATH-055 | Add restart/airplane-mode route+map acceptance tests | Testing | P0 | M4 | PATH-050, PATH-053–054 | M | H | Prove offline promise |
| PATH-056 | Add truthful route detail/summary/start-now flow | Product/mobile | P1 | M4 | PATH-049–055 | M | L | Coherent planning journey |
| PATH-057 | Define one Live Share session linked to hike; migrate/delete legacy | Live domain | P0 | M5 | PATH-002, PATH-037 | L | H | Single ownership/lifecycle |
| PATH-058 | Add token hash, expiry, status, version, privacy, timestamps | Live/database | P0 | M5 | PATH-057 | L | H | Secure capability lifecycle |
| PATH-059 | Derive compact sequenced snapshot from accepted point ingest | Live/backend | P0 | M5 | PATH-032–033, PATH-058 | L | H | Remove full-track timer writes |
| PATH-060 | Implement terminal end/revoke CAS and late-update rejection | Live/backend | P0 | M5 | PATH-058–059 | M | H | Stop cannot reactivate |
| PATH-061 | Persist hiker Live Share control/intent locally and recover it | Live/mobile | P0 | M5 | PATH-014, PATH-058 | M | H | Crash/restart management |
| PATH-062 | Build server/client freshness classifier and viewer states | Live product | P0 | M5 | PATH-058–059 | L | H | Never show stale as live |
| PATH-063 | Preserve last view on outage; distinguish invalid/410/service/offline | Live web/native | P0 | M5 | PATH-062 | M | M | Truthful viewer failure UX |
| PATH-064 | Add no-store/noindex/no-referrer and log-token redaction tests | Live privacy | P0 | M5 | PATH-010, PATH-058 | M | M | Limit leakage/caching |
| PATH-065 | Configure and test production dynamic share URL/rewrite | Web/deployment | P0 | M5 | Web-hosting ADR | M | H | Links must actually open anonymously |
| PATH-066 | Implement privacy zones/approximate location and disclosure UX | Live privacy | P0 | M5 | PATH-058–059 | L | H | Reduce home/destination exposure |
| PATH-067 | Add expiry/retention/revocation jobs and 410 behaviour | Live privacy/backend | P0 | M5 | PATH-058, PATH-064 | M | H | Old links stop exposing history |
| PATH-068 | Use atomic cheer and show acknowledged cheer count to hiker | Live reactions | P1 | M5 | PATH-009, PATH-061 | S | L | Complete minimal encouragement loop |
| PATH-069 | Add stale/network/crash/race/privacy/concurrency/live-load tests | Testing | P0 | M5 | PATH-057–068 | XL | H | Safety acceptance gate |
| PATH-070 | Add mobile crash/error reporting with location/token scrubbing | Observability | P0 | M6 | PATH-010 | M | M | Detect failures safely |
| PATH-071 | Instrument six launch metrics and dashboards/alerts | Observability | P0 | M6 | PATH-020, PATH-033, PATH-062 | L | M | Operational launch visibility |
| PATH-072 | Prove Mongo backup, point restore, deletion, and disaster runbooks | Reliability | P0 | M6 | PATH-008, PATH-031, PATH-045 | L | H | Recover production data |
| PATH-073 | Harden sessions, identity uniqueness, `is_active`, config guards | Auth/security | P0 | M6 | PATH-008 | L | M | Production account safety |
| PATH-074 | Complete DPIA, processor/transfer/retention inventory, legal review | Privacy/product | P0 | M6 | PATH-045, PATH-058, PATH-067 | L | H | UK/EU launch gate |
| PATH-075 | Accessibility/outdoor-usability audit and remediation | Mobile UX | P0 | M6 | Stable UI | L | M | Operable critical controls |
| PATH-076 | Create repeatable Android/iOS/web/backend release+rollback pipeline | Release | P0 | M6 | PATH-011–012, PATH-065 | L | H | Controlled production delivery |
| PATH-077 | Run poor-signal/long-hike Android and iOS field beta | QA/product | P0 | M6 | PATH-069–076 | XL | H | Real outdoor evidence |
| PATH-078 | Run scale/cost/body-size/map-provider acceptance tests | Performance | P1 | M6 | PATH-069, PATH-071 | L | M | Bound launch envelope |
| PATH-079 | Publish support, incident, stale-share, and data-loss runbooks | Operations | P0 | M6 | PATH-071–077 | M | M | Recover failures consistently |
| PATH-080 | Formal V1 go/no-go review against measurable gates | Product/CTO | P0 | M6 | PATH-001–079 | S | H | Prevent scope/quality exceptions |

## 26. Architecture Decision List

`Hard to reverse` means changing it later requires data migration, protocol compatibility, or a major product reset.

| ADR | Decision | Current approach | Alternatives | Recommendation | Reason | Cost of changing later |
|---|---|---|---|---|---|---|
| ADR-001 | V1 product identity | Generic hiking shell | Discovery breadth; fitness tracker; safety/offline companion | **Reliability + honest anonymous Live Share** | Credible differentiation and aligns investment | Medium; product positioning/data collection |
| ADR-002 **Hard** | Active-hike source of truth | React state + whole AsyncStorage draft | Redux/persist; files; SQLite | **SQLite append log + lifecycle events** | Background/crash transactions and queryable recovery | Very high after more recorder code/data |
| ADR-003 | State modelling | Booleans (`isRecording`, `isPaused`, `is_live`) | One giant enum; orthogonal dimensions | **Lifecycle state machine + GPS/network/storage/share dimensions** | Represents simultaneous failures correctly | Medium |
| ADR-004 **Hard** | Identity/idempotency | Server ObjectId after POST; random queue IDs | Server-only IDs; client UUIDs | **Stable client UUID + operation/batch idempotency** | Offline retry without duplicates | Very high once clients/protocols ship |
| ADR-005 | Backend topology | FastAPI modular-ish monolith | Microservices/serverless functions | **Modular monolith** | Small team/domain, simpler transactions/ops | Low/medium; split later with evidence |
| ADR-006 **Hard** | GPS backend storage | Embedded growing arrays | One point/document; object storage; batches | **Bounded Mongo point batches + summary/display geometry** | Retry/index/document-size balance | High data migration |
| ADR-007 **Hard** | Metric truth/history | Ad hoc client/server totals | Device-only; server-only with no raw | **Provisional device + canonical versioned backend from retained raw points** | Trust and reprocessing | Very high if raw points/versions omitted |
| ADR-008 | Viewer delivery | Full snapshot polling | WebSocket; SSE; managed realtime; compact polling | **Compact ETag polling for V1** | Lowest operational complexity; adequate early scale | Low; snapshot API supports later SSE |
| ADR-009 **Hard** | Live Share access lifecycle | Plain UUID stored, indefinite | Auth viewers; public IDs; expiring capabilities | **Anonymous hashed capability, expiry, revoke, terminal states** | Core product value with bounded exposure | High once links are distributed |
| ADR-010 **Hard** | Location privacy defaults | Exact complete route | Opt-in zones; approximate; delay | **Explicit consent, expiry, start/end zones; optional approximation** | Stalking/home/destination risk | High user/legal expectation |
| ADR-011 **Hard** | Personal hike vs discoverable route | Personal hikes queryable nearby | Single visibility flag; separate domains | **Separate private hike and curated/published route** | Prevent accidental publication and clarify ownership | High data/API migration |
| ADR-012 | Routing semantics/provider | Mapbox walking labelled trail | Keep walking; select trail provider; own graph | **Label walking honestly for V1; evaluate trail provider for V2** | Avoid unsafe claims and premature graph | Medium provider migration |
| ADR-013 **Hard** | Offline map/provider policy | Unused Mapbox packs | No offline maps; Mapbox packs; other provider | **Choose provider/licence and ship route-corridor packs** | Offline is a core hiking requirement | High cached-asset/provider migration |
| ADR-014 | Public web deployment | Expo static export, rewrite absent | Static host rewrite; server rendering; separate small web app | **Explicit host with tested dynamic rewrite, or separate minimal viewer** | A shared UUID URL must resolve reliably | Medium before public links proliferate |
| ADR-015 | Auth/session model | 18-hour JWT, no refresh/revoke | Short JWT+refresh; managed auth; opaque sessions | **Document threat model; add revocable session/rotation appropriate to launch** | Location accounts deserve device/session control | Medium/high after many clients |
| ADR-016 | Observability vendor | Console logs | Managed mobile/backend tool; open-source stack | **One managed error/metrics stack with aggressive scrubbing** | Small team needs fast operation, not platform building | Low if OpenTelemetry-style boundaries used |

## 27. Final CTO assessment

1. **What state is Pathify genuinely in today?** A substantial UI and API prototype with connected happy paths, not a beta-grade hiking recorder. “Prototype” is the honest product label.
2. **Strongest part?** The native Map screen, navigation shell, visual direction, and basic owner-scoped backend structure. There is enough product surface to preserve rather than restart.
3. **Weakest part?** Truthful durable state across background, crash, offline, finish, and Live Share. The application cannot currently prove that a shown track/status is complete or current.
4. **Biggest technical risk?** The recorder is React state rather than a durable subsystem; all downstream data and Live Share inherit that unreliability.
5. **Biggest product risk?** Users or family trusting confident but stale, fabricated, unsaved, or inaccurate information.
6. **What is over-engineered?** Duplicate sharing/stat mechanisms, generic sync abstraction, and map/presentation polish relative to reliability—not infrastructure scale.
7. **What is under-engineered?** Recording lifecycle, local database, idempotent sync, freshness semantics, privacy lifecycle, field testing, and observability.
8. **What is missing?** A canonical domain contract, local source of truth, publication boundary, deletion/export/retention, offline map product, accessible safety states, production/field evidence, and an honest identity.
9. **What should stop now?** New discovery, social, achievement, weather, advanced route, and visual-polish work. Stop adding UI for data/systems that do not exist.
10. **What should be built next?** Milestone 0, **Location Safety and Data Integrity Foundation**, immediately followed by the durable recorder.
11. **How far from a real V1?** Roughly 45–70 focused engineering-weeks plus 6–8 weeks field beta; about 12–18 months for one unusually broad engineer or 5–8 months for a focused senior three-discipline team. External provider, field, legal, and app-store work can extend this.
12. **Would I approve the current app for real users?** **No.** Internal demos and controlled engineering tests only. I would not approve even a public recording beta until public personal-track disclosure and finish/recording data-loss paths are closed.
13. **Exact next milestone?** Complete PATH-001 through PATH-012 under **Location Safety and Data Integrity Foundation**. Its gate is not “more reliable”; it is measurable: no anonymous personal tracks, one share model, strict round-tripping contracts, no false product claims, privacy-safe logs, and a fully green reproducible validation pipeline.

The project should not be rewritten wholesale. Preserve the visual work, map layers, authentication flow, owner checks, curated-route APIs, and tests. Replace the foundations that are false sources of truth. Pathify can become a serious hiking platform, but only by choosing reliability and honest uncertainty as the product—not as cleanup after the product is built.
