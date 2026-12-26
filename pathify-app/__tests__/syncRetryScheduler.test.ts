import { createSyncRetryScheduler } from "@/utils/syncRetryScheduler";

describe("PATH-029 retry trigger", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("runs once at the durable retry time only for the active current owner", async () => {
    let now = 1_000;
    let ownerCurrent = true;
    let active = true;
    const run = jest.fn().mockResolvedValue(undefined);
    const scheduler = createSyncRetryScheduler({
      now: () => now,
      isAppActive: () => active,
      isOwnerCurrent: async () => ownerCurrent,
      run,
    });
    scheduler.schedule("owner-a", 2_000);
    await jest.advanceTimersByTimeAsync(999);
    expect(run).not.toHaveBeenCalled();
    now = 2_000;
    await jest.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith("owner-a");

    scheduler.schedule("owner-a", 3_000);
    ownerCurrent = false;
    now = 3_000;
    await jest.advanceTimersByTimeAsync(1_000);
    expect(run).toHaveBeenCalledTimes(1);

    ownerCurrent = true;
    active = false;
    scheduler.schedule("owner-a", 4_000);
    now = 4_000;
    await jest.advanceTimersByTimeAsync(1_000);
    expect(run).toHaveBeenCalledTimes(1);
    scheduler.dispose();
  });

  it("replaces an older owner timer instead of starting duplicate retries", async () => {
    let now = 0;
    const run = jest.fn().mockResolvedValue(undefined);
    const scheduler = createSyncRetryScheduler({
      now: () => now,
      isAppActive: () => true,
      isOwnerCurrent: async () => true,
      run,
    });
    scheduler.schedule("owner-a", 1_000);
    scheduler.schedule("owner-a", 2_000);
    now = 1_000;
    await jest.advanceTimersByTimeAsync(1_000);
    expect(run).not.toHaveBeenCalled();
    now = 2_000;
    await jest.advanceTimersByTimeAsync(1_000);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
