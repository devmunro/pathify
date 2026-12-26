# Point batch sync state v1

The owner-scoped reconciliation endpoint is:

```http
GET /hike/hikes/{client_hike_id}/sync-state?after_sequence={optional_batch_boundary}&limit={1..200}
```

`limit` defaults to 100. `after_sequence` is omitted for the first page and otherwise must equal the `last_sequence` of a committed receipt. A missing hike or another owner's hike returns `404`; an ahead or non-boundary cursor returns `409`; malformed UUIDs or query bounds return `422`.

The strict response is:

```json
{
  "client_hike_id": "b39ca3a8-29b8-4fcf-836a-eba8e4b213e0",
  "hike_version": 1,
  "lifecycle": "recording",
  "latest_sequence": 149,
  "next_sequence": 150,
  "final_sequence": null,
  "batch_count": 2,
  "point_count": 150,
  "accepted_count": 147,
  "rejected_count": 3,
  "receipts": [
    {
      "batch_id": "ed6e8b7d-ea98-4fe9-9480-fbc73ea5904f",
      "device_session_id": "3ab763ef-9e4b-4e39-899f-63dd813a1037",
      "first_sequence": 0,
      "last_sequence": 99,
      "point_count": 100,
      "accepted_count": 98,
      "rejected_count": 2,
      "checksum": "0000000000000000000000000000000000000000000000000000000000000000"
    }
  ],
  "has_more": true,
  "continuation_after_sequence": 99
}
```

The cumulative counts and latest sequence belong to one captured server snapshot. Receipt pages contain immutable identities, counts, and checksums only—never point arrays or hike paths. `continuation_after_sequence` is the last returned receipt boundary only when `has_more` is true; otherwise it is null. Batches committed after the snapshot are excluded and appear on a later reconciliation request.

Before reading the snapshot, the server repairs a bounded contiguous prefix of valid pending reservations. A valid reservation ahead of a gap remains pending. Terminal or impossible overlapping reservations are marked aborted and release their sequence-range reservation; they are never returned as acknowledgements.

Finalisation uses the same repair and requires `final_sequence` to equal the authoritative `latest_sequence` exactly. A hike with no acknowledged point batches must finalise with both values null. Ahead, behind, missing-gap, or pending-reservation claims return `409`; replay of the identical committed finalisation returns the same canonical hike.
