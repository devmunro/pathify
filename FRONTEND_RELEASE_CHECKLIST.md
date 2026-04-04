# Pathify Frontend Release Checklist

Date: 2026-04-03

## Goal

Ship an Android build that:

- points to the live backend
- uses the correct Google auth config
- hides dev-only access
- survives real install, login, restart, and logout flows

This checklist is written for the current Pathify setup:

- Expo / EAS
- Android-first release
- backend hosted on Render

## 1. Pre-Build Configuration

These values must be present in EAS environment configuration before building preview or production.

Required public env vars:

- `EXPO_PUBLIC_API_URL`
- `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID`
- `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`
- `EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN`
- `EXPO_PUBLIC_ENABLE_DEV_LOGIN`

Production-like values:

- `EXPO_PUBLIC_API_URL=https://pathify-x7r8.onrender.com`
- `EXPO_PUBLIC_ENABLE_DEV_LOGIN=false`

Important:

- preview/release builds do not magically read your local `.env.local`
- if these values are missing in EAS, the build can boot with broken config or crash
- after changing EAS env vars, you must rebuild

## 2. Backend Readiness

Before shipping a frontend build, confirm the backend is healthy.

Check:

- `/healthz` returns `200`
- `/readyz` returns `200`
- environment reports `production`
- Render startup logs show no validation failures

Backend expectations:

- `APP_ENV=production`
- `DEV_AUTH_ENABLED=false`
- `API_DOCS_ENABLED=false`
- `ALLOWED_HOSTS` includes the live backend host
- `CORS_ALLOWED_ORIGINS` is set for current or near-future browser usage

## 3. Android Auth Configuration

Confirm the native Android auth setup matches Google Cloud.

App-side:

- package name: `com.highforce.pathify`
- scheme includes `com.highforce.pathify`
- Android redirect URI: `com.highforce.pathify:/oauthredirect`

Google Cloud:

- Android OAuth client matches `com.highforce.pathify`
- SHA-1 matches the keystore used for the build being installed
- web client ID matches the backend Google verifier setup

## 4. EAS Build Profiles

Current profiles in [eas.json](C:/Users/jerry/Documents/MAIN/2026/Pathify/pathify-app/eas.json):

- `development`
- `preview`
- `production`

Use:

- `development` for dev-client iteration
- `preview` for installable internal QA builds
- `production` for final release builds

Recommended commands:

```bash
eas build --platform android --profile preview
```

```bash
eas build --platform android --profile production
```

## 5. Build Verification

For every new preview or production candidate:

1. Install the build fresh on a device.
2. Launch signed out.
3. Confirm dev login is not visible.
4. Complete Google sign-in.
5. Confirm the app routes into the main tabs.
6. Force close and reopen.
7. Confirm session restore works.
8. Log out.
9. Reopen and confirm the app stays signed out.

## 6. Auth QA Checklist

Expected pass conditions:

- Google sign-in works in the installed build
- no unmatched route page appears
- no invalid Google token error appears
- branded loading screen shows during session restore
- signed-in users do not flash back to the login screen on boot
- logout clears the session fully

Optional but recommended:

- sign in, kill app, disable internet, reopen
- confirm the app does not immediately log the user out just because validation cannot reach the backend

## 7. Core Product QA Checklist

Before release, verify:

- home loads featured and nearby hikes
- activity loads without crashing
- saved routes and favorites load
- hike recording starts and ends cleanly
- planned routes can be saved
- offline writes queue correctly
- queued sync can be retried from settings

## 8. Visual and Metadata QA

Confirm:

- app icon is correct
- splash screen is correct
- package name is correct
- version/build number is correct
- permissions copy is understandable
- no debug/dev copy leaks into the release UI

## 9. Store-Readiness Checks

Before public release:

- privacy policy URL exists
- app description and screenshots are ready
- permission justifications are ready
- location/background usage is clearly explained
- final AAB builds and installs correctly

## 10. Release Gate

Do not ship until all are true:

- live backend is healthy
- release build has the correct env vars
- dev login is disabled
- Google auth works in installed build
- session restore works after app restart
- logout works cleanly
- core flows are smoke-tested

## 11. Common Failure Modes

### Preview or production build crashes on launch

Most likely causes:

- missing EAS env vars
- native dependency added without rebuilding
- invalid API or auth configuration bundled into the app

### Google sign-in opens but does not complete

Most likely causes:

- wrong Android client ID
- wrong SHA-1
- backend verifier not accepting the client audience
- incorrect redirect configuration

### App talks to localhost or wrong backend

Most likely causes:

- `EXPO_PUBLIC_API_URL` missing at build time
- stale build installed after env changes

## 12. Current Pathify Notes

Known good direction:

- preview build worked after adding env vars to EAS
- missing build-time env configuration was a real issue
- session restore and branded auth loading are now implemented
- secure token storage is now in place with `expo-secure-store`

## 13. Recommended Next Release Habit

For every candidate build:

1. confirm backend health
2. confirm EAS env vars
3. build preview
4. install and run auth checklist
5. run core product smoke tests
6. only then cut production build
