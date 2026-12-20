import type { AnimateEvent } from "@/studio/contract";
import { animate } from "@/server/departments/animate";
import { admit } from "@/server/guard";
import { ndjsonResponse, readBody } from "@/server/ndjson";
import { animateRequestSchema } from "@/server/schemas";

export const maxDuration = 300;

export async function POST(req: Request): Promise<Response> {
  const body = await readBody(req, animateRequestSchema);
  if (!body.ok) return body.response;
  const gate = admit(req, "calls");
  if (!gate.ok) return gate.response;
  const { scene, cast, script, index, total } = body.value;
  return ndjsonResponse<AnimateEvent>(async (emit, signal) => {
    const out = await animate(scene, cast, script, index, total, { signal, provider: gate.provider });
    emit({ type: "scene", scene: out.scene });
    emit({ type: "receipt", receipt: out.receipt });
  }, req.signal);
}
