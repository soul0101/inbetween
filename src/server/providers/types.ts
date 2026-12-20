import type { ModelDepartment } from "../env";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatRequest {
  department: ModelDepartment;
  messages: ChatMessage[];
  /** Generous by default: the served model may spend much of it reasoning. */
  maxTokens?: number;
  temperature?: number;
  /**
   * The request's meaning, for replay: when present, recordings are keyed by this (plus the attempt)
   * instead of the full prompt, so the interface's own requests find the recorded answers.
   */
  replayKey?: unknown;
  /** 1 for the first ask, 2 for the retry with validation errors. */
  attempt?: number;
}

/** Measured facts about one model call. */
export interface CallMeta {
  /** "nexus" or "anthropic" (direct) for a live call, "replay" for a recording. */
  provider: "nexus" | "anthropic" | "replay";
  /** The serving model exactly as the provider reported it. */
  model: string;
  ms: number;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens?: number;
  /** Part of inputTokens read from the prompt cache, when reported. */
  cachedInputTokens?: number;
  cost?: number;
  /** The named model that refused the request before Auto served it. */
  fallbackFrom?: string;
  /** Set when Nexus failed or was skipped and the call was served directly by Anthropic. */
  failoverFrom?: "nexus";
  /** Why: a short, key-free reason such as "Nexus answered 401" or "no Nexus key". */
  failoverReason?: string;
}

export interface ChatResult {
  /** The answer text; "" when the model returned no content. */
  text: string;
  meta: CallMeta;
}

export interface CallOptions {
  signal?: AbortSignal;
  /** Stream the answer; `onDelta` receives content as it arrives. */
  stream?: boolean;
  onDelta?: (chunk: string) => void;
}

export interface Provider {
  readonly name: "nexus" | "anthropic" | "record" | "replay";
  complete(req: ChatRequest, opts?: CallOptions): Promise<ChatResult>;
}

/** An error safe to show: a plain message and whether trying again may help. */
export class ProviderError extends Error {
  readonly retryable: boolean;
  readonly status?: number;
  /** How it failed, for the fallback decision: an HTTP answer, no connection, or no answer in time. */
  readonly kind: "http" | "network" | "timeout" | "config" | "cancelled" | "unreadable";
  constructor(message: string, retryable: boolean, status?: number, kind?: ProviderError["kind"]) {
    super(message);
    this.name = "ProviderError";
    this.retryable = retryable;
    this.status = status;
    this.kind = kind ?? (status !== undefined ? "http" : "unreadable");
  }
}
