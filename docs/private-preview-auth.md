# Pathify private-preview authentication

## Architecture and scope

Pathify uses the existing **FastAPI + MongoDB** API and the app's owner-bound Pathify JWT. The Pennine Way map is accessible without an account; selecting Account opens the sign-in screen. No Supabase project is required or used. The connected Supabase inventory did not contain a Pathify project, so unrelated projects were not changed.

This release adds **email/password registration and sign-in for a private test only**, alongside the existing Google ID-token login:

- Passwords: PBKDF2-HMAC-SHA-256, 600,000 iterations, unique random 128-bit salt, constant-time verification. The server performs expensive hashing off its request event loop. Plaintext passwords are never persisted, returned, or logged.
- Registration: 12–1024 characters, normalized email, duplicate-safe response, and no automatic auth session. Sign in explicitly after registration. The account owns its own immutable Mongo ObjectId. New accounts always receive the user role.
- Security: case-normalized canonical email unique index for new identities; legacy case-insensitive lookup prevents duplicate identity creation. Verified Google subject is required to resume an existing Google account. Email/password accounts are not linked to Google by email address. A development login cannot claim a Google or password identity.
- Session: the existing short-lived Pathify JWT is persisted with the account owner binding and SecureStore on native; sign-in restores an active recording or recovered completion before routing new exploration to the Pennine Way.
- The API applies existing rate limits to email and IP, gives generic failure responses, and redacts invalid authentication inputs. No password reset or silent email verification is implemented.
- **Email ownership is not verified in this preview**. The screen and API explicitly show this limitation. Production rejects the unverified local email feature. Use isolated test accounts and a protected preview backend. Do not publish email registration on the internet before implementing confirmed email ownership, secure recovery, proper shared rate-limit storage and penetration testing. Public production Google sign-in remains independent.

## Server configuration (preview only)

Existing deployment secrets remain on the server. Do not commit a live `.env` or use a production database for test registrations. Use a segregated, access-controlled preview MongoDB database and dedicated JWT signing secret. The existing database library currently selects the database named `pathify` from the supplied Mongo server; therefore use a separately provisioned isolated Mongo server/cluster or explicitly configure a safe testing environment, not just a different collection.

```dotenv
APP_ENV=preview
LOCAL_EMAIL_AUTH_ENABLED=true
DEV_AUTH_ENABLED=false
API_DOCS_ENABLED=false
MONGODB_URI=<isolated-mongodb-connection>
JWT_SECRET=<preview-only-random-secret-at-least-32-bytes>
GOOGLE_CLIENT_IDS=<approved-google-web,android,ios-client-ids>
CORS_ALLOWED_ORIGINS=<exact-approved-preview-web-origin>
ALLOWED_HOSTS=<exact-preview-api-host>
PUBLIC_SHARE_BASE_URL=<approved-https-origin>
```

For an email-only protected test, Google IDs can be omitted (the Google button will be unavailable). Do not enable the developer bypass. Set `EXPO_PUBLIC_API_URL` to the actual running preview API HTTPS origin. A static website without a reachable configured backend does not provide live account registration.

The existing startup migration creates partial unique indexes `users_canonical_email` and `users_google_identity`; review the dry-run against an authorised test database first. Legacy rows are not deleted, merged or automatically rewritten. Existing duplicate Google subjects/index conflicts must be reconciled manually before deployment; do not remove existing accounts to force migration through.

## Google OAuth and native Android Credential Manager

Use the existing Pathify Google Cloud OAuth project. Client IDs are public identifiers; OAuth client secrets are not. Configure only the platforms being tested:

```dotenv
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=<web-client-id>
EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID=<existing-android-client-id>
EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=<ios-client-id-if-testing-ios>
EXPO_PUBLIC_API_URL=<verified-preview-api-origin>
```

- **Android:** uses Expo-compatible native Credential Manager via `react-native-nitro-google-signin` 2.5.0 and `react-native-nitro-modules` 0.37.2, pinned to this release. The app uses the Web OAuth client ID as the token audience and one user-initiated native account picker. Register package `com.highforce.pathify` and the SHA-1 of the **actual signing certificate** for each test/Play build in the same Google Cloud project. The Android client ID identifies package/signing setup; do not pass the Android client ID instead of the Web client ID to Credential Manager. Google Play Services must be available on the emulator/device.
- Android no longer relies on the deprecated `com.highforce.pathify:/oauthredirect` Google callback. Existing Expo schemes `pathify` and `com.highforce.pathify` remain for Pathify deep links; Android native Google identity is handled by Credential Manager. No new Firebase files or duplicate intent filters are needed when the Web ID is passed explicitly.
- **iOS:** if configured, `app.config.js` derives the registered reversed iOS OAuth client scheme from `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` and adds the native SDK's official Expo configuration plugin. Missing iOS credentials never create a fabricated scheme. Signed iOS build verification remains a separate gate.
- **Web:** keep Expo AuthSession using the exact approved HTTPS origin and `/oauthredirect` callback. Configure the consent screen and authorised origin/redirect URI in Google Cloud. The native bridge is not bundled into the web sign-in screen.
- The SDK sends only a Google ID token to the server. The app generates a random nonce per attempt, sends its SHA-256 digest to Google, and the server verifies the returned nonce plus token signature, approved audience, issuer/expiry and verified email. No additional Google API scope or offline access is requested; the SDK's local credential cache is cleared after receiving the ID token. Pathify stores its own owner-bound JWT.
- Google sign-in requires a configured Web client ID and, for iOS, the platform client ID. Missing config does not crash the page. Expo Go does not contain these native modules; use a development or release build. The signed-build/device flow and real Google Cloud project settings still need verification.

## Release validation

Run the app's existing Jest suite, TypeScript check and the server tests. The new `authSigninScreen.test.tsx`, `nativeGoogle.test.ts`, API auth tests, and `test_private_email_auth.py` test the registration/login contract, owner isolation, credential hashing, duplicate account protection, Google mapping, and private-preview gating. The HTTP test uses an isolated in-memory Mongo-compatible test double and a local-only signing key.

Live backend database reachability, Google consent/callback, final signing certificate, Android emulator/device behavior, and email ownership are separate release gates. Do not claim these are verified from mock tests. No production database or provider credentials were changed by these source changes.

References: [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [Expo authentication](https://docs.expo.dev/guides/authentication/), [Google OAuth installed apps](https://developers.google.com/identity/protocols/oauth2/native-app).
