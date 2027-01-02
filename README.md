# Pathify

**Explore the Pennine Way. One stage at a time.**

Pathify is a mobile-first hiking planner built with Expo, React Native, TypeScript, Mapbox, FastAPI and MongoDB. The Pennine Way workspace focuses on the National Trail between Edale and Kirk Yetholm, including the Bowes Loop alternative. It is designed for use alongside official trail information, not as a substitute for a navigational map or current access advice.

## Experience

| Feature | What it does |
| --- | --- |
| Trail explorer | 16 selectable stages, an entire-route overview, named stage markers and searchable places |
| Mapbox | Outdoors and Satellite Streets basemaps, 3D terrain, selection focus and marker visibility |
| Bowes Loop | The mapped branch through Bowes, distinguished from the main route |
| Progress | Complete or undo stages, filter remaining/completed stages, switch miles/kilometres |
| Planning export | Download/share a GPX of the current selection with source and planning warnings |
| Account | Google sign-in and private-preview email/password registration through the existing API, with guest map access |
| Private by default | Device-local progress separated by signed-in account; explicit public-token configuration |

Existing recording, route-planning and activity features remain available at the legacy entry point `/legacy`.

## Architecture

```mermaid
flowchart LR
  U[Web or native mobile client] --> P[Pennine Way workspace]
  P --> G[Packaged licensed geometry]
  P --> L[Device-local account-scoped progress]
  P --> M[Mapbox SDK: optional online basemap]
  U --> A[Auth context and secure session storage]
  A --> B[FastAPI authentication API]
  B --> D[(MongoDB)]
  B --> O[Google ID token verification]
```

The map is a fixed-route planner. It does not request Mapbox Directions for each stage, upload movement or collect live GPS history. Online basemap requests require a configured Mapbox public token and network access. A route diagram remains usable on web without a token. The existing backend and legacy recording workflows are preserved. Email ownership is unverified in the isolated preview mode; public production registration is deliberately disabled until a verified-email and recovery flow is configured.

### Repository layout

```text
pathify-app/
  app/                        Expo Router routes and app shell
  components/pennine/         Map, stage model, guide, UI and progress persistence
  context/                    Account, recording and preference providers
  utils/                      API transport and secure session logic
  __tests__/                  Client regression and interaction tests
  scripts/pennine/            Geometry generator
server/
  routes/                     FastAPI endpoints
  schemas/                    Request and response validation
  services/                   Auth, data access, and domain logic
  tests/                      Backend regression and integration tests
docs/                         Architecture, contracts and release notes
```

## Run locally

Requirements: Node.js 24 (matches the workflow), Python version supported by `server/runtime.txt` or the root runtime file, a configured development MongoDB instance, and Android Studio or Xcode for native development. RNMapbox requires a custom development client; stock Expo Go cannot run the native Mapbox module.

### Web

```bash
cd pathify-app
npm ci
npm run web
```

The Pennine Way planner works in guest mode with packaged route data. Configure the existing public environment variables using your development environment (never commit credentials):

| Variable | Purpose |
| --- | --- |
| `EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN` | Public `pk.` Mapbox access token; limited to required permissions/origins |
| `EXPO_PUBLIC_API_URL` | Verified HTTPS origin for the existing Pathify API |
| `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` | Web OAuth client ID registered for the actual website origin |
| `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID` | Android OAuth client ID for the package and signing fingerprint |

For personal map testing, a public token can also be added in Settings. Never use a Mapbox `sk.` token or a database/service-role secret in frontend code.

### Native Android

Use the existing Expo development-client profile and a configured Android SDK. Run `npm run android` to launch a local development build, or use the existing authenticated EAS workflow for a final internal/production APK only after the release checklist passes. The Android package is `com.highforce.pathify`. Google OAuth configuration must match the signing fingerprint and intent scheme. Do not add new credentials to the public repository.

### API

```bash
cd server
python -m venv .venv
# Activate the virtual environment for your platform.
pip install -r requirements.txt
# Configure MongoDB, JWT signing, allowed origins/hosts and Google OAuth.
python -m scripts.apply_database_schema
uvicorn app:app --reload --port 8000
```

See the backend configuration, [Pennine Way release checklist](docs/PENNINE_RELEASE_CHECKLIST.md), and [private-preview authentication documentation](docs/private-preview-auth.md) for deployment prerequisites. A successful unit test is not proof that a live OAuth provider or deployed database has been configured.

## Quality gates

```bash
cd pathify-app
npm run lint:ci
npm run typecheck
npm test -- --runInBand
npm run export:web
```

Run backend unit and MongoDB integration tests using the documented server commands. Use a dedicated test database and test accounts; never run destructive tests against production.

## Route data and safety

- [Natural England National Trails England dataset](https://www.data.gov.uk/dataset/ac8c851c-99a0-4488-8973-6c8863529c45/national-trails), Open Government Licence v3.0. © Natural England copyright; contains Ordnance Survey data © Crown copyright and database right 2026.
- [GOV.UK Pennine Way National Trail guide](https://www.gov.uk/government/publications/visit-a-national-trail-in-england/pennine-way-national-trail), June 2026: 268 miles / 431 km headline distance, 16 example stages.
- [National Trails](https://www.nationaltrail.co.uk/en_GB/trails/pennine-way/) for up-to-date route, access, diversions and walking advice.
- Some approximate stage anchors derive from © OpenStreetMap contributors. Route geometry is compressed without inventing shortcuts or straight-line connections.

The direct mapped alignment is shorter than the official headline distance because variants and source geometry differ. The Bowes Loop selection measures its branch only, not the entire Tan Hill–Middleton stage. Distances shown as guide distances are rounded, not measured instructions. Consult official signs and maps; the app does not monitor hazards, closures, weather or emergency services.

## Licence

See [LICENSE](LICENSE) for the original Pathify software licence. Third-party data, Mapbox basemaps and other assets remain subject to their separate terms.

Built by [devmunro](https://github.com/devmunro).
