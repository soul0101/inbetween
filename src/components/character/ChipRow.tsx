"use client";

import type { KeyboardEvent } from "react";
import { cx } from "@/components/ui";
import s from "./character.module.css";

/** One labelled row of choices that play on the drawing (Moves, Feels). Arrow keys move along it. */
export default function ChipRow<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    e.stopPropagation();
    const i = options.findIndex((o) => o.value === value);
    const next = options[(i + (e.key === "ArrowRight" ? 1 : -1) + options.length) % options.length];
    if (!next) return;
    onChange(next.value);
    const el = e.currentTarget.querySelector<HTMLButtonElement>(`[data-v="${next.value}"]`);
    el?.focus();
    el?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  return (
    <div className={s.tryRow}>
      <h2>{label}</h2>
      <div role="radiogroup" aria-label={label} className={s.chips} onKeyDown={onKey}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            data-v={o.value}
            aria-checked={o.value === value}
            tabIndex={o.value === value ? 0 : -1}
            className={cx(s.m, o.value === value && s.on)}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
