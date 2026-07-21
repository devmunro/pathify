# ADR-022: Durable recorder lifecycle saga

- **Status:** Accepted
- **Date:** 2026-07-21
- **Decision owners:** CTO / Principal Architect
- **Work order:** PATH-022, GitHub issue #27
- **Related decisions:** ADR-017; CTO audit sections 4.2–4.5 and 10.2

## Context

Pathify must coordinate two authorities with different transaction models: SQLite owns durable hike state and Expo/OS location services own whether native updates are running. They cannot participate in one ACID transaction. Previously the UI created a durable `recording` row before native startup was acknowledged, stopped the native task before recording finish intent, cleared the active session separately from completion, and navigated even when completion failed.

That ordering can claim a hike is Recording while no task runs, claim completion while the task still runs, or lose the only recovery boundary during a process death. React state and best-effort catch blocks cannot repair those states reliably.

## Decision

Use a small compensating lifecycle saga with SQLite as the durable authority and explicit native-task postconditions.

### Start

1. Complete permission and initial-fix preflight without publishing a hike.
2. In one exclusive SQLite transaction, create the hike as `preparing`, create its summary, persist the accepted seed point and point outbox fact, and create the active session with a stable pending-start operation ID.
3. Start the native task and verify that it is running.
4. In one exclusive transaction, compare-and-set `preparing` to `recording`, append the start event and outbox facts, and clear the pending operation.
5. Only this confirmed result may project Recording to the UI.

If native startup or confirmation fails, first stop and verify the task, then atomically mark the prepared hike `start_failed` and clear its session. If compensation cannot finish, retain the pending operation for recovery rather than inventing success.

### Pause and resume

PATH-021’s compensated boundary remains: native state is verified, then SQLite compare-and-sets the lifecycle/event. A database failure restores the prior native state. Resume always creates a fresh segment.

### Finish

1. In SQLite, attach a stable pending-finish operation and the prior lifecycle to the active session.
2. Stop the native task and verify that it is stopped.
3. In one exclusive transaction, compare-and-set the prior lifecycle to `completed_local`, append the terminal event/outbox facts, checkpoint versioned provisional metrics, write the owner-scoped pending-review pointer required by ADR-024, and delete the matching active session.
4. Return the committed local hike ID. Navigation is permitted only from that result and carries only the ID.

If stop or finalisation fails, restore the native state implied by the prior lifecycle and cancel the finish intent. If compensation fails, keep the intent recoverable and surface degraded operational state.

Pending operations are local recovery facts stored in the existing active-session checkpoint. They are not new public lifecycle values and are never serialized as `HikeDTO` fields.

## Alternatives considered

### Treat the OS call and SQLite writes as one operation

Rejected. No shared transaction exists, so this only hides failure windows.

### Publish Recording first and clean up later

Rejected. A crash between publication and native acknowledgement leaves a durable lie and violates the Milestone 1 start invariant.

### Stop first and save finish state afterward

Rejected. A database failure leaves a durable Recording hike with tracking stopped and no recorded user intent.

### Add `starting` and `finishing` to the public lifecycle

Rejected. ADR-017 already has `preparing`, and finish intent is an internal recovery stage rather than a product lifecycle. Expanding the public contract would couple API consumers to a local orchestration detail.

### Delete failed starts or partial evidence

Rejected. Retaining `start_failed` and pending-operation evidence makes recovery and support diagnosis possible; bounded draft pruning already owns later cleanup.

## Consequences

- Start/finish commands require injected repository, native-task, clock, and ID boundaries so ordering and compensation can be tested without React.
- The active-session checkpoint must survive process death with any pending operation intact; PATH-023 owns reconciliation on relaunch.
- `completed_local` remains a durable local terminal boundary with provisional, versioned device metrics. Backend canonicalisation remains later work.
- Repeated/stale commands are rejected or idempotent through operation IDs and lifecycle compare-and-set checks.
- UUID generation and authenticated owner identity are supplied at start; hard-coded `local-device` ownership is not an acceptable new durable record.
- A failure of both the primary step and compensation cannot be made healthy automatically. UI must expose it as critical operational state; PATH-025 owns that presentation.
