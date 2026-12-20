"use client";

import { useEffect, useRef, useState } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, KeyboardEvent, ReactNode, Ref } from "react";
import type { CastColor } from "@/studio/contract";
import { IconX } from "./icons";
import s from "./ui.module.css";

export { s as ui };

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement>;

/** The single ink action. */
export function Button({ className, ...p }: BtnProps) {
  return <button type="button" className={cx(s.btn, className)} {...p} />;
}

/** Bordered secondary action. */
export function GhostButton({ className, ...p }: BtnProps) {
  return <button type="button" className={cx(s.ghost, className)} {...p} />;
}

/** Icon-only control. `label` is required: it becomes the accessible name. */
export function IconButton({
  label,
  variant = "quiet",
  className,
  ...p
}: BtnProps & { label: string; variant?: "quiet" | "square" | "send"; ref?: Ref<HTMLButtonElement> }) {
  const v = variant === "square" ? s.sq : variant === "send" ? s.send : s.quiet;
  return <button type="button" aria-label={label} title={label} className={cx(v, className)} {...p} />;
}

export function Panel({ className, ...p }: HTMLAttributes<HTMLDivElement> & { ref?: Ref<HTMLDivElement> }) {
  return <div className={cx(s.panel, className)} {...p} />;
}

export function colorClass(c: CastColor | null | undefined) {
  return `c-${c ?? "plain"}`;
}

export function Dot({ color, className }: { color: CastColor | null | undefined; className?: string }) {
  return <span className={cx(s.dot, colorClass(color), className)} aria-hidden="true" />;
}

export interface SegOption<T extends string> {
  value: T;
  label: ReactNode;
  count?: number;
  disabled?: boolean;
  title?: string;
}

/** A choice: quiet track, active option on paper. Arrow keys move between options. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: {
  options: SegOption<T>[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    e.stopPropagation();
    const enabled = options.filter((o) => !o.disabled);
    const i = enabled.findIndex((o) => o.value === value);
    const next = enabled[(i + (e.key === "ArrowRight" ? 1 : -1) + enabled.length) % enabled.length];
    if (next) {
      onChange(next.value);
      const btn = ref.current?.querySelector<HTMLButtonElement>(`[data-v="${next.value}"]`);
      btn?.focus();
    }
  };
  return (
    <div ref={ref} role="radiogroup" aria-label={label} className={cx(s.seg, className)} onKeyDown={onKey}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          data-v={o.value}
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          disabled={o.disabled}
          title={o.title}
          className={o.value === value ? s.on : undefined}
          onClick={() => onChange(o.value)}
        >
          {o.label}
          {o.count !== undefined ? <span className={s.count}>{o.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** Inline text field that commits on Enter or blur and cancels on Escape. */
export function InlineInput({
  initial = "",
  onCommit,
  onCancel,
  label,
  className,
  placeholder,
}: {
  initial?: string;
  onCommit: (v: string) => void;
  onCancel: () => void;
  label: string;
  className?: string;
  placeholder?: string;
}) {
  const [v, setV] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const commit = () => {
    if (done.current) return;
    done.current = true;
    const t = v.trim();
    if (t) onCommit(t);
    else onCancel();
  };
  return (
    <input
      ref={ref}
      aria-label={label}
      placeholder={placeholder}
      className={cx(s.tagInput, className)}
      value={v}
      size={Math.max(6, v.length + 1)}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") commit();
        if (e.key === "Escape") {
          done.current = true;
          onCancel();
        }
      }}
    />
  );
}

/** Editable feature tags: click to rename, x to remove, dashed plus to add. */
export function TagEditor({
  tags,
  onChange,
  name,
}: {
  tags: string[];
  onChange: (next: string[]) => void;
  /** The cast member's name, for accessible labels. */
  name: string;
}) {
  const [editing, setEditing] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  return (
    <>
      {tags.map((t, i) =>
        editing === i ? (
          <InlineInput
            key={`e${i}`}
            initial={t}
            label={`Rename ${t}`}
            onCommit={(v) => {
              onChange(tags.map((x, j) => (j === i ? v : x)));
              setEditing(null);
            }}
            onCancel={() => setEditing(null)}
          />
        ) : (
          <span key={`${t}${i}`} className={s.tag}>
            <button type="button" className={s.tagText} onClick={() => setEditing(i)} aria-label={`Rename ${t}`}>
              {t}
            </button>
            <button
              type="button"
              className={s.tagX}
              aria-label={`Remove ${t}`}
              onClick={() => onChange(tags.filter((_, j) => j !== i))}
            >
              <IconX size={10} />
            </button>
          </span>
        ),
      )}
      {adding ? (
        <InlineInput
          label={`Add a feature to ${name}`}
          onCommit={(v) => {
            onChange([...tags, v]);
            setAdding(false);
          }}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <button type="button" className={s.plus} aria-label={`Add a feature to ${name}`} onClick={() => setAdding(true)}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="M12 6v12M6 12h12" />
          </svg>
        </button>
      )}
    </>
  );
}

export { cx };
