import type { BreakdownEvent } from "@/studio/contract";
import { breakdown } from "@/server/departments/breakdown";
import { admit } from "@/server/guard";
import { ndjsonResponse, readBody } from "@/server/ndjson";
import { breakdownRequestSchema } from "@/server/schemas";

export const maxDuration = 300;

export async function POST(req: Request): Promise<Response> {
  const body = await readBody(req, breakdownRequestSchema);
  if (!body.ok) return body.response;
  const gate = admit(req, "films");
  if (!gate.ok) return gate.response;
  return ndjsonResponse<BreakdownEvent>(async (emit, signal) => {
    const out = await breakdown(body.value.script, { signal, provider: gate.provider });
    emit({ type: "title", title: out.title });
    for (const item of out.cast) emit({ type: "cast", item });
    for (const scene of out.scenes) emit({ type: "scene", scene });
    emit({ type: "receipt", receipt: out.receipt });
  }, req.signal);
}
