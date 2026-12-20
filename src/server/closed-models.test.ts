import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { modelFor } from "./env";
import { createNexusProvider, type ChatRequest } from "./providers";
import { runWork } from "./departments/run";
import { extractJson } from "./json";
import { costAt, familyOf, priceOf, PRICES, savings } from "@/studio/prices";
import type { Receipt } from "@/studio/contract";

const REQ = (department: ChatRequest["department"]): ChatRequest => ({
  department,
  messages: [
    { role: "system", content: "You draw." },
    { role: "user", content: "Draw Rosa." },
  ],
  temperature: 0.3,
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const CLAUDE_BODY = {
  model: "claude-sonnet-5-5",
  choices: [{ message: { content: '```json\n{"name":"Rosa","pieces":3}\n```' }, finish_reason: "stop" }],
  usage: { prompt_tokens: 2000, completion_tokens: 1000, prompt_tokens_details: { cached_tokens: 500 } },
};
const AUTO_BODY = {
  model: "glm-5p3",
  choices: [{ message: { content: '{"name":"Rosa","pieces":3}' }, finish_reason: "stop" }],
  usage: { prompt_tokens: 2000, completion_tokens: 1000, cost: 0.0072 },
};

type Init = { headers: Record<string, string>; body: string };
const sent = (f: ReturnType<typeof vi.fn>, i: number) => {
  const init = f.mock.calls[i][1] as Init;
  return { headers: init.headers, body: JSON.parse(init.body) as Record<string, unknown> };
};

const KEYS = ["FIREWORKS_API_KEY", "ANTHROPIC_API_KEY", "NEXUS_MODEL_DRAWING", "NEXUS_MODEL_NOTES", "NEXUS_MODEL_BREAKDOWN", "NEXUS_STREAM", "NEXUS_JSON_MODE"];
const saved: Record<string, string | undefined> = {};
beforeEach(() => {
  for (const k of KEYS) saved[k] = process.env[k];
  for (const k of KEYS) delete process.env[k];
  process.env.FIREWORKS_API_KEY = "test-key";
  process.env.NEXUS_STREAM = "0";
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe("model choice", () => {
  it("is auto everywhere without the Anthropic key", () => {
    for (const d of ["breakdown", "drawing", "animation", "notes"] as const) expect(modelFor(d)).toBe("auto");
  });
  it("names a Claude model only where configured, and only with the key", () => {
    process.env.NEXUS_MODEL_DRAWING = "claude-sonnet-5-5";
    expect(modelFor("drawing")).toBe("auto");
    process.env.ANTHROPIC_API_KEY = "ant-test";
    expect(modelFor("drawing")).toBe("claude-sonnet-5-5");
    expect(modelFor("breakdown")).toBe("auto");
    expect(modelFor("animation")).toBe("auto");
    expect(modelFor("notes")).toBe("auto");
  });
  it("lets the env override win", () => {
    process.env.ANTHROPIC_API_KEY = "ant-test";
    process.env.NEXUS_MODEL_DRAWING = "kimi-k3";
    expect(modelFor("drawing")).toBe("kimi-k3");
  });
});

describe("closed models through Nexus", () => {
  it("sends no Anthropic header and keeps temperature without the key", async () => {
    const f = vi.fn(async () => json(AUTO_BODY));
    await createNexusProvider({ fetch: f as unknown as typeof fetch }).complete(REQ("drawing"));
    const { headers, body } = sent(f, 0);
    expect(headers["x-anthropic-api-key"]).toBeUndefined();
    expect(body.model).toBe("auto");
    expect(body.temperature).toBe(0.3);
  });

  it("draws on claude-sonnet-5-5 with the header, without sampling params, and reads the served model and cache", async () => {
    process.env.ANTHROPIC_API_KEY = "ant-test";
    process.env.NEXUS_MODEL_DRAWING = "claude-sonnet-5-5";
    const f = vi.fn(async () => json(CLAUDE_BODY));
    const r = await createNexusProvider({ fetch: f as unknown as typeof fetch }).complete(REQ("drawing"));
    const { headers, body } = sent(f, 0);
    expect(headers["x-anthropic-api-key"]).toBe("ant-test");
    expect(body.model).toBe("claude-sonnet-5-5");
    expect(body.temperature).toBeUndefined();
    expect(r.meta).toMatchObject({ model: "claude-sonnet-5-5", inputTokens: 2000, outputTokens: 1000, cachedInputTokens: 500 });
    expect(r.meta.fallbackFrom).toBeUndefined();
    expect(extractJson(r.text)).toEqual({ ok: true, value: { name: "Rosa", pieces: 3 } });
  });

  it("sends the header on auto departments too", async () => {
    process.env.ANTHROPIC_API_KEY = "ant-test";
    process.env.NEXUS_MODEL_DRAWING = "claude-sonnet-5-5";
    const f = vi.fn(async () => json(AUTO_BODY));
    await createNexusProvider({ fetch: f as unknown as typeof fetch }).complete(REQ("breakdown"));
    const { headers, body } = sent(f, 0);
    expect(headers["x-anthropic-api-key"]).toBe("ant-test");
    expect(body.model).toBe("auto");
  });

  it("retries once on auto when the closed model answers 400 no_credential", async () => {
    process.env.ANTHROPIC_API_KEY = "ant-test";
    process.env.NEXUS_MODEL_DRAWING = "claude-sonnet-5-5";
    const f = vi.fn().mockResolvedValueOnce(json({ error: { code: "no_credential", message: "no credential for claude-sonnet-5-5" } }, 400)).mockResolvedValueOnce(json(AUTO_BODY));
    const r = await createNexusProvider({ fetch: f as unknown as typeof fetch, backoffMs: 1 }).complete(REQ("drawing"));
    expect(f).toHaveBeenCalledTimes(2);
    expect(sent(f, 0).body.model).toBe("claude-sonnet-5-5");
    expect(sent(f, 1).body.model).toBe("auto");
    expect(sent(f, 1).body.temperature).toBe(0.3);
    expect(r.meta).toMatchObject({ model: "glm-5p3", fallbackFrom: "claude-sonnet-5-5", cost: 0.0072 });
  });

  it("does not loop when auto also refuses", async () => {
    process.env.ANTHROPIC_API_KEY = "ant-test";
    process.env.NEXUS_MODEL_DRAWING = "claude-sonnet-5-5";
    const f = vi.fn(async () => json({ error: "bad" }, 403));
    await expect(createNexusProvider({ fetch: f as unknown as typeof fetch, backoffMs: 1 }).complete(REQ("drawing"))).rejects.toThrow(/403/);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("records the fallback in the receipt's attempts", async () => {
    process.env.ANTHROPIC_API_KEY = "ant-test";
    process.env.NEXUS_MODEL_DRAWING = "claude-sonnet-5-5";
    const f = vi.fn().mockResolvedValueOnce(json({ error: { code: "no_credential" } }, 400)).mockResolvedValueOnce(json(AUTO_BODY));
    const { receipt } = await runWork(
      { department: "drawing", target: "rosa", system: "s", user: "u", check: (v) => ({ value: v, errors: [] }) },
      { provider: createNexusProvider({ fetch: f as unknown as typeof fetch, backoffMs: 1 }) },
    );
    expect(receipt).toMatchObject({ department: "drawing", model: "glm-5p3", attempts: 2, fallbackFrom: "claude-sonnet-5-5", inputTokens: 2000, outputTokens: 1000 });
  });
});

describe("prices and savings", () => {
  const r = (model: string, inputTokens: number, outputTokens: number, cost?: number): Receipt => ({
    id: model,
    department: "drawing",
    provider: "nexus",
    model,
    ms: 1,
    inputTokens,
    outputTokens,
    attempts: 1,
    at: "2026-12-16T00:00:00Z",
    ...(cost !== undefined ? { cost } : {}),
  });

  it("matches dated ids by prefix and knows families", () => {
    expect(priceOf("deepseek-v4p1-flash-0101")).toBe(PRICES["deepseek-v4p1-flash"]);
    expect(priceOf("accounts/fireworks/models/glm-5p3-flash")).toBe(PRICES["glm-5p3-flash"]);
    expect(priceOf("deepseek-v4p1-flash-1017-ultrafast → glm-5p3")).toBe(PRICES["glm-5p3"]);
    expect(familyOf("claude-sonnet-5-5")).toBe("claude");
    expect(familyOf("kimi-k3-fast")).toBe("kimi");
    expect(familyOf("replay/fixture")).toBe("other");
  });

  it("matches Nexus's reported cost for glm list prices", () => {
    expect(costAt(PRICES["glm-5p3"], { inputTokens: 4546, outputTokens: 2502 })).toBeCloseTo(0.0173732, 7);
  });

  it("compares the same tokens on Claude Opus 5.5, skipping receipts without tokens", () => {
    const s = savings([r("glm-5p3", 1_000_000, 0, 1.4), r("replay/fixture", 0, 0), r("claude-opus-5-5", 0, 1_000_000)])!;
    expect(s.calls).toBe(2);
    expect(s.actual).toBeCloseTo(1.4 + 20);
    expect(s.baseline).toBeCloseTo(4 + 20);
    expect(s.saved).toBeCloseTo(1 - 21.4 / 24);
    expect(savings([r("replay/fixture", 0, 0)])).toBeNull();
  });
});
