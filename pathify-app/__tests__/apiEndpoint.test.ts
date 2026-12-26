import { isSafeApiRelativeEndpoint } from "@/utils/apiEndpoint";

describe("API-relative endpoint validation", () => {
  it.each([
    "/hike/hikes",
    "/hike/hikes/client-123/finalise",
    "/users/fave/%E2%82%AC",
  ])("accepts a safe endpoint: %s", (endpoint) => {
    expect(isSafeApiRelativeEndpoint(endpoint)).toBe(true);
  });

  it.each([
    "relative",
    "//evil",
    "/x?y",
    "/x#y",
    "/x\\y",
    "/x\u0000y",
    "/x//y",
    "/x/../y",
    "/x/%2f/y",
    "/x/%00/y",
    "/x/%zz",
  ])("rejects an unsafe endpoint: %s", (endpoint) => {
    expect(isSafeApiRelativeEndpoint(endpoint)).toBe(false);
  });
});
