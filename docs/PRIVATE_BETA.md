# Pathify private beta record

## Release decision

Use the Android preview for field testing. Hold broader distribution until a native build has passed the field checks below.

## Local verification on 15 December 2026

- The first regression pass recovered all 536 mobile tests. The expanded pass covered 541 tests across 64 suites. This includes simulated native map packs and a real in-memory SQLite test for planned route creation and deletion. Run mobile tests under Node 24 for the built-in SQLite API.
- The local API suite passed 129 tests, including history pagination, retrying owner deletion and Live Share response privacy. Five integration tests require an isolated MongoDB instance. The local virtual environment lacked the pinned HTTPX dependency, which was supplied in a temporary directory for these runs.
- Type checking, zero-warning lint and static web export passed during this work. The web export does not demonstrate native GPS or offline map support.
- Database cleanup for a completed hike retains an owner and client ID record that prevents an old upload from recreating it. The server only removes Live Share records linked to that hike. Existing unlinked records require separate handling before a full deletion guarantee.
- The revised GET /hike/hikes response contains items, has_more and next_cursor. Deploy the matching client and server together. Legacy detail lookup by Mongo ID remains available. Keep existing clients on a compatible API during rollout.
- Public links have no automatic expiry. Stop sharing to clear the location and leave a summary. Revoke the link to return HTTP 410. Verify both on the deployed viewer. Export and deletion passed a local API test with disposable users. Device verification, production telemetry, rollback and platform privacy review remain open.
- Before a field trial, use a short disposable hike and a second phone. Confirm Google sign-in, save and reopen a planned route, start recording, lock the phone and walk, then open the shared link on the second phone. Send one cheer and check for the hiker notification while the map is open. Confirm the last GPS time advances, stop sharing, reload, revoke and reload again. Finish, reopen and delete the test hike and route. Confirm deletion after restart.

## Field acceptance

Use test accounts with synthetic routes and record the platform, OS, build identifier and outcome. Do not paste coordinates, credentials or share URLs into issues.

| Check | Required evidence |
| --- | --- |
| Local route | Save a previously calculated walking route without connectivity. Restart. Confirm exactly one route appears in Saved and its title, distance and line match. |
| Offline map | Download a multi-section corridor. Pause, restart, resume, then verify Ready. Restart in airplane mode and pan across each section at zoom levels 10 through 15. Check map labels, line, attribution and GPS independently. |
| Interrupted map | Stop a download with incomplete sections. Confirm it never appears ready. Retry, remove and restart. Check native pack removal and remaining disk space. |
| GPS | On Android and iOS record 60 minutes including 20 offline and 20 screen-locked. Pause and resume. Inspect gaps, timestamps, battery use, location accuracy and permission changes. |
| Finish | Finish an untitled hike offline and kill the process before upload. Reopen Activity and detail. Verify provisional duration, altitude and pending state. |
| Upload | Restore service, drop a successful response and retry. Confirm a single server hike, ordered points, one activity card, one contribution to totals and no remaining pending badge. |
| Isolation | Switch accounts after the offline finish and before reconnect. Confirm no private route, map metadata, stats, queued action or activity appears for the other account. |
| Failure and recovery | Verify low storage, denied location access, forced restarts, permanent sync rejection and retry. Capture only redacted diagnostics. |

## Commands

Run `npm run typecheck`, `npm run lint:ci`, `npm test -- --runInBand` and `npm run export:web` from pathify-app. Run `python run_tests.py --require-mongo-integration` from server in the isolated integration environment defined by the GitHub workflow. The integration suite drops the pathify_integration database, so use a disposable server.
