import {
  boundsOf,
  bowes,
  decodeRoute,
  entireRoute,
  getSelection,
  stages,
} from "../components/pennine/model";
describe("Pennine Way geometry", () => {
  it("contains all sixteen ordered stages", () => {
    expect(stages.map((s) => s.id)).toEqual(
      Array.from({ length: 16 }, (_, i) => i + 1),
    );
    expect(stages[0].name).toBe("Edale to Crowden");
    expect(stages[15].name).toBe("Windy Gyle to Kirk Yetholm");
  });
  it("preserves continuity between all stage boundaries", () => {
    stages
      .slice(1)
      .forEach((stage, i) =>
        expect(stage.coordinates[0]).toEqual(stages[i].coordinates.at(-1)),
      );
    expect(entireRoute.length).toBeGreaterThan(10000);
  });
  it("contains Bowes as a connected alternate branch", () => {
    expect(entireRoute).toContainEqual(bowes.coordinates[0]);
    expect(entireRoute).toContainEqual(bowes.coordinates.at(-1));
    expect(bowes.mappedKm).toBeCloseTo(14.19, 1);
    expect(
      bowes.coordinates.some(
        ([lon, lat]) =>
          Math.abs(lon + 2.00975) < 0.01 && Math.abs(lat - 54.51781) < 0.01,
      ),
    ).toBe(true);
  });
  it("uses guide distance separately from encoded geometry", () => {
    expect(getSelection("all").guideKm).toBe(431);
    expect(getSelection("bowes").guideKm).toBeNull();
    expect(getSelection(9).guideKm).toBe(27);
  });
  it("fits bounds for the selected stage and entire route", () => {
    const [sw, ne] = boundsOf(entireRoute);
    expect(sw[1]).toBeLessThan(53.38);
    expect(ne[1]).toBeGreaterThan(55.54);
    const [stageSW, stageNE] = boundsOf(getSelection(9).coordinates);
    expect(stageSW[1]).toBeGreaterThan(sw[1]);
    expect(stageNE[1]).toBeLessThan(ne[1]);
  });
  it("rejects corrupt geometry", () =>
    expect(() => decodeRoute("~")).toThrow());
});

import {
  defaultProgress,
  distanceLabel,
  gpxForSelection,
  isPublicMapboxToken,
  parseProgress,
  waypoints,
} from "../components/pennine/model";
describe("personal route planner", () => {
  it("sanitises persisted completion data and retains only valid stages", () => {
    expect(
      parseProgress(
        '{"completed":[1,1,0,17,4,"2",3.5],"unit":"km","bowesComplete":true}',
      ),
    ).toEqual({ completed: [1, 4], unit: "km", bowesComplete: true });
    expect(parseProgress("broken")).toEqual(defaultProgress);
  });
  it("uses kilometres and miles consistently", () => {
    expect(distanceLabel(431, "mi")).toBe("268 mi");
    expect(distanceLabel(431, "km")).toBe("431 km");
  });
  it("will never accept a secret Mapbox access token", () => {
    expect(isPublicMapboxToken("sk.a.b")).toBe(false);
    expect(isPublicMapboxToken("pk.a.b")).toBe(true);
    expect(isPublicMapboxToken("invalid")).toBe(false);
  });
  it("uses official stage locations and emits an actual planning GPX", () => {
    expect(waypoints.features).toHaveLength(18);
    expect(waypoints.features[0].properties.name).toBe("Edale");
    const gpx = gpxForSelection(9);
    expect(gpx).toContain("<gpx version=");
    expect((gpx.match(/<trkpt /g) || []).length).toBe(
      getSelection(9).coordinates.length,
    );
    expect(gpx).toContain("Approximate planning alignment");
  });
});
