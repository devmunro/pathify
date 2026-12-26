import {
  OutboxUnavailableError,
  syncOutbox,
} from "@/utils/syncOutbox.web";

describe("web durable outbox boundary", () => {
  it("exports a concrete fail-closed adapter instead of resolving through a platform cycle", async () => {
    expect(OutboxUnavailableError).toBeDefined();
    await expect(syncOutbox.countOutstanding("owner-1"))
      .rejects.toBeInstanceOf(OutboxUnavailableError);
    await expect(syncOutbox.listApiMutations("owner-1"))
      .rejects.toMatchObject({ name: "OutboxUnavailableError" });
    await expect(syncOutbox.getStatusBreakdown("owner-1"))
      .rejects.toBeInstanceOf(OutboxUnavailableError);
    await expect(syncOutbox.listFailed("owner-1"))
      .rejects.toBeInstanceOf(OutboxUnavailableError);
    await expect(syncOutbox.recoverExpiredClaims({
      ownerId: "owner-1", now: "2026-08-17T09:00:00.000Z",
    })).rejects.toBeInstanceOf(OutboxUnavailableError);
  });
});
