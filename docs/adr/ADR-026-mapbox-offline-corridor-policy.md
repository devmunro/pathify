# ADR-026: Mapbox native offline corridor policy

- Status: Accepted for Milestone 4 implementation
- Date: 2026-08-17
- Owners: Mobile, privacy, and product engineering
- Review boundary: Technical product decision; formal legal review remains PATH-074

## Context

Pathify already renders its native Android and iOS maps with `@rnmapbox/maps` and Mapbox styles. Milestone 4 requires a deliberately downloaded route and the map around it to reopen after restart without a network connection. The existing `offlineMaps.ts` wrapper is not a product lifecycle: it has no durable owner/route record, bounded corridor policy, cancellation/recovery, truthful size state, or account-safe deletion.

Current Mapbox and RNMapbox documentation confirms that native offline packs/regions can download a style plus bounded map resources, report progress and completed size, be cancelled or resumed, and remain available to the native map renderer. Mapbox also requires attribution on Mapbox maps, requires a telemetry opt-out for native applications, restricts redistribution, and prohibits bypassing the SDK tile limit without permission.

## Decision

Pathify will use the existing Mapbox native SDK integration through `@rnmapbox/maps` for Milestone 4 offline map corridors on Android and iOS.

1. Offline capability is explicit. A user downloads a map corridor for one locally stored, validated route; ambient cache is never described as an offline map.
2. The provider pack name is an opaque UUID. Account ID, route title, coordinates, and other personal data must not appear in provider pack names or logs. SQLite owns the account/route-to-pack mapping.
3. A corridor is split into bounded provider packs rather than one potentially huge route bounding box. Each pack uses validated WGS84 bounds and fixed zoom limits. Repository policy caps route length, corridor width, pack count, retry count, and concurrent downloads before calling the native SDK.
4. The initial style is the same Mapbox Outdoors style used by the map. The implementation downloads the resources required by that style and uses the same style URL when opening offline.
5. The initial zoom range is 10–15. Higher-detail downloads require a later measured product decision because area and maximum zoom materially affect storage and provider usage.
6. The UI cannot promise a precise pre-download byte size. Mapbox documents that exact offline-region size cannot be known before download. The UI may show a clearly labelled bounded estimate, then must replace it with provider-reported progress and completed bytes.
7. Packs have explicit `queued`, `downloading`, `paused`, `ready`, `failed`, and `deleting` states. `ready` is set only after every corridor part reports complete. Partial packs are never labelled ready.
8. Restart reconciliation compares SQLite records with native provider packs. Missing, partial, or orphaned packs are surfaced and repaired or deleted explicitly; they are not silently treated as available.
9. Delete removes the owner's SQLite mapping and requests deletion of every provider pack part. The UI explains that the native SDK may reclaim underlying shared tile resources asynchronously.
10. Pathify will not call `setTileCountLimit` to raise or bypass the provider limit without written Mapbox permission. It will not export, share, or redistribute downloaded Mapbox resources.
11. Mapbox logo/text attribution must remain visible and unobstructed on every Mapbox map. Existing `logoEnabled={false}` and `attributionEnabled={false}` overrides must be removed before Milestone 4 closes.
12. Mapbox telemetry is disabled by default in the native client with `Mapbox.setTelemetryEnabled(false)`. If product later enables it, an accessible opt-out and privacy disclosure are required before release.
13. Provider/account pricing, token restrictions, and contractual compliance are production launch checks. Their external verification is recorded as deferred to PATH-074; it does not weaken the automated offline lifecycle requirements in PATH-053–055.

## Consequences

- PATH-053 can implement an owner-scoped SQLite repository and native adapter without introducing a second map provider.
- PATH-054 must display actual progress, completed bytes, failures, cancellation/resume, and deletion; pre-download size is explicitly an estimate or unknown.
- PATH-055 must use a development build or native simulator/device. Expo Go and web cannot prove native offline packs.
- Web remains online-only for this milestone and must not display a downloaded/offline-ready claim.
- A future provider change remains possible because domain records store provider-neutral route/corridor intent and keep Mapbox identifiers behind an adapter.

## Evidence reviewed

- [RNMapbox offline manager](https://rnmapbox.github.io/docs/components/offlineManager)
- [Mapbox Android offline maps](https://docs.mapbox.com/android/maps/guides/offline/)
- [Mapbox iOS offline data management](https://docs.mapbox.com/ios/maps/guides/offline/manage-offline-data/)
- [Mapbox offline storage estimation](https://docs.mapbox.com/help/troubleshooting/estimating-offline-usage/)
- [Mapbox attribution requirements](https://docs.mapbox.com/help/glossary/attribution/)
- [Mapbox mobile application telemetry guidance](https://docs.mapbox.com/help/dive-deeper/mobile-apps/)

These sources were reviewed on 2026-08-17. Provider limits, pricing, and terms are time-sensitive and must be rechecked at release review.
