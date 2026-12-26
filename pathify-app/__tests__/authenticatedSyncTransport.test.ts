import { createAuthenticatedSyncTransport } from "@/utils/authenticatedSyncTransport";

const session = {
  token: "secret-token",
  user: { id: "owner-a", email: "owner@example.com" },
};

function response(status: number) {
  return { ok: status >= 200 && status < 300, status } as Response;
}

describe("PATH-029 authenticated sync transport", () => {
  it("sends only an exact authenticated relative request", async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response(200));
    const transport = createAuthenticatedSyncTransport({
      apiBase: "https://api.pathify.test",
      fetchImpl,
      readSession: jest.fn().mockResolvedValue(session),
      allowInsecureHttp: false,
    });

    await expect(transport.send({
      ownerId: "owner-a",
      method: "POST",
      endpoint: "/hike/hikes",
      body: { client_hike_id: "b39ca3a8-29b8-4fcf-836a-eba8e4b213e0" },
    })).resolves.toEqual({ kind: "success", status: 200 });
    expect(fetchImpl).toHaveBeenCalledWith("https://api.pathify.test/hike/hikes", expect.objectContaining({
      method: "POST",
      headers: {
        Authorization: "Bearer secret-token",
        "Content-Type": "application/json",
      },
    }));
  });

  it("encodes bounded GET query parameters and parses an expected JSON proof", async () => {
    const payload = { client_hike_id: "b39ca3a8-29b8-4fcf-836a-eba8e4b213e0" };
    const fetchImpl = jest.fn().mockResolvedValue({
      ...response(200),
      json: jest.fn().mockResolvedValue(payload),
    } as Response);
    const transport = createAuthenticatedSyncTransport({
      apiBase: "https://api.pathify.test",
      fetchImpl,
      readSession: jest.fn().mockResolvedValue(session),
    });

    await expect(transport.send({
      ownerId: "owner-a",
      method: "GET",
      endpoint: "/hike/hikes/b39ca3a8-29b8-4fcf-836a-eba8e4b213e0/sync-state",
      query: { after_sequence: 0, limit: 200 },
      expectJson: true,
    })).resolves.toEqual({ kind: "success", status: 200, data: payload });
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://api.pathify.test/hike/hikes/b39ca3a8-29b8-4fcf-836a-eba8e4b213e0/sync-state?after_sequence=0&limit=200",
      expect.not.objectContaining({ body: expect.anything() })
    );
  });

  it("fails safely when a successful response does not contain the promised JSON", async () => {
    const transport = createAuthenticatedSyncTransport({
      apiBase: "https://api.pathify.test",
      fetchImpl: jest.fn().mockResolvedValue({
        ...response(200),
        json: jest.fn().mockRejectedValue(new Error("private response bytes")),
      } as Response),
      readSession: jest.fn().mockResolvedValue(session),
    });
    await expect(transport.send({
      ownerId: "owner-a",
      method: "GET",
      endpoint: "/hike/hikes/b39ca3a8-29b8-4fcf-836a-eba8e4b213e0/sync-state",
      expectJson: true,
    })).resolves.toEqual({
      kind: "retryable", status: 200, error: "durable_sync_invalid_json_response",
    });
  });

  it("rejects malformed GET/body and query combinations before session or fetch", async () => {
    const fetchImpl = jest.fn();
    const readSession = jest.fn().mockResolvedValue(session);
    const transport = createAuthenticatedSyncTransport({
      apiBase: "https://api.pathify.test",
      fetchImpl,
      readSession,
    });
    await expect(transport.send({
      ownerId: "owner-a", method: "GET", endpoint: "/hike/hikes", body: {},
    })).rejects.toThrow(/GET requests/);
    await expect(transport.send({
      ownerId: "owner-a", method: "GET", endpoint: "/hike/hikes", query: { "bad-key": 1 },
    })).rejects.toThrow(/query parameter name/);
    expect(readSession).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("fails closed on owner changes and session read errors before fetch", async () => {
    const fetchImpl = jest.fn();
    const changed = createAuthenticatedSyncTransport({
      apiBase: "https://api.pathify.test",
      fetchImpl,
      readSession: jest.fn().mockResolvedValue({ ...session, user: { ...session.user, id: "owner-b" } }),
    });
    await expect(changed.send({
      ownerId: "owner-a", method: "POST", endpoint: "/hike/hikes", body: {},
    })).resolves.toMatchObject({ kind: "owner_changed" });

    const unreadable = createAuthenticatedSyncTransport({
      apiBase: "https://api.pathify.test",
      fetchImpl,
      readSession: jest.fn().mockRejectedValue(new Error("private token path")),
    });
    await expect(unreadable.send({
      ownerId: "owner-a", method: "POST", endpoint: "/hike/hikes", body: {},
    })).resolves.toEqual({ kind: "retryable", error: "durable_sync_session_read_failed" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("classifies retryable and permanent status without persisting response bodies", async () => {
    const retryable = createAuthenticatedSyncTransport({
      apiBase: "https://api.pathify.test",
      fetchImpl: jest.fn().mockResolvedValue({
        ok: false,
        status: 503,
        text: jest.fn(() => Promise.resolve("private location data")),
      } as unknown as Response),
      readSession: jest.fn().mockResolvedValue(session),
    });
    await expect(retryable.send({
      ownerId: "owner-a", method: "POST", endpoint: "/hike/hikes", body: {},
    })).resolves.toEqual({
      kind: "retryable", status: 503, error: "durable_sync_http_status:503",
    });

    const permanent = createAuthenticatedSyncTransport({
      apiBase: "https://api.pathify.test",
      fetchImpl: jest.fn().mockResolvedValue(response(409)),
      readSession: jest.fn().mockResolvedValue(session),
    });
    await expect(permanent.send({
      ownerId: "owner-a", method: "POST", endpoint: "/hike/hikes", body: {},
    })).resolves.toEqual({
      kind: "permanent", status: 409, error: "durable_sync_http_status:409",
    });
  });

  it("reports timeouts and network exceptions with safe machine errors", async () => {
    jest.useFakeTimers();
    const fetchImpl = jest.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("request included private body")));
    })) as unknown as typeof fetch;
    const transport = createAuthenticatedSyncTransport({
      apiBase: "https://api.pathify.test",
      fetchImpl,
      readSession: jest.fn().mockResolvedValue(session),
      timeoutMs: 100,
    });
    const pending = transport.send({
      ownerId: "owner-a", method: "POST", endpoint: "/hike/hikes", body: {},
    });
    await jest.advanceTimersByTimeAsync(100);
    await expect(pending).resolves.toEqual({
      kind: "retryable", error: "durable_sync_transport_timeout",
    });
    jest.useRealTimers();

    const networkFailure = createAuthenticatedSyncTransport({
      apiBase: "https://api.pathify.test",
      fetchImpl: jest.fn().mockRejectedValue(new Error("private request echo")),
      readSession: jest.fn().mockResolvedValue(session),
    });
    await expect(networkFailure.send({
      ownerId: "owner-a", method: "POST", endpoint: "/hike/hikes", body: {},
    })).resolves.toEqual({
      kind: "retryable", error: "durable_sync_transport_network_failure",
    });
  });

  it.each([
    "https://user:pass@api.pathify.test",
    "https://api.pathify.test/base",
    "https://api.pathify.test?debug=true",
    "https://api.pathify.test#fragment",
    "https://api.pathify.test/base/..",
    "https://api.pathify.test/%2e%2e",
  ])("rejects unsafe API base %s", (apiBase) => {
    expect(() => createAuthenticatedSyncTransport({ apiBase, allowInsecureHttp: false })).toThrow(/API URL/);
  });

  it("requires HTTPS unless insecure HTTP is explicitly enabled", () => {
    expect(() => createAuthenticatedSyncTransport({
      apiBase: "http://api.pathify.test",
      allowInsecureHttp: false,
    })).toThrow(/HTTPS/);
    expect(() => createAuthenticatedSyncTransport({
      apiBase: "http://127.0.0.1:8000",
      allowInsecureHttp: true,
    })).not.toThrow();
  });
});
