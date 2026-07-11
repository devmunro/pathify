describe("logger", () => {
  const nodeEnvironment = process.env as { NODE_ENV?: string };
  const originalNodeEnv = nodeEnvironment.NODE_ENV;

  afterEach(() => {
    nodeEnvironment.NODE_ENV = originalNodeEnv;
    jest.resetModules();
    jest.restoreAllMocks();
  });

  it("redacts sensitive telemetry before passing it to the console", () => {
    nodeEnvironment.NODE_ENV = "development";
    const info = jest.spyOn(console, "info").mockImplementation();
    let logger!: typeof import("@/utils/logger").logger;

    jest.isolateModules(() => {
      ({ logger } = jest.requireActual("@/utils/logger"));
    });

    logger.info("Shared https://pathify.example/live/capability-secret for hiker@example.com", {
      access_token: "access-token-secret",
      coordinates: [51.5074, -0.1278],
      nested: { location: "51.5074, -0.1278" },
    });

    const output = JSON.stringify(info.mock.calls);
    expect(output).not.toContain("capability-secret");
    expect(output).not.toContain("hiker@example.com");
    expect(output).not.toContain("access-token-secret");
    expect(output).not.toContain("51.5074");
    expect(output).toContain("[REDACTED]");
  });

  it("redacts share IDs, relative endpoints, and compact coordinate shapes", () => {
    nodeEnvironment.NODE_ENV = "development";
    const info = jest.spyOn(console, "info").mockImplementation();
    let logger!: typeof import("@/utils/logger").logger;

    jest.isolateModules(() => {
      ({ logger } = jest.requireActual("@/utils/logger"));
    });

    logger.info("Live share telemetry", {
      shareId: "capability-secret",
      endpoint: "/hike/live/capability-secret/cheer",
      location: { lat: 51.5074, lng: -0.1278 },
      point: [51.5074, -0.1278],
    });

    const output = JSON.stringify(info.mock.calls);
    for (const sensitiveValue of ["capability-secret", "51.5074", "-0.1278"]) {
      expect(output).not.toContain(sensitiveValue);
    }
    expect(output).toContain("[REDACTED]");
  });
});
