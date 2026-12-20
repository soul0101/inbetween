"use client";

import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { IconButton } from "@/components/ui";
import { IconX } from "@/components/ui/icons";
import CreditsTable, { Savings } from "@/components/credits/CreditsTable";
import { ModelName } from "@/components/credits/Model";
import { formatCost, formatMs, jobName } from "@/studio/format";
import { receiptCost } from "@/studio/prices";
import { useStudio } from "@/studio/store";
import s from "./shell.module.css";

/** The full ledger: per department, each model that served (Nexus's choice, or Claude direct on fallback) with calls, time and cost; the Opus estimate; then every job newest first. */
export default function CallSheet({
  onClose,
  anchor,
}: {
  onClose: (refocus: boolean) => void;
  anchor: RefObject<HTMLButtonElement | null>;
}) {
  const project = useStudio((x) => x.project);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    ref.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose(true);
      }
    };
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchor.current?.contains(t)) return;
      onClose(false);
    };
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", down);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerdown", down);
    };
  }, [onClose, anchor]);

  const receipts = [...project.receipts].reverse();
  return (
    <div ref={ref} className={s.sheet} role="dialog" aria-label="Call sheet" tabIndex={-1}>
      <div className={s.sheetHead}>
        Call sheet
        <IconButton label="Close" onClick={() => onClose(true)}>
          <IconX size={12} />
        </IconButton>
      </div>
      {receipts.length ? (
        <div className={s.sheetBody}>
        <CreditsTable receipts={project.receipts} />
        <Savings receipts={project.receipts} />
        <ul className={s.sheetList} aria-label="Jobs">
          {receipts.map((r) => (
            <li key={r.id}>
              <span className={s.target}>{jobName(project, r)}</span>
              <span className={s.ms}>
                {formatMs(r.ms)}
                {receiptCost(r) !== undefined ? ` · ${formatCost(receiptCost(r))}` : ""}
              </span>
              <span className={s.model}>
                {r.provider === "code" ? "code" : <ModelName model={r.model} provider={r.provider} note={r.failoverReason} />}
                {r.fallbackFrom ? <span className={s.fell}> after {r.fallbackFrom} declined</span> : null}
                {r.failoverReason ? <span className={s.fell}> · {r.failoverReason}</span> : null}
              </span>
            </li>
          ))}
        </ul>
        </div>
      ) : (
        <p className={s.empty}>No work yet</p>
      )}
    </div>
  );
}
