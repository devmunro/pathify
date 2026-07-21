# Mobile recorder verification

## Database startup

The native app opens `pathify-local.db` once per JavaScript process. It enables WAL and foreign keys before applying contiguous migrations. `PRAGMA user_version` advances in the same exclusive transaction as each migration, so do not edit or reorder an applied migration. Add a new migration with the next integer version and use idempotent DDL such as `CREATE INDEX IF NOT EXISTS`.

## Background location check

Use a development build rather than Expo Go on iOS. The `expo-location` config enables the iOS `location` background mode and Android background location permission.

1. Grant foreground and background ("Always") location permission.
2. Start a recording, then lock the screen for at least two location intervals.
3. Unlock the device and verify that the native foreground-service notification remains on Android and that recording can be paused, resumed, and finished.
4. Repeat on a physical iOS device; confirm the background indicator appears when enabled by the OS.

The adapter registers the TaskManager task at bundle scope so Expo can invoke it without a mounted React tree. PATH-017 writes each delivered callback batch, its point outbox rows, and its sequence checkpoint in one exclusive SQLite transaction.

## GPS validation policy (gps-filter-v2)

Every delivered observation is retained. Validation controls only whether a point contributes to the displayed route and provisional metrics.

- latitude/longitude and nullable sensor values must be finite and within the canonical v1 ranges;
- horizontal uncertainty above 100 metres is retained as `poor_horizontal_accuracy` and excluded;
- provider observation time may arrive up to 24 hours late and up to two minutes ahead of the device receipt clock;
- an exact timestamp-and-coordinate repeat is `duplicate_observation`; other equal or older timestamps are `non_monotonic_timestamp`;
- reported or inferred speed above 30 km/h is excluded, as is reported acceleration above 4 m/s²;
- a gap longer than five minutes starts a new deterministic segment, so distance and elevation never bridge the gap;
- callbacks received outside the durable `recording` lifecycle are retained as `inactive_lifecycle`.

Threshold changes require a new processing version and new golden fixtures. Never reinterpret historical rows silently.

## Provisional metric tolerances

`haversine-segments-v2`, `noise-gate-vertical-accuracy-v2`, and `segment-events-v1` are checkpointed in `hike_summaries` with their versions. CI golden fixtures require:

- cumulative distance within 0.1 metres or 0.1%, whichever is larger;
- elapsed, paused, and moving time exact to the recorded whole second;
- elevation gain/loss within 0.1 metres for deterministic altitude fixtures;
- altitude whose vertical accuracy exceeds 50 metres does not affect elevation extrema or gain/loss;
- segment, pause, gap, and interruption boundaries never contribute a bridging distance or altitude delta.

## Pause and resume boundary

Pause/resume is a compensated boundary between Expo's location task and SQLite; it is not a React boolean:

- pause stops and verifies the native task, then compare-and-sets `recording` to `paused` with its event and outbox fact;
- resume starts and verifies the native task while SQLite is still paused, then compare-and-sets to `recording` with a fresh segment;
- callbacks delivered before the resume commit are retained as rejected `inactive_lifecycle` evidence;
- a failed SQLite transition restores and verifies the prior native task state;
- a stale or repeated command never appends a second event or changes the resumed segment;
- a projection refresh failure after commit must not compensate a transition that is already durable.

## Start and finish boundary

ADR-022 defines the compensating lifecycle saga. Operationally:

- `preparing` plus the seed point and pending-start operation must commit before the native task starts;
- `recording` is published only after `isBackgroundUpdatesRunning()` confirms startup and the start event commits;
- finish intent commits before native shutdown;
- `completed_local`, the terminal event, final provisional metric checkpoint/outbox facts, the owner-scoped pending-review pointer, and active-session removal commit together;
- the finish UI receives only the local hike ID returned by successful finalisation;
- the finish UI reloads the owner-scoped snapshot by that ID, never by route payload or React projection;
- **Keep on Device & Close Review** acknowledges the exact pointer without deleting the hike; **Review Later** retains it;
- a primary failure and failed compensation leave the pending operation intact for PATH-023 recovery and must never be reported as success.
- compensation errors identify `native_restore` separately from `durable_rollback`: only durable primary writes or durable rollback failures imply failed storage, while only native stages imply failed GPS/task control.
- lifecycle/CAS conflicts or any failed command compensation must hide the stale projection and run canonical recovery before another recorder action;
- if an ambiguous finish recovers as completed while Map is mounted, open the exact local completion ID once; do not reopen an unrelated Review Later pointer.

## Relaunch recovery

ADR-023 requires reconciliation before an active recorder is projected:

- wait for authentication hydration and select only the current owner's recoverable hike;
- rebuild the session checkpoint under SQLite's exclusive writer lock so a headless callback cannot be overwritten;
- inspect and verify native task state before publishing `recording` or `paused`;
- reuse pending start/finish operation IDs rather than creating replacement commands;
- when no active hike exists, restore the exact owner-scoped pending completion review instead of guessing the latest hike;
- when a task gap is found, commit `interrupted` before restart and resume into a fresh segment;
- bind interruption time to the current segment's latest receipt (or its start/resume event when no point arrived);
- acknowledge a durable sequence gap with its device-session/high-water fingerprint so the same gap is not repeated and a later loss is not hidden;
- on app-active, run the same single-flight reconciliation again;
- after an account transition, hide the old projection immediately and drain a current-owner recovery queued behind in-flight work;
- never persist a raw Live Share capability in the recorder checkpoint.

Explicit force-stop/force-quit may prevent further OS delivery. On reopen, preserve committed evidence and surface an interruption; do not claim that tracking continued.

## Deterministic lifecycle simulation

`recordingSimulation.test.ts` runs the production headless callback, repository, lifecycle coordinators, and recovery coordinator inside a deterministic test world. The world has an injected UTC clock and stable IDs, an independently controlled native-task state, and a transactional SQLite contract model. Killing the simulated process serializes the durable rows by value and discards repository, coordinator, listener, and projection objects before fresh instances are opened.

The required CI scenarios protect:

- a 60-minute, 121-point trace with 20 minutes delivered headlessly while no React process exists;
- exact raw-point cardinality, contiguous sequence, route identity, segment boundaries, provisional metrics, and repeatable output;
- mountain switchbacks, slow ascent, duplicates, out-of-order and rollback timestamps, poor accuracy/altitude, impossible jumps, bounded stationary jitter, and gaps;
- transaction rollback on a mid-batch write failure;
- pause/resume timing and non-bridging segments across relaunch;
- recovery with the native task still running and explicit interruption/resume when it is missing;
- pending-start reconciliation from native truth and pending-finish recovery to the exact owner-scoped `completed_local` review;
- refusal to project another owner's active recorder.

This harness proves platform-neutral ordering and persistence contracts in Jest. It does not execute Expo SQLite, OS permission dialogs, Android services, iOS background modes, or actual process termination. Keep migration tests and the Android/iOS field matrix as separate gates; never use a green deterministic run as evidence that force-stop or force-quit continues location delivery.

`gps-filter-v2` does not claim a stationary-motion classifier. Its bounded-jitter fixture makes the small accepted distance explicit; changing that policy requires a new processing version rather than silently changing historical interpretation.

## Operational status and accessibility

ADR-025 defines the recorder's safety-facing UI projection:

- keep lifecycle, GPS, storage, screen-off capability, and interruption facts independent;
- choose the highest-severity headline without hiding lower-priority simultaneous indicators;
- age GPS from the last accepted receipt: degraded at 20 seconds and unavailable at 60 seconds;
- never let rejected observations refresh the “last reliable fix” clock or infer movement from delivery age;
- retain a recovered-interruption notice for the active hike after later fixes arrive;
- surface coordinate-free, hike-scoped headless SQLite batch failure as `storage_write_failed`, with one transition haptic; retain a transaction-open failure as unresolved only for the current owner and bind it to that owner's next recovered hike; ignore an expected late callback with no active session;
- surface an explicit native task failure as GPS unavailable only while that hike expects the task to run, and clear it only after an accepted persisted batch;
- classify recovery failures by native versus durable source; typed lifecycle, owner, invariant, and compare-and-set conflicts require recorder attention but must not claim failed storage;
- keep a recorder-attention indicator visible and block new start/planning actions while reconciliation remains unresolved;
- never let an asynchronous batch refresh cross a pause/resume/recovery location epoch or an owner/hike boundary;
- classify a rejected initial fix as GPS degradation, not a storage failure;
- project guided-start permission, service, and position preflight failures as canonical `start_failed` GPS status, and reuse the verified position for trailhead distance;
- keep lifecycle, pause/finish controls, and operational status visible when statistics are hidden;
- keep the full headline and compact simultaneous status labels above the calculated recorder/guidance stack on short screens;
- expose pause/resume, finish, share, map, lock, and statistics controls with accessible names, roles, state, and at least 44-pixel critical targets.

Before release, repeat the recording matrix on Android with TalkBack and iOS with VoiceOver. Verify good, acquiring, 20-second degraded, 60-second unavailable, foreground-only, interrupted recovery, low-space, write-failed, simultaneous failure, paused, and hidden-statistics layouts. A simulator cannot prove force-stop location delivery; report that limit explicitly.
