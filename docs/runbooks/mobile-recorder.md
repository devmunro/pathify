# Mobile recorder verification

## Database startup

The native app opens `pathify-local.db` once per JavaScript process. It enables WAL and foreign keys before applying contiguous migrations. `PRAGMA user_version` advances in the same exclusive transaction as each migration, so do not edit or reorder an applied migration. Add a new migration with the next integer version and use idempotent DDL such as `CREATE INDEX IF NOT EXISTS`.

## Background location check

Use a development build rather than Expo Go on iOS. The `expo-location` config enables the iOS `location` background mode and Android background location permission.

1. Grant foreground and background ("Always") location permission.
2. Start a recording, then lock the screen for at least two location intervals.
3. Unlock the device and verify that the native foreground-service notification remains on Android and that recording can be paused, resumed, and finished.
4. Repeat on a physical iOS device; confirm the background indicator appears when enabled by the OS.

The adapter registers the TaskManager task at bundle scope so Expo can invoke it without a mounted React tree. Durable transactional point writes are intentionally owned by PATH-017 and must be completed before claiming production-grade background-recording durability.
