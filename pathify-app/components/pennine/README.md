# Pennine Way planner module

The home route is a guest-capable planning workspace. Sign-in is optional and uses the established Pathify account context. Existing recording, profile and backend routes remain intact; open `/legacy` to enter the previous app flow.

## Responsibilities

- `model.ts`: validated delta decoding, fixed route geometry, selected bounds, stage pins, units, progress parsing and GPX export.
- `stageGuide.ts`: concise planning descriptions based on the official UK guide.
- `PennineMap.{native,web}.tsx`: platform-specific Mapbox renderers; one static route, one alternate branch, focus, markers, 3D terrain and error recovery.
- `StageList.tsx`, `StageDetail.tsx`, `PlannerSettings.tsx`: focused, accessible UI components.
- `usePlannerPreferences.ts`: versioned account-scoped local progress, serial persistence, device-only public Mapbox token.
- `exportRoute.{native,web}.ts`: platform-specific GPX sharing.
- `RoutePreview.web.tsx`: labelled, non-navigational geometry fallback when a valid live basemap is not available.

## Mapbox configuration

Configure the existing public, restricted Mapbox token `EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN` in the local or deployment environment, or enter a public `pk.` token in Settings. Never use a secret token client-side. The token is masked in the UI and saved only on the device, without being logged or uploaded to Pathify.

Native builds require the existing RNMapbox development client; Expo Go does not include it. Mapbox Outdoors, Satellite Streets and optional terrain DEM use online basemap requests. The app uses packaged trail geometry and does not call paid Directions or geocoding APIs at runtime. Basemap/terrain activity may still count towards the owner's Mapbox usage.

## Geometry and source provenance

The fixed route data is sourced from [Natural England National Trails England](https://www.data.gov.uk/dataset/ac8c851c-99a0-4488-8973-6c8863529c45/national-trails) retrieved 2 January 2027 (dataset metadata updated May 2026; the individual Pennine Way feature has an older update field), © Natural England copyright, contains Ordnance Survey data © Crown copyright and database right 2026, [OGL v3](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).

The source Pennine Way feature has multiple branches, 435 km in its metadata. A Dijkstra walk over matching coordinates finds a connected direct Edale–Kirk Yetholm alignment of ~410 km, not every mapped variant. The Bowes branch uses the original connected alternative through Bowes, 14.19 km (branch only, not full stage). Geometry is delta encoded at six decimal places. Stage names and rounded guide distances follow the [UK Government trail guide](https://www.gov.uk/government/publications/visit-a-national-trail-in-england/pennine-way-national-trail) (431 km official headline distance; stage distances are rounded, not measured by this app). Stage breakpoints are approximate geographic anchors snapped to the direct geometry, including anchors from © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright); Standedge uses the A62 crossing and Calder Valley the A646 crossing. No straight-line gaps were inserted.

Regenerate with `python scripts/pennine/generate.py <Natural England Pennine Way GeoJSON>`. Official source API: `https://services.arcgis.com/JJzESW51TqeY9uat/arcgis/rest/services/National_Trails_England/FeatureServer/0/query?where=Name%20LIKE%20%27%25Pennine%20Way%25%27&outFields=*&returnGeometry=true&outSR=4326&f=geojson`. Verify source ordering before updating; the generator fails if stage order or Bowes junction checks fail. The original source includes other mapped variants that are not currently exposed by this planner.

Planning only: no live turn-by-turn directions, closure data, meteorological monitoring or safe-route guarantee. Consult current National Trails advice and signs. GPX exports preserve the selected geometry and include a planning warning.
