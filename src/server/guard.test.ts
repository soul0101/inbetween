import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { admit, clientIp, resetLimits, take } from "./guard";
import { modelFor } from "./env";

const KEYS = ["STUDIO_LIVE", "STUDIO_LIMIT_FILMS", "STUDIO_LIMIT_NOTES", "STUDIO_LIMIT_CALLS", "ANTHROPIC_API_KEY", "NEXUS_MODEL_NOTES"];
const saved: Record<string, string | undefined> = {};
beforeEach(() => {
  for (const k of KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  resetLimits();
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

const req = (headers: Record<string, string> = {}) => new Request("http://local/api/studio/breakdown", { method: "POST", headers });

describe("rate limit", () => {
  it("allows the limit within an hour, then refuses, then forgets after the hour", () => {
    const t0 = 1_000_000;
    expect(take("k", 2, t0)).toBe(true);
    expect(take("k", 2, t0 + 1)).toBe(true);
    expect(take("k", 2, t0 + 2)).toBe(false);
    expect(take("k", 2, t0 + 60 * 60 * 1000 + 1)).toBe(true);
  });

  it("counts per IP and per bucket, and answers 429 with a pointer to the samples", async () => {
    process.env.STUDIO_LIMIT_FILMS = "1";
    const a = { "x-forwarded-for": "1.1.1.1, 10.0.0.1" };
    expect(admit(req(a), "films").ok).toBe(true);
    expect(admit(req(a), "notes").ok).toBe(true);
    expect(admit(req({ "x-real-ip": "2.2.2.2" }), "films").ok).toBe(true);
    const refused = admit(req(a), "films");
    expect(refused.ok).toBe(false);
    if (refused.ok) return;
    expect(refused.response.status).toBe(429);
    expect(await refused.response.json()).toMatchObject({ samples: true });
  });

  it("reads the platform's address headers", () => {
    expect(clientIp(req({ "x-real-ip": "3.3.3.3", "x-forwarded-for": "4.4.4.4" }))).toBe("3.3.3.3");
    expect(clientIp(req({ "x-forwarded-for": "4.4.4.4, 5.5.5.5" }))).toBe("4.4.4.4");
    expect(clientIp(req())).toBe("unknown");
  });
});

describe("kill switch and replays", () => {
  it("closes the live studio with STUDIO_LIVE=off", () => {
    process.env.STUDIO_LIVE = "off";
    const r = admit(req(), "films");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.response.status).toBe(503);
  });

  it("serves a sample replay from its recordings even when closed, without counting it", () => {
    process.env.STUDIO_LIVE = "off";
    process.env.STUDIO_LIMIT_FILMS = "1";
    for (let i = 0; i < 3; i++) {
      const r = admit(req({ "x-studio-replay": "oven" }), "films");
      expect(r.ok && r.provider?.name).toBe("replay");
    }
    expect(admit(req({ "x-studio-replay": "nope" }), "films").ok).toBe(false);
  });
});

describe("model routing", () => {
  it("uses a configured Claude model only with the Anthropic key", () => {
    process.env.NEXUS_MODEL_NOTES = "claude-sonnet-5-5";
    expect(modelFor("notes")).toBe("auto");
    process.env.ANTHROPIC_API_KEY = "ant-test";
    expect(modelFor("notes")).toBe("claude-sonnet-5-5");
    expect(modelFor("breakdown")).toBe("auto");
  });
});
