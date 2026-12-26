import {
  createUnitFormatter,
  normalizeUnitSystem,
} from "@/utils/unitFormatting";

describe("owner unit formatting", () => {
  const metric = createUnitFormatter({ unitSystem: "metric", locale: "en-GB" });
  const imperial = createUnitFormatter({ unitSystem: "imperial", locale: "en-GB" });

  it("formats zero, null, and invalid measurements without treating zero as missing", () => {
    expect(metric.distanceMeters(0).text).toBe("0 km");
    expect(metric.elevationMeters(0).text).toBe("0 m");
    expect(metric.distanceMeters(null).text).toBe("N/A");
    expect(metric.distanceMeters(Number.NaN).text).toBe("N/A");
    expect(metric.distanceMeters(-1).text).toBe("N/A");
    expect(metric.elevationMeters(-12).text).toBe("-12 m");
  });

  it("converts canonical SI into metric or imperial presentation only", () => {
    expect(metric.distanceMeters(1_609.344, { maximumFractionDigits: 3 }).text).toBe("1.609 km");
    expect(imperial.distanceMeters(1_609.344, { maximumFractionDigits: 2 }).text).toBe("1 mi");
    expect(metric.elevationMeters(304.8).text).toBe("305 m");
    expect(imperial.elevationMeters(304.8).text).toBe("1,000 ft");
    expect(imperial.shortDistanceMeters(10).text).toBe("33 ft");
  });

  it("uses the resolved locale for decimal and grouping separators", () => {
    const germanMetric = createUnitFormatter({ unitSystem: "metric", locale: "de-DE" });

    expect(germanMetric.distanceMeters(1_234_500, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).text).toBe("1.234,5 km");
  });

  it("rounds duration and pace deterministically, including second carry", () => {
    expect(metric.durationSeconds(0)).toBe("0 min");
    expect(metric.durationSeconds(5_400)).toBe("1 hr 30 min");
    expect(metric.elapsedTime(3_661.9)).toBe("1:01:01");
    expect(metric.pace(1_000, 300)).toEqual({
      value: "5:00",
      unit: "min/km",
      text: "5:00 min/km",
    });
    expect(imperial.pace(1_609.344, 480)).toEqual({
      value: "8:00",
      unit: "min/mi",
      text: "8:00 min/mi",
    });
    expect(metric.pace(1_000, 359.6).value).toBe("6:00");
    expect(metric.pace(0, 300).text).toBe("N/A");
  });

  it("renders guidance evidence in the chosen units", () => {
    expect(imperial.guidanceReason({
      status: "off_route",
      distanceToRouteMeters: 30,
      horizontalAccuracyMeters: 8,
      reason: "canonical metric reason",
    })).toBe("About 98 ft from the expected trail corridor. No reroute has been calculated.");
  });

  it("defaults legacy or unknown preference values to metric", () => {
    expect(normalizeUnitSystem(undefined)).toBe("metric");
    expect(normalizeUnitSystem("nautical")).toBe("metric");
    expect(normalizeUnitSystem("imperial")).toBe("imperial");
  });
});
