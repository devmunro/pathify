# Pathify Frontend Production Roadmap

Date: 2026-04-03

## Goal

Ship a frontend that is reliable, polished, secure enough for real users, and ready for Android release and future web-sharing flows.

This roadmap is split into:

- release blockers
- pre-launch hardening
- product polish
- release operations

## Current Status

Already improved:

- Google login flow is working again on Android
- native redirect handling has been stabilized
- login UI and loading behavior have been improved
- backend integration is now much safer and more production-shaped

Still needed for a truly production-ready frontend:

- release-grade auth verification
- stronger session and token handling
- offline sync completion
- consistent loading and error states
- better test coverage
- Android release checklist and store readiness

## Phase 1: Release Blockers

These must be true before public release.

### 1. Production auth reliability

Checklist:

- [ ] Google sign-in works in a release build, not only a dev client
- [ ] redirect/callback behavior works after cold app start and app resume
- [ ] sign-in succeeds consistently against the live production backend
- [ ] logout works cleanly
- [ ] session restore works correctly after app restart
- [ ] dev login is hidden or disabled in production builds

Definition of done:

- a normal Android user can install the app, sign in with Google, reopen the app later, and still have a valid session

### 2. Safe production configuration

Checklist:

- [ ] production API base URL points to the live backend
- [ ] dev and production env vars are clearly separated
- [ ] Google client IDs match the final Android package and signing config
- [ ] no debug or dev-only UI is visible in release builds
- [ ] release build is tested outside Expo Go

Definition of done:

- production builds use the right backend and auth configuration without any dev shortcuts leaking through

### 3. Critical user flows must be stable

Checklist:

- [ ] sign in
- [ ] load featured and nearby hikes
- [ ] record a hike
- [ ] save a planned route
- [ ] view activity
- [ ] favorite/unfavorite editor hikes
- [ ] recover cleanly from network loss or backend errors

Definition of done:

- the core app journey works predictably for real users

## Phase 2: Pre-Launch Hardening

These should be finished before launch to real users at scale.

### 4. Session and token handling

Checklist:

- [ ] review where auth tokens are stored
- [ ] use the safest practical storage option for production
- [ ] handle expired or invalid sessions cleanly
- [ ] force sign-out or refresh behavior when auth becomes invalid
- [ ] avoid silent auth failures that leave the UI in a broken state

Definition of done:

- auth state is recoverable, predictable, and not fragile across app restarts

### 5. API, loading, and error handling

Checklist:

- [ ] every important screen has a proper loading state
- [ ] every important screen has a proper empty state
- [ ] every important screen has a proper error state
- [ ] API failures produce useful user-facing messages
- [ ] retry behavior exists where it helps
- [ ] the app does not flash incorrect or stale UI during async transitions

Definition of done:

- users understand what the app is doing and what went wrong when something fails

### 6. Offline and sync completion

Checklist:

- [ ] finish replay support for queued offline actions
- [ ] handle `PUT`, `PATCH`, and other queued mutations consistently
- [ ] prevent duplicate submissions or ghost state
- [ ] expose sync state in the UI when useful
- [ ] define how conflicts should behave

Definition of done:

- offline behavior is trustworthy and does not mislead users into thinking unsynced data is safe when it is not

### 7. Navigation and startup reliability

Checklist:

- [ ] app startup does not flash the wrong screen
- [ ] auth loading and home loading are clearly separated
- [ ] deep links behave correctly
- [ ] Google callback handling is stable across app resume and reopen
- [ ] route guards are consistent

Definition of done:

- app launch and navigation feel intentional rather than race-condition driven

## Phase 3: Product Polish

These are what make the app feel launch-ready, not just technically functional.

### 8. UX polish

Checklist:

- [ ] loading screens feel branded and intentional
- [ ] empty states help users know what to do next
- [ ] network failures are communicated clearly
- [ ] permission-denied flows are understandable
- [ ] location/background tracking copy is user-friendly
- [ ] visual polish is consistent across auth, home, map, and profile flows

Definition of done:

- the app feels trustworthy, clear, and premium enough for real users

### 9. Privacy and trust

Checklist:

- [ ] privacy policy exists
- [ ] terms exist if needed
- [ ] location usage is explained clearly
- [ ] users understand why background permissions are requested
- [ ] account and session state is understandable

Definition of done:

- users are not surprised by what the app collects or why it asks for access

### 10. Type safety and maintainability

Checklist:

- [ ] reduce `any` usage in critical flows
- [ ] clean up duplicated auth and API logic
- [ ] review hooks/effects for unstable behavior
- [ ] centralize shared frontend state where appropriate
- [ ] make release-critical code easier to reason about

Definition of done:

- future frontend changes are less brittle and easier to test

## Phase 4: Release Operations

These make the frontend truly releasable and maintainable after launch.

### 11. Frontend test baseline

Checklist:

- [ ] add tests for auth screen behavior
- [ ] add tests for auth success/failure handling
- [ ] add tests for API client basics
- [ ] add tests for sync manager behavior
- [ ] add a smoke test for the most important navigation flow

Definition of done:

- the highest-risk frontend flows are protected from regressions

### 12. Android release readiness

Checklist:

- [ ] final package name and signing config are confirmed
- [ ] Google auth works in release APK/AAB
- [ ] app icons, splash, and metadata are correct
- [ ] location/background permissions are justified clearly
- [ ] app is tested on multiple real devices

Definition of done:

- the Android release build is store-ready and technically stable

### 13. Release checklist

Checklist:

- [ ] production env vars are documented
- [ ] Android build steps are documented
- [ ] Google auth setup is documented
- [ ] backend URL and release config are verified before shipping
- [ ] rollback plan exists for bad releases

Definition of done:

- releasing the frontend is a repeatable process, not memory work

## Recommended Execution Order

If time is tight, do the work in this order:

1. release auth verification
2. session/token handling cleanup
3. offline sync completion
4. loading/error state audit
5. Android release validation
6. frontend tests
7. final UX/store polish

## Release Gate

Do not call the frontend production-ready until all of these are true:

- Google login works in release builds
- production config points at the live backend
- dev login is not exposed in production
- core flows are stable
- offline behavior is honest and predictable
- critical screens have real loading/error states
- permissions and privacy messaging are in place
- a frontend test baseline exists
- Android release build is verified on real devices

## Immediate Next Tasks

The best next implementation steps are:

1. audit the current auth/session flow for production-only behavior
2. review and finish offline sync support
3. add a frontend release checklist for Android and Google auth
