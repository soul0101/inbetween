import { connection } from "next/server";
import type { Health } from "@/studio/contract";
import { studioLive } from "@/server/env";
import { providerHealth } from "@/server/providers";

export async function GET(): Promise<Response> {
  await connection();
  const health: Health = { ...(await providerHealth()), live: studioLive() };
  return Response.json(health, { headers: { "cache-control": "no-store" } });
}
