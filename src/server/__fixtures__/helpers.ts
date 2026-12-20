import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { CallMeta, ChatRequest, ChatResult, Provider } from "../providers";

export const FIXTURE_META: Omit<CallMeta, "provider"> = { model: "test-fixture", ms: 10, inputTokens: 100, outputTokens: 50, cost: 0.002 };

/** A provider that answers from a list (the last answer repeats) and remembers what it was asked. */
export function fakeProvider(answers: string[]): Provider & { calls: ChatRequest[] } {
  const calls: ChatRequest[] = [];
  return {
    name: "nexus",
    calls,
    async complete(req): Promise<ChatResult> {
      calls.push(req);
      const text = answers[Math.min(calls.length - 1, answers.length - 1)];
      return { text, meta: { provider: "nexus", ...FIXTURE_META } };
    },
  };
}

const dirs: string[] = [];
export function tmpRecordingDir(): string {
  const d = mkdtempSync(path.join(tmpdir(), "studio-replay-"));
  dirs.push(d);
  return d;
}
export function cleanTmpDirs(): void {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
}
