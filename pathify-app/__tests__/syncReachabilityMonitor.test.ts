import { startSyncReachabilityMonitor } from "@/utils/syncReachabilityMonitor";

describe("PATH-029 reconnect sync trigger", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("starts exactly one owner-scoped run on an offline-to-online edge while continuously active", async () => {
    let reachable = false;
    const processQueue = jest.fn().mockResolvedValue(undefined);
    const stop = startSyncReachabilityMonitor({
      expectedOwnerId: "owner-a",
      getCurrentOwnerId: async () => "owner-a",
      isAppActive: () => true,
      checkReachable: async () => reachable,
      processQueue,
      pollIntervalMs: 1_000,
    });
    await jest.advanceTimersByTimeAsync(0);
    reachable = true;
    await jest.advanceTimersByTimeAsync(1_000);
    await jest.advanceTimersByTimeAsync(3_000);

    expect(processQueue).toHaveBeenCalledTimes(1);
    expect(processQueue).toHaveBeenCalledWith("owner-a");
    stop();
    await jest.advanceTimersByTimeAsync(10_000);
    expect(processQueue).toHaveBeenCalledTimes(1);
  });

  it("does not poll in background and tears down when the account changes", async () => {
    let active = false;
    let ownerId: string | null = "owner-a";
    const checkReachable = jest.fn().mockResolvedValue(true);
    const processQueue = jest.fn();
    startSyncReachabilityMonitor({
      expectedOwnerId: "owner-a",
      getCurrentOwnerId: async () => ownerId,
      isAppActive: () => active,
      checkReachable,
      processQueue,
      pollIntervalMs: 1_000,
    });
    await jest.advanceTimersByTimeAsync(2_000);
    expect(checkReachable).not.toHaveBeenCalled();

    active = true;
    await jest.advanceTimersByTimeAsync(1_000);
    expect(checkReachable).toHaveBeenCalledTimes(1);
    ownerId = "owner-b";
    await jest.advanceTimersByTimeAsync(1_000);
    await jest.advanceTimersByTimeAsync(5_000);
    expect(checkReachable).toHaveBeenCalledTimes(1);
    expect(processQueue).not.toHaveBeenCalled();
  });
});
