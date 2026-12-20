import type { DrawEvent } from "@/studio/contract";
import { DepartmentError } from "@/server/departments/run";
import { drawCharacter, drawPlace, drawProp, fitSkeleton } from "@/server/departments/draw";
import { admit } from "@/server/guard";
import { ndjsonResponse, readBody } from "@/server/ndjson";
import { drawRequestSchema } from "@/server/schemas";

export const maxDuration = 300;

export async function POST(req: Request): Promise<Response> {
  const body = await readBody(req, drawRequestSchema);
  if (!body.ok) return body.response;
  const gate = admit(req, "calls");
  if (!gate.ok) return gate.response;
  const { item, script, others } = body.value;
  return ndjsonResponse<DrawEvent>(async (emit, signal) => {
    if (item.kind === "character") {
      const out = await drawCharacter(item, script, others, { signal, provider: gate.provider });
      emit({ type: "spec", id: item.id, kind: "character", spec: out.spec });
      emit({ type: "receipt", receipt: out.receipt });
      emit({ type: "receipt", receipt: fitSkeleton(item, out.spec).receipt });
    } else if (item.kind === "prop") {
      const out = await drawProp(item, script, others, { signal, provider: gate.provider });
      emit({ type: "spec", id: item.id, kind: "prop", spec: out.spec });
      emit({ type: "receipt", receipt: out.receipt });
    } else if (item.kind === "place") {
      const out = await drawPlace(item, script, others, { signal, provider: gate.provider });
      emit({ type: "spec", id: item.id, kind: "place", spec: out.spec });
      emit({ type: "receipt", receipt: out.receipt });
    } else {
      throw new DepartmentError("Imported drawings are kept as they are and are not redrawn.", false);
    }
  }, req.signal);
}
