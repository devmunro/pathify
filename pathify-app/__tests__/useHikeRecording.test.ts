import { finishAndOpenSummary } from "@/utils/recording/finishNavigation";

describe("durable finish navigation", () => {
  it("opens the summary only with the ID returned by committed completion", async () => {
    const openSummary = jest.fn();

    await expect(finishAndOpenSummary(
      async () => ({ hikeId: "committed-hike" }),
      openSummary
    )).resolves.toBe(true);

    expect(openSummary).toHaveBeenCalledTimes(1);
    expect(openSummary).toHaveBeenCalledWith("committed-hike");
  });

  it("does not navigate when completion did not commit", async () => {
    const openSummary = jest.fn();

    await expect(finishAndOpenSummary(async () => null, openSummary)).resolves.toBe(false);

    expect(openSummary).not.toHaveBeenCalled();
  });
});
