"use client";

import { useEffect, useRef, useState } from "react";
import { cx } from "@/components/ui";
import { ModelChip } from "@/components/credits/Model";
import { formatCost, formatMs, formatTotal, jobName } from "@/studio/format";
import { receiptCost, savings } from "@/studio/prices";
import { useStudio } from "@/studio/store";
import s from "./shell.module.css";

/** How long the ledger stays after the last job finishes (unless the user has clicked into it), then how long it takes to leave. */
const LINGER = 3000;
const LEAVE = 220;
const ROWS = 7;

type Run = { start: number; leaving: boolean };

/**
 * While the studio works (break down, draw, animate, notes), each finished job lands here as a row:
 * Escape or a click outside dismisses it; a click inside keeps it open after the run until dismissed.
 * the job in plain words, the model that served it (Nexus's choice, or Claude direct), time and cost, with a running total.
 */
export default function LiveLedger() {
  const [run, setRun] = useState<Run | null>(null);
  const inFlight = useStudio((x) => Object.keys(x.running).length);
  const receipts = useStudio((x) => x.project.receipts);
  const project = useStudio((x) => x.project);
  const ref = useRef<HTMLElement>(null);
  /** The user clicked into the ledger: it no longer leaves on its own. */
  const kept = useRef(false);
  const shown = run !== null;

  useEffect(() => {
    if (!shown) return;
    const dismiss = () => {
      kept.current = false;
      setRun((r) => (r ? { ...r, leaving: true } : r));
      setTimeout(() => setRun((r) => (r?.leaving ? null : r)), LEAVE);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss();
    };
    const down = (e: PointerEvent) => {
      if (ref.current?.contains(e.target as Node)) kept.current = true;
      else dismiss();
    };
    window.addEventListener("keydown", key);
    window.addEventListener("pointerdown", down);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("pointerdown", down);
    };
  }, [shown]);

  useEffect(() => {
    let timers: ReturnType<typeof setTimeout>[] = [];
    const clear = () => {
      timers.forEach(clearTimeout);
      timers = [];
    };
    const unsub = useStudio.subscribe((st, prev) => {
      const now = Object.keys(st.running).length;
      const was = Object.keys(prev.running).length;
      if (now && !was) {
        clear();
        // A run that starts while the last one lingers continues the same ledger.
        setRun((r) => (r && !r.leaving ? r : { start: prev.project.receipts.length, leaving: false }));
      } else if (!now && was && !kept.current) {
        clear();
        timers.push(setTimeout(() => setRun((r) => (r ? { ...r, leaving: true } : r)), LINGER));
        timers.push(setTimeout(() => setRun(null), LINGER + LEAVE));
      }
      // A new project (or a reset) empties the receipts: start counting again.
      if (st.project.receipts.length < prev.project.receipts.length) setRun((r) => (r ? { ...r, start: 0 } : r));
    });
    return () => {
      clear();
      unsub();
    };
  }, []);

  if (!run) return null;
  const rows = receipts.slice(run.start).filter((r) => r.provider !== "code");
  const last = rows.slice(-ROWS);
  const cost = rows.reduce((a, r) => a + (receiptCost(r) ?? 0), 0);
  const anyCost = rows.some((r) => receiptCost(r) !== undefined);
  const opus = savings(rows);
  return (
    <section ref={ref} className={cx(s.ledger, run.leaving && s.leaving)} aria-label="Model calls" aria-live="polite">
      <header className={s.lh}>
        <b>{rows.length && rows.every((r) => r.provider === "anthropic") ? "Anthropic direct" : "Nexus"}</b>
        <span>{inFlight ? `${inFlight} running` : "Done"}</span>
      </header>
      {last.length ? (
        <ol className={cx(s.lrows, rows.length > ROWS && s.clipped)}>
          {last.map((r) => (
            <li key={r.id}>
              <span className={s.job}>{jobName(project, r)}</span>
              <ModelChip model={r.model} provider={r.provider} note={r.failoverReason} className={s.lchip} />
              <span className={cx(s.lnum, s.lms)}>{formatMs(r.ms)}</span>
              <span className={s.lnum}>{formatCost(receiptCost(r))}</span>
            </li>
          ))}
        </ol>
      ) : null}
      {rows.length ? (
        <footer className={s.lf}>
          <span>
            {rows.length} {rows.length === 1 ? "call" : "calls"}
          </span>
          {opus ? <span className={s.lopus}>Opus 5.5 ≈ {formatTotal(opus.baseline)}</span> : null}
          {anyCost ? <b>{formatCost(cost)}</b> : null}
        </footer>
      ) : null}
    </section>
  );
}
