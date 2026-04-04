import AsyncStorage from "@react-native-async-storage/async-storage";

import { api } from "@/utils/api";
import { syncManager } from "@/utils/syncManager";

describe("syncManager", () => {
  it("replays queued PUT, PATCH, POST, and DELETE requests", async () => {
    const postSpy = jest.spyOn(api, "post").mockResolvedValue({ ok: true } as never);
    const patchSpy = jest.spyOn(api, "patch").mockResolvedValue({ ok: true } as never);
    const putSpy = jest.spyOn(api, "put").mockResolvedValue({ ok: true } as never);
    const deleteSpy = jest.spyOn(api, "delete").mockResolvedValue({ ok: true } as never);

    await syncManager.queueRequest("/hike/hikes", "POST", { title: "Queued hike" });
    await syncManager.queueRequest("/users/me", "PATCH", { name: "Walker" });
    await syncManager.queueRequest("/hike/hikes/abc", "PUT", { end_time: "now" });
    await syncManager.queueRequest("/hike/user-planned/abc", "DELETE", {});

    const result = await syncManager.processQueue();

    expect(postSpy).toHaveBeenCalledWith("/hike/hikes", { title: "Queued hike" }, true);
    expect(patchSpy).toHaveBeenCalledWith("/users/me", { name: "Walker" }, true);
    expect(putSpy).toHaveBeenCalledWith("/hike/hikes/abc", { end_time: "now" }, true);
    expect(deleteSpy).toHaveBeenCalledWith("/hike/user-planned/abc", true);
    expect(result).toEqual({ attempted: 4, synced: 4, remaining: 0 });
    await expect(AsyncStorage.getItem("pathify_sync_queue")).resolves.toBe("[]");
  });

  it("keeps failed requests in the queue with the last error", async () => {
    jest.spyOn(api, "post").mockRejectedValue(new Error("still offline"));

    await syncManager.queueRequest("/hike/hikes", "POST", { title: "Queued hike" });

    const result = await syncManager.processQueue();
    const queue = await syncManager.getQueue();

    expect(result).toEqual({ attempted: 1, synced: 0, remaining: 1 });
    expect(queue[0].lastError).toBe("still offline");
  });
});
