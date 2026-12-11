import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { gate, writeGate } from "../_shared";

function req(headers: Record<string, string>): Request {
  const h = new Headers();
  for (const [k, v] of Object.entries(headers)) h.set(k, v);
  return new Request("http://localhost:3000/local/api/search", { headers: h });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("gate: request builder keeps the Host override", () => {
  it("keeps an explicit host header", () => {
    expect(req({ host: "evil.example" }).headers.get("host")).toBe("evil.example");
    expect(req({}).headers.get("host")).toBeNull();
  });
});

describe("gate: Host under next dev", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "development");
  });

  it("allows localhost and 127.0.0.1 with or without a port, any case", () => {
    expect(gate(req({ host: "localhost:3000" }))).toBeNull();
    expect(gate(req({ host: "127.0.0.1:3001" }))).toBeNull();
    expect(gate(req({ host: "LOCALHOST" }))).toBeNull();
  });

  it("refuses a LAN address, a foreign name, and a missing Host with 403", () => {
    expect(gate(req({ host: "192.168.1.5:3000" }))?.status).toBe(403);
    expect(gate(req({ host: "evil.example" }))?.status).toBe(403);
    expect(gate(req({}))?.status).toBe(403);
  });
});

describe("gate: Origin under next dev", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "development");
  });

  const host = "localhost:3000";

  it("allows a same-origin Origin", () => {
    expect(gate(req({ host, origin: "http://localhost:3000" }))).toBeNull();
  });

  it("refuses cross-site, null, other-port and unparsable origins with 403", () => {
    expect(gate(req({ host, origin: "http://evil.example" }))?.status).toBe(403);
    expect(gate(req({ host, origin: "null" }))?.status).toBe(403);
    expect(gate(req({ host, origin: "http://localhost:3001" }))?.status).toBe(403);
    expect(gate(req({ host, origin: "not a url" }))?.status).toBe(403);
  });
});

describe("gate: outside next dev", () => {
  it("404s even for a local Host", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(gate(req({ host: "localhost:3000" }))?.status).toBe(404);
  });
});

describe("writeGate", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "development");
  });
  const post = (headers: Record<string, string>, method = "POST"): Request => {
    const h = new Headers();
    for (const [k, v] of Object.entries(headers)) h.set(k, v);
    return new Request("http://localhost:3000/local/api/pipeline/control", { method, headers: h, ...(method === "POST" ? { body: "{}" } : {}) });
  };
  const ok = { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json" };

  it("allows a same-origin JSON POST", () => {
    expect(writeGate(post(ok))).toBeNull();
    expect(writeGate(post({ ...ok, "content-type": "application/json; charset=utf-8" }))).toBeNull();
  });
  it("404 outside next dev and 403 for a foreign host (the read gate still applies)", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(writeGate(post(ok))?.status).toBe(404);
    vi.stubEnv("NODE_ENV", "development");
    expect(writeGate(post({ ...ok, host: "evil.example", origin: "http://evil.example" }))?.status).toBe(403);
  });
  it("405 for a method other than POST", () => {
    expect(writeGate(post(ok, "GET"))?.status).toBe(405);
    expect(writeGate(post(ok, "PUT"))?.status).toBe(405);
  });
  it("403 with no Origin, a cross-site Origin or an Origin of another port", () => {
    const noOrigin = Object.fromEntries(Object.entries(ok).filter(([k]) => k !== "origin"));
    expect(writeGate(post(noOrigin))?.status).toBe(403);
    expect(writeGate(post({ ...ok, origin: "http://evil.example" }))?.status).toBe(403);
    expect(writeGate(post({ ...ok, origin: "http://localhost:3001" }))?.status).toBe(403);
    expect(writeGate(post({ ...ok, origin: "null" }))?.status).toBe(403);
  });
  it("415 without a JSON content type", () => {
    const none = Object.fromEntries(Object.entries(ok).filter(([k]) => k !== "content-type"));
    expect(writeGate(post(none))?.status).toBe(415);
    expect(writeGate(post({ ...ok, "content-type": "text/plain" }))?.status).toBe(415);
    expect(writeGate(post({ ...ok, "content-type": "application/x-www-form-urlencoded" }))?.status).toBe(415);
  });
});
