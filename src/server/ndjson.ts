/**
 * Newline-delimited JSON event streams for the studio API.
 * Every stream ends with exactly one `done`; failures become an `error` event with a safe message.
 */
import type { z } from "zod";
import type { ErrorEvent } from "@/studio/contract";
import { DepartmentError } from "./departments/run";
import { ProviderError } from "./providers";
import { issueLines } from "./schemas";

const encoder = new TextEncoder();

/** One event as one line. Line breaks inside strings are escaped by JSON, so a line is a whole event. */
export function encodeEvent(event: unknown): Uint8Array {
  return encoder.encode(JSON.stringify(event) + "\n");
}

/** Splits an NDJSON body into events (for tests and the evidence script). */
export function decodeEvents(text: string): unknown[] {
  return text
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as unknown);
}

/** A message safe for the browser: no stack, no keys, one line. */
export function toErrorEvent(err: unknown): ErrorEvent {
  if (err instanceof DepartmentError || err instanceof ProviderError) return { type: "error", message: err.message.split("\n")[0].slice(0, 300), retryable: err.retryable };
  return { type: "error", message: "Something went wrong on the server.", retryable: true };
}

export const NDJSON_HEADERS = {
  "content-type": "application/x-ndjson; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};

export type Emit<E> = (event: E) => void;

/** Runs `work`, streaming its events, then `done`. Errors become one error event. */
export function ndjsonResponse<E>(work: (emit: Emit<E>, signal: AbortSignal) => Promise<void>, signal?: AbortSignal): Response {
  const abort = new AbortController();
  signal?.addEventListener("abort", () => abort.abort());
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const emit = (e: unknown) => {
        if (!open) return;
        try {
          controller.enqueue(encodeEvent(e));
        } catch {
          open = false;
        }
      };
      try {
        await work(emit as Emit<E>, abort.signal);
      } catch (err) {
        if (!abort.signal.aborted) {
          if (!(err instanceof DepartmentError) && !(err instanceof ProviderError)) console.error("[studio]", err instanceof Error ? err.message : err);
          if (err instanceof DepartmentError && err.receipt) emit({ type: "receipt", receipt: err.receipt });
          emit(toErrorEvent(err));
        }
      }
      emit({ type: "done" });
      open = false;
      try {
        controller.close();
      } catch {
        /* already closed */
      }
    },
    cancel() {
      abort.abort();
    },
  });
  return new Response(stream, { headers: NDJSON_HEADERS });
}

/** A rejected request: one error event and done, with status 400. */
export function badRequest(message: string): Response {
  const body = new Uint8Array([...encodeEvent({ type: "error", message, retryable: false }), ...encodeEvent({ type: "done" })]);
  return new Response(body, { status: 400, headers: NDJSON_HEADERS });
}

/** Reads and validates a JSON body. */
export async function readBody<T>(req: Request, schema: z.ZodType<T>): Promise<{ ok: true; value: T } | { ok: false; response: Response }> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return { ok: false, response: badRequest("The request body is not JSON.") };
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return { ok: false, response: badRequest(`The request is not valid: ${issueLines(parsed.error).slice(0, 3).join("; ")}`) };
  return { ok: true, value: parsed.data };
}
