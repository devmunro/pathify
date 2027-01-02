# Pennine Way release checklist

This is the testing release of Pathify's Pennine Way workspace. Keep the original app on `/legacy` and the feature branch separate until the full release is approved.

## Pre-build (local; no GitHub/Vercel build minutes)

- [ ] TypeScript and zero-warning lint.
- [ ] Client suite including account-scoped progress persistence, stage selection/reset, route continuity, Bowes alternative, GPX export and public-token validation.
- [ ] Backend auth unit tests and isolated Mongo integration tests (not production).
- [ ] Responsive desktop and mobile browser smoke using guest route data, no accidental external geocode/Directions calls.
- [ ] Android emulator/dev client test if SDK, device and native runtime are available.
- [ ] Credentials check: existing API HTTPS origin; Google registered Android package/signing SHA and web origin; map token with appropriate restrictions.
- [ ] Live sign-in and registration test against the correct deployed API using test credentials only. Account isolation, invalid password, duplicate account, logout, Google callback and recovery paths.
- [ ] Release scope review: no personal credentials in Git history, no public deployment before approval, no unrelated database/service changes.

## Single final build

Run one final web export and package it for the private test environment. For a native APK, run one existing authorized GitHub Actions / EAS workflow against the verified commit, only after runtime configuration and backend/API compatibility are established. Avoid parallel jobs that produce duplicate deployments, and avoid automatic builds on the feature branch. If a final build fails, inspect and fix the cause before at most one retry. Do not repeatedly trigger builds.

## User testing

1. Open the private website or install the one verified test APK.
2. On the map, select stage 10 by searching “High Force”, inspect the route and mark the stage complete; optionally undo it.
3. Select the Bowes Loop and verify the map highlights the branch.
4. Switch miles/kilometres and persist progress on reopening.
5. Test Mapbox outdoors/satellite/terrain using the configured public token.
6. Sign in with a test email account, then sign out and test the Google sign-in callback using the authorized Google account.
7. Check GPX export and link handling; if outdoors, use official maps/signposts and do not rely on the app for live navigation.

Record the exact branch commit, test counts, build identifiers, link and limitations with the handoff. A local/static build without API or Mapbox credentials is a guest planner preview, not a verified production sign-in or basemap release.
