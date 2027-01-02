import { boundsOf, bowes, decodeRoute, entireRoute, getSelection, stages } from "../components/pennine/model";
describe("Pennine Way geometry", () => {
  it("contains all sixteen ordered stages", () => {
    expect(stages.map(s=>s.id)).toEqual(Array.from({length:16},(_,i)=>i+1));
    expect(stages[0].name).toBe("Edale to Crowden");
    expect(stages[15].name).toBe("Windy Gyle to Kirk Yetholm");
  });
  it("preserves continuity between all stage boundaries",()=>{
    stages.slice(1).forEach((stage,i)=>expect(stage.coordinates[0]).toEqual(stages[i].coordinates.at(-1)));
    expect(entireRoute.length).toBeGreaterThan(10000);
  });
  it("contains Bowes as a connected alternate branch",()=>{
    expect(entireRoute).toContainEqual(bowes.coordinates[0]);
    expect(entireRoute).toContainEqual(bowes.coordinates.at(-1));
    expect(bowes.mappedKm).toBeCloseTo(14.19,1);
    expect(bowes.coordinates.some(([lon,lat])=>Math.abs(lon+2.00975)<0.01&&Math.abs(lat-54.51781)<0.01)).toBe(true);
  });
  it("uses guide distance separately from encoded geometry",()=>{
    expect(getSelection("all").guideKm).toBe(431);
    expect(getSelection("bowes").guideKm).toBeNull();
    expect(getSelection(9).guideKm).toBe(27);
  });
  it("fits bounds for the selected stage and entire route",()=>{
    const [sw,ne]=boundsOf(entireRoute);
    expect(sw[1]).toBeLessThan(53.38); expect(ne[1]).toBeGreaterThan(55.54);
    const [stageSW,stageNE]=boundsOf(getSelection(9).coordinates);
    expect(stageSW[1]).toBeGreaterThan(sw[1]); expect(stageNE[1]).toBeLessThan(ne[1]);
  });
  it("rejects corrupt geometry",()=>expect(()=>decodeRoute("~")).toThrow());
});
