# ADR-025: Truthful recorder operational status

- **Status:** Accepted
- **Date:** 2026-07-21
- **Decision owners:** CTO / Principal Architect
- **Work order:** PATH-025, GitHub issue #30
- **Related decisions:** ADR-017; ADR-022; ADR-023; CTO audit sections 3.3, 4.2, 4.5, 16.2, and 23

## Context

The durable recorder already separates its SQLite-backed lifecycle from GPS, connectivity, storage, and Live Share health. The production map discarded most of those dimensions: it rendered a green lifecycle pill and a memoized `GPS STALLED / NO MOVEMENT` warning. That warning did not age without another render trigger, treated the latest rejected raw observation as a reliable fix, and inferred movement from GPS delivery. Storage write failures, foreground-only capability, and a successfully recovered interruption were not persistently visible. Icon-only critical controls also lacked accessible names, and the pause/finish targets were smaller than the 44-pixel minimum.

This is a safety presentation policy rather than a new recorder lifecycle or persistence model. It must preserve ADR-017 orthogonality and ADR-022/ADR-023 durability semantics.

## Decision

The map uses one pure operational presentation projection. Its inputs are the canonical lifecycle, the GPS and storage operational fields relevant to recorder safety, the last **accepted** GPS receipt and accuracy, screen-off tracking capability, any recovered-interruption notice, the latest recorder command error, and an injected clock. Connectivity and Live Share remain orthogonal but outside this PATH issue's recorder-status projection.

The projection chooses a single headline by safety priority while retaining every simultaneous indicator:

1. local storage write failure or unavailability;
2. a recovered or currently durable interruption;
3. a recorder command failure;
4. GPS permission denial or reliable GPS collection unavailable;
5. degraded GPS or foreground-only tracking;
6. low storage, acquiring/unknown capability, then healthy GPS/storage facts.

Lifecycle remains visible separately as `recording`, `paused`, or `interrupted`; operational failures never become lifecycle values. Hiding optional statistics cannot hide lifecycle, operational status, or the pause/finish controls.

GPS freshness is based only on the last point accepted by the versioned PATH-019 observation policy. An otherwise usable recording fix becomes degraded after 20 seconds and unavailable after 60 seconds. Rejected raw observations cannot reset that clock. Copy says "last reliable fix" and never infers whether the hiker moved. A rejected initial observation is a GPS failure, not evidence of a storage write failure.

A recovered interruption is tied to the active owner/hike projection and remains visible until that hike finishes, even after later good GPS observations. Reconciliation for the same active hike preserves the notice. A new hike, owner, or local completion clears it.

The native headless boundary emits coordinate-free `batch_persisted` and `storage_write_failed` health events only after the full SQLite batch outcome is known, and `location_task_failed` when the OS invokes the task with an explicit error. No coordinate, token, exception, or database detail crosses those UI signals. Identity-bearing events apply only to their active hike. A transaction-open failure that occurs before identity can be read is an unresolved owner-scoped storage fault: it applies only while that owner's recorder is projected, binds to the next recovered hike for that owner, and cannot cross an owner replacement. An expected late callback with no active session is ignored. Hike-scoped failures cannot cross an owner or hike replacement. A write failure stays critical until a complete later, identity-bearing batch for that hike proves storage is available again; its transition produces one error haptic. An explicit task failure applies only while that hike expects the native task to run and marks GPS unavailable until a later accepted batch proves reliable collection. Batch refreshes capture a location epoch and cannot cross pause, resume, finish, recovery, or owner/hike replacement boundaries. This does not claim that a previously lost OS callback was recovered.

Device capacity is a separate, ephemeral input to storage health. Native builds sample device-wide available bytes through the Expo file-system platform boundary at recorder hydration, start preflight, return to the foreground, and every 60 seconds while a recording is active. Web or failed probes return unknown and never imply that durable storage is unavailable. Pathify enters `low_space` below 256 MiB and clears it only at or above 512 MiB; the absolute reserve avoids unreliable cross-platform percentage semantics and the wider clear boundary prevents alert flapping. Low capacity warns but does not block recording. A capacity sample can never clear `write_failed` or `unavailable`; only successful durable evidence can do that, and a successful write continues to project `low_space` while the last capacity sample remains low. Capacity values are not persisted, logged, synced, or included in Live Share.

Lifecycle compensation errors identify whether native task restoration or durable SQLite rollback failed. A native restoration failure affects GPS/task truth but is not itself a storage failure. A durable rollback failure affects storage truth after native restoration has already succeeded and therefore does not imply GPS loss. Primary durable write failures remain storage failures independently of compensation.

Recovery errors likewise identify native and durable sources. Typed lifecycle, ownership, invariant, and compare-and-set conflicts are recovery-state conflicts, not storage failures. A failed command compensation or state conflict immediately hides the stale projection and queues canonical reconciliation; pause, resume, start, and finish never settle indefinitely on React's pre-command view. Until reconciliation succeeds, a source-neutral recorder-attention indicator remains visible and new start/planning actions are disabled. If an ambiguous finish reconciles as completed while the map remains mounted, the map opens the completion review once by local hike ID; an unrelated existing “Review Later” pointer does not trigger that effect.

Background permission is a capability separate from fix quality. A known foreground-only start remains visibly limited. Recovery preserves a previously known capability for the same hike but does not infer screen-off permission merely because a native task is currently running.

Operational indicators contain visible text independent of color. Critical storage, interruption, and command transitions use alert/live-region semantics; clock-aged GPS copy remains navigable but is not asserted every second. The highest-priority indicator retains its explanation while simultaneous secondary facts use compact, fully labelled rows in a bounded region above the measured recorder/guidance clearance. Critical recorder controls have dynamic labels, roles, state/hints, and at least 44-by-44-pixel targets. Start and planning controls expose a disabled busy state while startup or reconciliation is unresolved. Whole-app accessibility remains PATH-075.

Guided-start map positioning is a preflight, not recorder authority. Permission, service, or current-position failure projects canonical `start_failed` GPS status without starting blindly from an unverified trailhead distance. A successful preflight reuses the verified coordinate for the distance check rather than making a second unhandled GPS request.

## Alternatives considered

### Add GPS/storage failures to the lifecycle enum

Rejected. A hike can be recording, GPS-degraded, storage-failed, and sharing simultaneously. A giant mutually exclusive enum would contradict ADR-017 and hide combinations.

### Render scattered toasts and conditional banners

Rejected. Toasts disappear, compete for precedence, and cannot preserve simultaneous state or deterministic accessibility behavior.

### Treat any delivered observation as a fresh fix

Rejected. PATH-019 deliberately retains rejected evidence; poor or impossible observations are not reliable route fixes.

### Infer stalling from a lack of movement

Rejected. A stationary hiker with healthy GPS and a moving hiker with no accepted fixes are both valid situations. Delivery age cannot prove movement.

### Persist a second operational database model

Rejected. Lifecycle, point acceptance, recovery events, and coordinator health already supply the required facts. A coordinate-free in-process health signal closes the mounted-UI gap without duplicating recorder authority.

### Infer free space from SQLite size or wait for a write failure

Rejected. Database page count is not device capacity, and waiting for an `ENOSPC`-class failure provides no proactive warning. A small platform probe supplies capacity evidence without sentinel writes or coupling storage policy to the location task.

### Use a percentage of total device storage

Rejected. Platform free/total semantics are not sufficiently consistent for a portable ratio, and a percentage would warn far too early on large devices. The named absolute thresholds are presentation policy and can be revised with field evidence.

## Consequences

- A healthy lifecycle can no longer suppress storage, interruption, or GPS failure truth.
- Reliable-fix age advances on the existing recorder clock and is deterministic in tests.
- The UI may show several compact indicators at once; physical small-screen layout and VoiceOver/TalkBack behavior still require Android and iOS verification.
- A headless write failure that occurs with no mounted subscriber cannot itself be retained in React memory. Relaunch reconciliation and durable gap evidence remain the source of interruption truth; the UI does not promise recovery of an OS callback SQLite never received.
- The chosen 20/60-second presentation thresholds are UI policy, not PATH-019 point-acceptance thresholds. Changing them requires status-projection tests and field evidence, but not reinterpretation of stored points.
- The 256/512-MiB capacity thresholds are likewise provisional UI policy. Physical Android/iOS low-storage validation remains required before release and may justify changing them without a persistence migration.
