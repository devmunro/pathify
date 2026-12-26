# ADR-027: Completed-hike publication, history, and data-rights boundary

- Status: Accepted for Milestone 3 implementation
- Date: 2026-08-17
- Owners: Backend, mobile, privacy, and product engineering
- Related: ADR-017, ADR-024, PATH-033, PATH-037–046

## Context

The recorder now owns durable raw points, lifecycle events, provisional metrics, and an outbox. The ingest service owns bounded acknowledged point batches. Legacy history endpoints still return embedded paths, Activity truncates and totals only the returned rows, UI units conflict, and user deletion/export do not provide a durable auditable result.

Milestone 3 needs one publication boundary that preserves the v1 `HikeDTO` fields, recomputes trustworthy server metrics, keeps local completions reviewable until acknowledgement, paginates history without raw paths, and gives the account owner explicit export/deletion controls.

## Decision

### Completed-hike publication

1. The client hike UUID remains the stable cross-device identity. Server `_id` is an implementation detail; APIs and mobile deduplication use `client_hike_id`.
2. Finalisation is accepted only after PATH-033 proves the server's contiguous acknowledged sequence exactly equals `final_sequence`. Null is valid only when both sides have no ingested points.
3. The finalisation command carries a bounded immutable publication envelope: title, notes, end time, final sequence, ordered segment/lifecycle events, provisional metric/version evidence, route identity/version, and finalisation identity/version. Raw points are never embedded; they remain in `hike_point_batches`.
4. Segment events are stored in a separate owner/hike collection with stable event IDs and an owner/hike/event unique index. The local segment-event and summary outbox rows are consumed by the finalisation assembler and are acknowledged only after the server publication acknowledgement commits.
5. A durable `hike_finalizations` reservation records the immutable command fingerprint, calculated metric revision, and `pending`/`committed` state. A retry repairs an interrupted publish and returns the identical result. The same finalisation identity with different immutable input is `409`.
6. Device metrics are provisional evidence. The backend recalculates canonical distance, duration, pause/moving time, elevation, extrema, and accepted point count from retained accepted points plus ordered lifecycle events.
7. Each server calculation creates an immutable metric-revision document containing algorithm versions, input high-water sequence, calculation time, values, and fingerprint. The hike points at one current canonical revision; algorithm changes create a new revision instead of silently changing historical meaning.
8. The canonical hike document stores the bounded `HikeDTO` read model and no raw point/path array. Legacy compatibility paths may remain only as bounded snapshots until their migration is complete.

### Local pending and history read models

9. `completed_local` and `sync_pending` hikes remain reviewable from SQLite with no network or prior API cache. Closing the Finish screen never deletes the hike or its outbox.
10. Activity merges owner-scoped local pending summaries with server summaries and deduplicates them by `client_hike_id`. When the server acknowledgement arrives, the same card changes state; a second card is never created.
11. `GET /hike/hikes` becomes a bounded cursor page of summary/read-model DTOs. It excludes raw paths and uses a stable `(start_time, client_hike_id)` boundary. Invalid or foreign cursors fail closed.
12. `GET /hike/hikes/{client_hike_id}` returns one owner-scoped canonical detail DTO without the raw point log. Point export is a separate authenticated data-rights operation.
13. Lifetime totals come from one owner aggregate derived from canonical, non-deleted hikes. Pagination never defines totals. Finalisation, revision, and deletion use idempotent contribution identities so retries cannot double-count.
14. Stored values remain SI. One account `units` preference (`metric` or `imperial`) and locale-aware formatters control every Finish, Activity, detail, route, and settings label. A preference change never rewrites recorded values.
15. Missing images, weather, calories, ranks, and participant values remain absent. UI uses explicit placeholders and never fabricates them.

### Deletion and export

16. Owner hike deletion is an explicit idempotent cascade: hike read model, point batches, segment events, metric revisions/finalisation reservation, related Live Share state/capabilities, local cache/read-model entries, and lifetime aggregate contribution. Another owner receives `404`.
17. Account export and deletion use durable owner-scoped job documents with opaque UUIDs, immutable request identity, state transitions, attempts, timestamps, counts, and bounded failure text. Jobs are safe to resume after process loss.
18. A completed export contains machine-readable profile, preferences, routes, hikes, metric revisions, segment events, and raw/processed points. JSON is mandatory; GPX may be included as a derived convenience. Export downloads require the still-authenticated owner and are never public capability links.
19. Export artifacts expire after 24 hours. Job operational metadata expires after 30 days and contains no coordinates, email, names, tokens, or raw payloads.
20. Account deletion marks the account `deletion_pending` and revokes active sessions/capabilities before asynchronous erasure. The worker deletes owned primary data and records only a non-personal deletion manifest (job ID, completion time, collection counts, policy version).
21. Backup expiry and verified restore filtering are launch operations owned by PATH-072/PATH-074. Until those checks run, the UI and audit must describe primary-store deletion accurately and must not claim that every historical backup copy was immediately destroyed.

## Consequences

- PATH-037/038 own the publication reservation, canonical schema, server metric processor, and revision documents.
- PATH-039 consumes the existing local completion/outbox rather than inventing another finish queue.
- PATH-040/042 own cursor summaries and the single lifetime aggregate.
- PATH-041/043 consume only canonical/local summary DTOs and shared unit formatters.
- PATH-044/045 own cascade services and durable export/deletion jobs.
- PATH-046 proves one local hike becomes one server hike/card/detail through offline catch-up and that deletion/export operate on the same identity.
