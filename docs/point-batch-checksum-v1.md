# Point batch checksum v1

`pathify-point-batch-checksum-v1` defines the bytes hashed by the point-batch ingest protocol. It is deliberately independent of Python or JavaScript's default date and number formatting.

## Canonical input

Build this wrapper, excluding the request's `checksum` field:

```json
{
  "algorithm": "pathify-point-batch-checksum-v1",
  "batch": { "...all validated batch fields except checksum...": "..." },
  "client_hike_id": "...URL hike UUID..."
}
```

Apply these rules recursively:

1. Sort every object's keys by ascending Unicode code point. Protocol keys are ASCII.
2. Preserve array order.
3. Serialize UUID values as lowercase canonical strings.
4. Normalize timestamps to UTC, truncate sub-millisecond precision, and emit exactly three fractional digits with `Z`, for example `2026-08-17T09:00:00.000Z`.
5. Replace every binary64 value with the string `f64:` followed by its 16 lowercase big-endian IEEE-754 hex digits. Normalize both signed-zero encodings to `f64:0000000000000000`. NaN and infinities are invalid before canonicalization.
6. Keep integers as base-10 JSON numbers and booleans/null as JSON primitives. Point sequences are capped so they and the next-sequence acknowledgement are exactly representable in JavaScript.
7. Encode strings as JSON without Unicode normalization. Emit compact UTF-8 JSON with no insignificant whitespace.
8. SHA-256 the resulting bytes and encode the digest as 64 lowercase hexadecimal characters.

In JavaScript, use a `DataView` with `setFloat64(offset, value, false)` for the big-endian float representation. `Date.toISOString()` supplies the required UTC millisecond form. Do not hash ordinary `JSON.stringify` number rendering.

## Golden fixture

The exact canonical bytes for a mixed accepted/rejected batch are in [`server/tests/fixtures/point_batch_checksum_v1.canonical.json`](../server/tests/fixtures/point_batch_checksum_v1.canonical.json). Their SHA-256 digest is:

```text
edb797286860d134d268ff48fd253f6ded49786ef56a5cf7aae7328fbf582e46
```

Implementations must assert both the exact fixture bytes and this digest. The fixture includes a deterministic long-gap segment ID and rejected raw sensor evidence so those protocol cases cannot drift.
