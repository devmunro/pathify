import { recorderGpsFailureForCenterResult } from "@/utils/recording/startPreflight";

describe("guided recorder map preflight", () => {
  it.each([
    ["permission_denied", "permission_denied"],
    ["services_unavailable", "unavailable"],
    ["position_unavailable", "unavailable"],
    ["centered", null],
  ] as const)("projects %s without guessing recorder success", (result, expected) => {
    expect(recorderGpsFailureForCenterResult(result)).toBe(expected);
  });
});
