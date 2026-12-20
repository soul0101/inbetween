import type { CSSProperties } from "react";
import type { Receipt } from "@/studio/contract";
import { familyOf } from "@/studio/prices";
import s from "./credits.module.css";

const familyColor = (model: string) => ({ "--f": `var(--f-${familyOf(model)})` }) as CSSProperties;

/** The model as served, plus " · direct" when Claude served it on the Anthropic API without Nexus. */
const label = (model: string, provider?: Receipt["provider"]) => (provider === "anthropic" ? `${model} · direct` : model);
const title = (model: string, provider?: Receipt["provider"], note?: string) =>
  provider === "anthropic" ? `${model}, served directly by Anthropic${note ? ` (${note})` : ""}` : model;

/** A served model as the provider reported it, coloured by family (Claude, DeepSeek, GLM, Kimi). */
export function ModelName({ model, provider, note, className }: { model: string; provider?: Receipt["provider"]; note?: string; className?: string }) {
  return (
    <span className={`${s.name} ${className ?? ""}`} style={familyColor(model)} title={title(model, provider, note)}>
      {label(model, provider)}
    </span>
  );
}

/** The same, as a small tinted chip. */
export function ModelChip({ model, provider, note, className }: { model: string; provider?: Receipt["provider"]; note?: string; className?: string }) {
  return (
    <span className={`${s.chip} ${className ?? ""}`} style={familyColor(model)} title={title(model, provider, note)}>
      {label(model, provider)}
    </span>
  );
}
