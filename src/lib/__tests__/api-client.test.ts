import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  apiGet,
  apiPost,
  ApiError,
  setStoredTokens,
  clearStoredTokens,
  getStoredTokens,
} from "@/lib/api/client";
import { storageApi } from "@/lib/api/storage";

describe("REST API client (Phase 0/1)", () => {
  beforeEach(() => {
    clearStoredTokens();
    vi.restoreAllMocks();
  });

  it("attaches Bearer token without sending any Supabase apikey header", async () => {
    setStoredTokens({
      access_token: "test-jwt-123",
      refresh_token: "test-refresh-456",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
    });

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, data: { settings: { app_name: "Ziel" } } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await apiGet<{ settings: Record<string, string> }>("/api-settings/system", {
      keys: "app_name",
    });

    expect(res.settings.app_name).toBe("Ziel");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/api-settings/system?keys=app_name");
    expect(init.headers["Authorization"]).toBe("Bearer test-jwt-123");
    expect(init.headers["apikey"]).toBeUndefined();
  });

  it("omits Authorization header when skipAuth is true", async () => {
    setStoredTokens({
      access_token: "test-jwt-123",
      refresh_token: "test-refresh-456",
    });

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, data: { status: "connected" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    await apiGet("/api-auth/health", undefined, { skipAuth: true });
    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers["Authorization"]).toBeUndefined();
  });

  it("refreshes access token once on 401 and retries the original request", async () => {
    setStoredTokens({
      access_token: "expired-jwt",
      refresh_token: "valid-refresh",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
    });

    const fetchMock = vi
      .fn()
      // 1st call: 401 Unauthorized
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ ok: false, error: { code: "UNAUTHORIZED", message: "Expired" } }),
          { status: 401, headers: { "Content-Type": "application/json" } }
        )
      )
      // 2nd call: refresh succeeds
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            data: {
              session: {
                access_token: "fresh-jwt-999",
                refresh_token: "fresh-refresh-999",
                expires_at: Math.floor(Date.now() / 1000) + 3600,
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      // 3rd call: retried request succeeds
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true, data: { updated: true } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );

    vi.stubGlobal("fetch", fetchMock);

    const res = await apiPost<{ updated: boolean }>("/api-comms/notifications/mark-all-read", {});
    expect(res.updated).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(getStoredTokens()?.access_token).toBe("fresh-jwt-999");
    expect(fetchMock.mock.calls[2][1].headers["Authorization"]).toBe("Bearer fresh-jwt-999");
  });

  it("throws normalized ApiError with status and code on failure", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: false,
          error: { code: "CONFLICT", message: "A record with these details already exists." },
        }),
        { status: 409, headers: { "Content-Type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiPost("/api-settings/departments", { name: "Engineering" })).rejects.toMatchObject({
      name: "ApiError",
      status: 409,
      code: "CONFLICT",
      message: "A record with these details already exists.",
    } satisfies Partial<ApiError>);
  });

  it("generates proxied REST media URLs without exposing supabase.co", () => {
    const url = storageApi.getMediaUrl("avatars", "user-1/avatar_123.png");
    expect(url).toBe("/api/api-storage/media/avatars/user-1/avatar_123.png");
    expect(url).not.toContain("supabase.co");
  });
});
