"use client";

import { useState, type CSSProperties } from "react";
import { cx, Segmented } from "@/components/ui";
import type { Rig, Scene } from "@/engine/types";
import type { TimeOfDay } from "@/studio/contract";
import { arriveAt } from "./FilmStage";
import { TIMES, type LayerRow } from "./layers";
import l from "./list.module.css";

function Chevron({ open }: { open: boolean }) {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className={cx(l.chev, open && l.open)}>
      <path d="M3.5 2l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * The scene's planes, front to back: hover one to see it alone, click it (or a piece on it) to
 * point the agent at it. The Light row relights the scene. `scene` and `rigs` are kept for callers.
 */
export function LayersList({
  rows,
  hover,
  onHover,
  selected,
  onSelect,
  time,
  onTime,
  build,
  className,
}: {
  scene?: Scene;
  rigs?: Record<string, Rig>;
  rows: LayerRow[];
  hover: string | null;
  onHover: (plane: string | null) => void;
  selected?: { plane?: string; piece?: string };
  onSelect: (plane: string, piece?: string) => void;
  time?: TimeOfDay;
  onTime?: (t: TimeOfDay) => void;
  build?: { freeze?: number } | null;
  className?: string;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  return (
    <ul className={cx(l.list, build && l.build, build?.freeze !== undefined && l.frozen, className)} aria-label="Layers" onMouseLeave={() => onHover(null)}>
      {rows.map((r) => {
        const expanded = open[r.id] ?? (selected?.plane === r.id && !!selected.piece);
        const on = selected?.plane === r.id && !selected.piece;
        const style = build ? ({ "--d": `${arriveAt(r.id)}ms`, "--bf": `${build.freeze ?? 0}ms` } as CSSProperties) : undefined;
        return (
          <li key={r.id} className={cx(l.item, hover === r.id && l.hot)} style={style} onMouseEnter={() => onHover(r.id)}>
            <div className={cx(l.row, on && l.on)}>
              {r.pieces.length ? (
                <button
                  type="button"
                  className={l.twist}
                  aria-label={expanded ? `Hide ${r.label}` : `Show ${r.label}`}
                  aria-expanded={expanded}
                  onClick={() => setOpen((o) => ({ ...o, [r.id]: !expanded }))}
                >
                  <Chevron open={expanded} />
                </button>
              ) : (
                <span className={l.twist} />
              )}
              <button type="button" className={l.pick} aria-pressed={on} onClick={() => onSelect(r.id)}>
                <span className={l.name}>{r.label}</span>
                {r.pieces.length ? <span className={l.count}>{r.pieces.length}</span> : null}
              </button>
            </div>
            {r.id === "light" && time && onTime ? (
              <Segmented label="Time of day" value={time} onChange={(v) => onTime(v as TimeOfDay)} options={[...TIMES]} className={l.times} />
            ) : null}
            {expanded ? (
              <ul className={l.pieces}>
                {r.pieces.map((pc) => {
                  const pon = selected?.plane === r.id && selected.piece === pc.id;
                  return (
                    <li key={pc.id}>
                      <button type="button" className={cx(l.piece, pon && l.on)} aria-pressed={pon} onClick={() => onSelect(r.id, pc.id)}>
                        {pc.label}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
