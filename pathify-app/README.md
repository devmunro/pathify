# Pathify app

Expo/React Native client for Pathify. See the [project README](../README.md) for architecture, setup, Mapbox and API configuration, and the [release checklist](../docs/PENNINE_RELEASE_CHECKLIST.md).

The home route is the focused Pennine Way planner. Existing legacy route planning and recording remain at `/legacy`. Authentication is accessed through the map's account action.

```bash
npm ci
npm run web
npm run lint:ci
npm run typecheck
npm test -- --runInBand
```

Native Mapbox needs a development build (not Expo Go). Use the documented Android/iOS configuration and one final release build after testing. Do not place private server credentials in `EXPO_PUBLIC_*` variables.
