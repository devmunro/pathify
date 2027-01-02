# Private release verification — 2 January 2027

## Verified application snapshot

Application source: `c4eed47f2d0fb0a65066f3adcd862ee649b2aa13` on `feature/pennine-way-map`. The private test site is a static export of this snapshot; it is not an Android APK or a production launch.

| Check | Result |
| --- | --- |
| TypeScript and lint | Passed, zero lint warnings |
| Client automated tests | 566 passed |
| Backend automated tests | 148 passed, including real isolated MongoDB integration |
| Email registration/login | Real local API and isolated MongoDB passed; no production account data touched |
| Desktop and mobile web smoke | Passed after one diagnosed hydration fix; zero page errors |
| Guest planning | Stage selection, Bowes Loop, progress persistence, units, GPX export, and invalid map-token rejection verified |
| Real Mapbox basemap | Not verified without configured public token |
| Live Google sign-in/email registration | Not verified against deployed backend |
| Native Android emulator/APK | Not built or verified in this release pass; SDK/emulator unavailable |

## Android release gate

The existing workflow run [#32](https://github.com/devmunro/pathify/actions/runs/52203228571) failed at **Reject deprecated Render API endpoint**; its Mapbox secret gate had passed. The configured intended Fly API returned HTTP 503 on both `/healthz` and `/auth/providers` during this check. Do not start another expensive Android build while these conditions remain.

1. Restore the existing authorized API environment, without creating a new paid service.
2. Confirm its HTTPS base URL, then test both liveness and readiness (database included):
   ```bash
   curl --fail --silent --show-error --max-time 15 https://pathify-api.fly.dev/healthz
   curl --fail --silent --show-error --max-time 15 https://pathify-api.fly.dev/readyz
   curl --fail --silent --show-error --max-time 15 https://pathify-api.fly.dev/auth/providers
   ```
3. Verify the API provider configuration. Email registration is explicitly private-preview-only until verified email ownership and recovery are implemented. Google must use the existing registered web client, Android application package and signing-certificate SHA. Never use the old Render origin, print secret values, or place private credentials in Git.
4. Verify the Android workflow's configured API URL, Mapbox public token and Expo credential. Test real Google and private email authentication against the authorized test environment before packaging.
5. Only when these conditions pass, run the existing Android workflow once against the verified feature branch. If it fails, diagnose and correct the specific failure before one retry at most. Validate APK artifact and package metadata, then test on a native emulator or actual Android device. Do not grant production access or publish to Play automatically.

No new GitHub Actions run or Vercel deployment was triggered during this verification. Existing main/develop branches were not modified. Do not merge unrelated deployment changes merely to clear a gate.
