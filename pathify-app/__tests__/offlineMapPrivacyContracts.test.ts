import fs from "fs";
import path from "path";

const appRoot = path.resolve(__dirname, "..");

function source(relativePath: string): string {
  return fs.readFileSync(path.join(appRoot, relativePath), "utf8");
}

describe("offline map privacy and attribution contracts", () => {
  it("disables native Mapbox telemetry during root initialization", () => {
    const runtime = source("utils/mapboxRuntime.native.ts");
    const rootLayout = source("app/_layout.tsx");
    expect(runtime).toContain("Mapbox.setTelemetryEnabled(false)");
    expect(rootLayout).toContain("initializeMapboxRuntime();");
  });

  it("keeps logo and attribution explicitly visible on every native Mapbox screen", () => {
    const mapScreens = [
      source("components/screens/MapTabScreen.native.tsx"),
      source("components/live/LiveShareScreen.native.tsx"),
    ];
    for (const mapScreen of mapScreens) {
      expect(mapScreen).toContain("logoEnabled={true}");
      expect(mapScreen).toContain("attributionEnabled={true}");
      expect(mapScreen).toContain("logoPosition=");
      expect(mapScreen).toContain("attributionPosition=");
      expect(mapScreen).not.toContain("logoEnabled={false}");
      expect(mapScreen).not.toContain("attributionEnabled={false}");
      expect(mapScreen).not.toContain("Mapbox.setAccessToken");
    }
  });

  it("does not bypass provider limits, redistribute resources, persist JSON packs, or invent bytes", () => {
    const provider = source("utils/offlineMapProvider.native.ts");
    const offlineSources = [
      source("utils/offlineCorridor.ts"),
      source("utils/offlineMapProvider.shared.ts"),
      provider,
      source("utils/offlineMapProvider.web.ts"),
      source("utils/offlineMapProvider.unavailable.ts"),
      source("utils/offlineMaps.ts"),
    ].join("\n");

    expect(provider).not.toMatch(/\.setTileCountLimit\s*\(/);
    expect(provider).not.toMatch(/\.mergeOfflineRegions\s*\(/);
    expect(provider).not.toMatch(/\.resetDatabase\s*\(/);
    expect(offlineSources).not.toContain("AsyncStorage");
    expect(offlineSources).not.toMatch(/estimated(?:Size|Bytes)|sizeBeforeDownload/i);
    expect(source("utils/offlineMapProvider.shared.ts")).toContain("Crypto.randomUUID()");
  });
});
