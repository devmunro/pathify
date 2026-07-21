# ADR-023: Recorder recovery reconciliation

- **Status:** Accepted
- **Date:** 2026-07-21
- **Decision owners:** CTO / Principal Architect
- **Work order:** PATH-023, GitHub issue #28
- **Related decisions:** ADR-017; ADR-022; CTO audit sections 4.3–4.5

## Context

After process death, SQLite may contain an active hike and working checkpoint while Expo reports the native location task as either running or stopped. ADR-022 can also leave a stable pending start or finish operation when the process dies between its durable and native steps. React cannot safely infer the result from one authority alone.

The earlier recovery path read the hike, points, summary, and metadata separately, then upserted an older reconstructed checkpoint. A headless callback could commit between those operations and have its sequence, segment, metric accumulator, or pending intent overwritten. It also projected `recording` before reading native task state.

## Decision

Recovery is a serialized reconciliation command, not a database read followed by best-effort task startup.

1. Under one exclusive SQLite transaction, select all owner-matching recoverable hikes, reject ambiguity or a mismatched metadata checkpoint, rebuild working references and provisional numeric metrics from the append log, preserve stable pending-operation IDs, and return a transaction-consistent snapshot.
2. Read the native task state before publishing an active React projection.
3. Reconcile according to this matrix:

| Durable fact | Native task | Reconciliation |
|---|---|---|
| Pending start | Running | Confirm the same operation and start event, then publish `recording`. |
| Pending start | Stopped | Mark `start_failed`; do not publish an active hike. |
| Pending finish | Either | Stop and verify, then finalise the same intent. Do not cancel the user's finish during relaunch. |
| `recording` | Running, no durable gap | Publish only after the check. |
| `recording` | Stopped or durable sequence gap | Commit `interrupted`, start and verify, then resume with a fresh segment. |
| `interrupted` | Either | Ensure the task runs, then resume with a fresh segment; compensate to stopped on durable failure. |
| `paused` | Running | Stop and verify; remain paused. |
| No owner-matching active hike, pending ADR-024 review | Stopped | Return the exact completed local hike ID for finish navigation. |
| No owner-matching active hike | Running | Stop the orphan task without exposing another owner's data. |

If native restart fails after `interrupted` commits, retain and project the durable interrupted hike with degraded operational health. If task state is unknown or the authorities cannot be aligned, do not publish `recording`.

Recovery runs after authentication hydration and again when the app becomes active. It shares the lifecycle command single-flight boundary with start, pause, resume, and finish. Commands remain unavailable while reconciliation is in progress.

Each authentication transition creates a new owner-generation scope, including a logout and subsequent login to the same account. React hides projections from any earlier scope immediately. A recovery request arriving behind another recovery or lifecycle command is queued and drained; results and delayed snapshot reads may publish only when their captured owner-generation and active hike still match.

A durable sequence gap is acknowledged with validated metadata containing the device-session namespace, the highest missing sequence, and a deterministic versioned fingerprint. A later relaunch suppresses only that acknowledged boundary; a higher missing sequence creates another explicit interruption. Causality between the interruption and its resume is based on durable event insertion order rather than wall-clock equality.

The interruption timestamp is bounded to the current recording segment. It is the latest valid receipt in that segment, or the segment's `recording_started`/`resumed` event when no point arrived. A pre-pause or prior-segment point can therefore never move a post-resume interruption backwards or bridge the paused interval.

Raw Live Share IDs are bearer capabilities and must not be copied into SQLite as part of recorder recovery. A future recoverable Live Share implementation must keep the capability in SecureStore and persist only an opaque owner-scoped reference. That M5 protocol is separate from recorder working references.

## Alternatives considered

### Trust SQLite lifecycle and start the task blindly

Rejected. It can show Recording while startup failed, restart a deliberately paused hike, and cannot resolve pending operations.

### Trust native task state

Rejected. A running task without a matching owner-scoped durable session is an orphan and must not authorize access to another account's hike.

### Reconstruct state in React

Rejected. React may not be mounted for headless callbacks and its refs are neither durable nor serialized with SQLite writes.

### Add a recovery service or new database table

Rejected. The existing metadata checkpoint and lifecycle/event log are sufficient when runtime-validated and accessed within one exclusive transaction.

## Consequences

- Missing-task recovery creates explicit interruption/resume events and a fresh segment, so distance and moving time never bridge an unobserved gap.
- Session and summary metric checkpoints are rebuilt from retained points, so a finite but incorrect numeric value is not trusted merely because its version and point count match.
- Post-finish callbacks are retained as raw evidence but rejected from metrics while the finish intent is pending.
- Owner filtering prevents recovery projection from disclosing a different account's active hike. Full local-data namespacing and account-switch migration remain PATH-027.
- Ordinary process death and app relaunch are deterministic in tests. Continued delivery after explicit Android force-stop or iOS force-quit is platform-controlled and cannot be promised; physical validation remains required.
