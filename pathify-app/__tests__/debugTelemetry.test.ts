import { formatAccuracy, formatStorageSize } from "@/utils/debugTelemetry";

describe("recorder debug telemetry formatting", () => {
  it("renders local database sizes and unavailable storage without pretending a value exists", () => {
    expect(formatStorageSize(512)).toBe("512 B");
    expect(formatStorageSize(2048)).toBe("2.0 KB");
    expect(formatStorageSize(null)).toBe("Unavailable");
  });

  it("renders GPS accuracy without exposing a coordinate", () => {
    expect(formatAccuracy(3.45)).toBe("±3.5 m");
    expect(formatAccuracy(null)).toBe("Unavailable");
  });
});
