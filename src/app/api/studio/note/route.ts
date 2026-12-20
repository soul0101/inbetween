import type { NoteEvent } from "@/studio/contract";
import { note } from "@/server/departments/note";
import { admit } from "@/server/guard";
import { badRequest, ndjsonResponse, readBody } from "@/server/ndjson";
import { noteRequestSchema } from "@/server/schemas";

export const maxDuration = 300;

export async function POST(req: Request): Promise<Response> {
  const body = await readBody(req, noteRequestSchema);
  if (!body.ok) return body.response;
  const { scope, text, cast, scene, script, scenes, history } = body.value;
  if (scope.kind === "scene" && scene?.id !== scope.sceneId) return badRequest("A scene note needs the scene it is about.");
  if (scope.kind === "character" && !cast.some((c) => c.id === scope.castId)) return badRequest("The note is about a cast member that is not in the cast.");
  if (scope.kind === "project" && !scenes?.length) return badRequest("A note on the whole film needs its scenes.");
  const gate = admit(req, "notes");
  if (!gate.ok) return gate.response;
  // Events, in order: each change, then exactly one reply, then the refusal if any, then the receipt, then done.
  return ndjsonResponse<NoteEvent>(async (emit, signal) => {
    const out = await note(scope, text, cast, scene, { signal, provider: gate.provider }, { script, scenes, history });
    if (out.kind === "changes") for (const change of out.changes) emit({ type: "change", change });
    emit({ type: "reply", text: out.reply });
    if (out.kind === "refused") emit({ type: "refused", message: out.message });
    emit({ type: "receipt", receipt: out.receipt });
  }, req.signal);
}
