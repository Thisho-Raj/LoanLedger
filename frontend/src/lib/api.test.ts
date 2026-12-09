import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api, qs } from "./api";

afterEach(() => vi.restoreAllMocks());

describe("api client", () => {
  it("echoes the CSRF cookie on unsafe requests only", async () => {
    document.cookie = "ll_csrf=tok123";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("{}", { status: 200 }));
    await api.post("/x", { a: 1 });
    await api.get("/y");
    const postHeaders = fetchMock.mock.calls[0][1]!.headers as Record<string, string>;
    const getHeaders = fetchMock.mock.calls[1][1]!.headers as Record<string, string>;
    expect(postHeaders["X-CSRF-Token"]).toBe("tok123");
    expect(getHeaders["X-CSRF-Token"]).toBeUndefined();
  });

  it("surfaces server validation details", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ detail: "amount: must be positive", errors: [{ field: "amount", message: "must be positive" }] }), { status: 422 }),
    );
    const err = (await api.post("/transactions", {}).catch((e) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(422);
    expect(err.fieldErrors[0].field).toBe("amount");
  });

  it("exposes structured error codes (duplicate detection)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ detail: { code: "possible_duplicate", message: "dup" } }), { status: 409 }),
    );
    const err = (await api.post("/transactions", {}).catch((e) => e)) as ApiError;
    expect(err.code).toBe("possible_duplicate");
    expect(err.message).toBe("dup");
  });

  it("maps network failure to a readable error", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
    const err = (await api.get("/z").catch((e) => e)) as ApiError;
    expect(err.status).toBe(0);
    expect(err.message).toMatch(/reach the server/);
  });

  it("builds query strings skipping empty values", () => {
    expect(qs({ a: "1", b: "", c: undefined, d: ["x", "y"], e: false })).toBe("?a=1&d=x&d=y&e=false");
    expect(qs({})).toBe("");
  });
});
