# ADR-024: Local hike identity navigation

- **Status:** Accepted
- **Date:** 2026-07-21
- **Decision owners:** CTO / Principal Architect
- **Work order:** PATH-024, GitHub issue #29
- **Related decisions:** ADR-017; ADR-022; ADR-023; CTO audit sections 3.3, 4.1, 4.4, and 6

## Context

The finish route previously accepted distance, duration, elevation, start time, and the complete recorded point path as URL parameters. The screen also preferred an in-memory `HikeContext` projection when available. Both sources are volatile: route payloads can be truncated, stale, forged, or exposed in navigation diagnostics, while React state disappears on process death. This duplicated SQLite's authority and allowed the finish screen to construct or upload a hike that did not match the committed local completion.

ADR-022 already requires finish to return a committed local hike ID and permits navigation only from that result. One crash window remained: completion could commit and remove the active-session checkpoint before the router consumed the ID. On relaunch, ADR-023 correctly found no active hike, but it had no unambiguous durable finish destination.

## Decision

Navigation transports identity only. The active/finish route contract contains one bounded, non-empty scalar `hikeId`; it never carries points, metrics, timestamps, owner identity, or a serialized DTO.

SQLite remains the source of truth behind that address:

1. The finish screen waits for authentication hydration and loads the snapshot with a query constrained by both `client_hike_id` and the authenticated `owner_id`.
2. A missing record and an owner mismatch produce the same unavailable state. A delayed result may publish only while the captured route/owner identity is still current.
3. Only `completed_local` is reviewable on this screen. Active, failed, discarded, deleted, `sync_pending`, and `synced` records are rejected.
4. Loading, invalid-ID, unavailable, wrong-lifecycle, and storage-failure states are explicit. No state falls back to URL values or an in-memory point array.
5. Finish does not invoke the legacy backend create/global queue. The hike and its outbox facts are already durable; owner-bound idempotent ingest is PATH-028 through PATH-034, and canonical collection persistence/retry UX is PATH-037/PATH-039.

Completion finalisation also writes an owner-specific pending-review pointer in the same exclusive SQLite transaction as `completed_local`, final metrics/outbox facts, and active-session removal. Recovery consults that pointer only when there is no owner-matching active hike. An active or locked recorder therefore outranks an older pending review at app entry.

Acknowledgement compare-and-deletes only the exact `{ownerId, hikeId}` pointer observed by the caller. **Keep on Device & Close Review** acknowledges without deleting the hike, including for short/insufficient routes; **Review Later** retains both the hike and its reminder. An absent pointer or a newer owner-matching pointer does not trap the older screen: the older review may close while the newer pointer is preserved and projected. An owner switch or stale screen cannot acknowledge another account's pointer.

## Alternatives considered

### Continue passing the complete track in route parameters

Rejected. It duplicates potentially sensitive location data, exceeds the role of navigation state, and can diverge from the committed append log and versioned metrics.

### Use `HikeContext` or another global store as the finish source

Rejected. React projections are rebuildable UI state, not durable records, and cannot survive process death between completion and navigation.

### Redirect to the latest `completed_local` hike

Rejected. "Latest" is not an acknowledgement protocol; it can reopen an old hike forever or select the wrong completion after account switching.

### Fetch the completed hike from the server

Rejected. `completed_local` intentionally precedes canonical backend persistence and must remain reviewable offline.

### Add a navigation service or a dedicated table

Rejected. One runtime-validated, owner-specific metadata pointer is sufficient for the single pending finish destination. A service or new relational model would add infrastructure without a demonstrated second consumer.

## Consequences

- The route is small, stable, non-sensitive, and safe to reconstruct after relaunch.
- Finish rendering can no longer drift from SQLite metrics or the accepted point log, and editable metadata is not falsely offered before durable metadata persistence exists.
- A fully committed completion remains discoverable after a crash before router navigation, while explicit acknowledgement prevents an index redirect loop.
- The metadata pointer remembers one pending review per local owner; completing a newer hike replaces that owner's older navigation reminder, but never deletes either hike.
- Full local database account namespacing and migration remain PATH-027.
- Owner-bound idempotent backend persistence and sync lifecycle remain Milestone 2; canonical completed-hike metadata and the full durable retry UX remain PATH-037 and PATH-039. This decision does not claim backend collection persistence in Milestone 1.
- Android and iOS simulator verification is still required because unit tests cannot prove native process-death and layout behavior.
