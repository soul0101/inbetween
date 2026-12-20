"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ARRIVAL_S, CastArt, PartialArt, PlaceArt, useClock } from "@/components/art/Art";
import { urlParam } from "@/studio/url";

/** `?arrive=<id>:<0..1>` holds one tile's arrival flourish at a moment, for screenshots. */
function frozenArrival(item: CastItem): number | undefined {
  const v = typeof window === "undefined" ? null : urlParam("arrive");
  if (!v) return undefined;
  const [id, p] = v.split(":");
  return id === item.id && item.kind === "character" ? Number(p) : undefined;
}
import { GhostButton, Panel, Segmented, colorClass, cx } from "@/components/ui";
import { IconPlus, IconPlusLarge, IconUpload, Ring } from "@/components/ui/icons";
import type { CastItem } from "@/studio/contract";
import { drawingStarted, useStudio } from "@/studio/store";
import { DescribeInput, useAddCast } from "./AddCast";
import s from "./cast.module.css";

type Filter = "all" | "character" | "place" | "prop" | "import";

function Dropped({ item }: { item: Extract<CastItem, { kind: "import" }> }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", down);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("keydown", key);
    };
  }, [open]);
  if (!item.dropped.length) return null;
  const n = item.dropped.length;
  return (
    <div ref={ref}>
      <button type="button" className={s.dropped} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {n} {n === 1 ? "feature" : "features"} dropped
      </button>
      {open ? (
        <ul className={s.droppedList} aria-label={`Dropped from ${item.fileName}`}>
          {item.dropped.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function Tile({ item }: { item: CastItem }) {
  const retryDraw = useStudio((x) => x.retryDraw);
  const drawing = item.status === "drawing";
  const waiting = item.status === "proposed";
  const failed = item.status === "failed";
  const lottie = item.kind === "import" && item.format === "lottie";
  // A character that has just been drawn shows its bones growing in, briefly, over the new art.
  const prevStatus = useRef(item.status);
  const [arriving, setArriving] = useState(false);
  useEffect(() => {
    const was = prevStatus.current;
    prevStatus.current = item.status;
    if (was !== "drawing" || item.status !== "ready" || item.kind !== "character") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const on = setTimeout(() => setArriving(true), 0);
    const off = setTimeout(() => setArriving(false), ARRIVAL_S * 1000 + 50);
    return () => {
      clearTimeout(on);
      clearTimeout(off);
    };
  }, [item.status, item.kind]);
  const arrivalClock = useClock(arriving);
  const [hover, setHover] = useState(false);
  const clock = useClock(lottie && hover);
  // A place's planes slide by depth under the pointer, so the tile itself says "layers".
  const place = item.kind === "place";
  const [shift, setShift] = useState<{ x: number; y: number } | undefined>(undefined);
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const r = e.currentTarget.getBoundingClientRect();
    setShift({ x: ((e.clientX - r.left) / r.width) * 2 - 1, y: ((e.clientY - r.top) / r.height) * 2 - 1 });
  };
  const art = place && item.spec ? (
    <PlaceArt spec={item.spec} shift={shift} label={item.name} />
  ) : item.spec ? (
    <CastArt
      item={item}
      t={lottie && hover ? clock : undefined}
      arrival={arriving ? Math.min(1, arrivalClock / ARRIVAL_S) : frozenArrival(item)}
    />
  ) : drawing && !place ? <PartialArt /> : null;
  return (
    <Panel
      className={cx(s.tile, place && s.placeTile)}
      aria-busy={drawing || undefined}
      onPointerEnter={lottie ? () => setHover(true) : undefined}
      onPointerMove={place && item.spec ? onMove : undefined}
      onPointerLeave={lottie ? () => setHover(false) : place ? () => setShift(undefined) : undefined}
    >
      <div className={cx(s.field, place && s.placeField, colorClass(item.color), drawing && s.arriving, waiting && s.waiting)}>
        {failed ? (
          <div className={s.fieldFail} role="alert">
            {item.error ?? "The drawing failed"}
            <GhostButton onClick={() => retryDraw(item.id)}>Retry</GhostButton>
          </div>
        ) : (
          art
        )}
      </div>
      {item.kind === "import" ? <span className={s.badge}>{item.format === "svg" ? "SVG" : "Lottie"}</span> : null}
      {drawing ? (
        <span className={s.ring} aria-label="Drawing">
          <Ring />
        </span>
      ) : null}
      <div className={s.cap}>
        {failed ? (
          <span className={s.open}>{item.name}</span>
        ) : (
          <Link href={`/cast/${item.id}`} className={s.open}>
            {item.name}
          </Link>
        )}
        {item.kind === "import" ? <Dropped item={item} /> : null}
      </div>
    </Panel>
  );
}

function NewTile() {
  const add = useAddCast();
  const [open, setOpen] = useState(false);
  const [describing, setDescribing] = useState(false);
  if (!open)
    return (
      <button type="button" className={s.newTile} aria-label="Add to cast" onClick={() => setOpen(true)}>
        <IconPlusLarge />
      </button>
    );
  return (
    <div className={s.newTile}>
      {add.inputs}
      <div className={s.newMenu}>
        {describing ? (
          <DescribeInput
            onDone={() => {
              setDescribing(false);
              setOpen(false);
            }}
            onSubmit={add.describe}
          />
        ) : (
          <GhostButton onClick={() => setDescribing(true)} autoFocus>
            <IconPlus />
            Describe
          </GhostButton>
        )}
        <GhostButton onClick={add.pickSvg}>
          <IconUpload />
          SVG
        </GhostButton>
        <GhostButton onClick={add.pickLottie}>
          <IconUpload />
          Lottie
        </GhostButton>
        {add.error ? <span role="alert">{add.error}</span> : null}
        <GhostButton onClick={() => setOpen(false)} style={{ border: 0, background: "none" }}>
          Cancel
        </GhostButton>
      </div>
    </div>
  );
}

const GAP = 14;
const MIN_TILE = 210;
const MAX_TILE = 420;
/** Tile height beyond its square field: padding, gap, caption, border. */
const TILE_EXTRA = 8 + 8 + 8 + 22 + 2;

/**
 * Column count that makes tiles as large as possible while every tile still fits the area,
 * so a short cast fills the board instead of leaving blank space. Null: let the grid scroll.
 */
function useFitColumns(n: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !n) return;
    const fit = () => {
      const { width: w, height: h } = el.getBoundingClientRect();
      let best: number | null = null;
      for (let c = 1; c <= n; c++) {
        const tile = (w - GAP * (c - 1)) / c;
        if (tile < MIN_TILE) break;
        if (tile > MAX_TILE) continue;
        const rows = Math.ceil(n / c);
        if (rows * (tile - 16 + TILE_EXTRA) + GAP * (rows - 1) <= h) {
          best = c;
          break;
        }
      }
      setCols(best);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [n]);
  return [ref, cols] as const;
}

export default function Board() {
  const cast = useStudio((x) => x.project.cast);
  const [filter, setFilter] = useState<Filter>("all");
  const count = (k: Filter) => (k === "all" ? cast.length : cast.filter((c) => c.kind === k).length);
  const filters = cast.length > 8;
  // Places come first: every scene is set in one.
  const filtered = filters && filter !== "all" ? cast.filter((c) => c.kind === filter) : cast;
  const shown = [...filtered.filter((c) => c.kind === "place"), ...filtered.filter((c) => c.kind !== "place")];
  const adding = drawingStarted(cast);
  const slots = shown.reduce((n, c) => n + (c.kind === "place" ? 2 : 1), 0) + (adding ? 1 : 0);
  const [fitRef, cols] = useFitColumns(slots);
  return (
    <section className={cx(s.board, !filters && s.noFilters)}>
      {filters ? (
        <Segmented<Filter>
          label="Show"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All", count: count("all") },
            { value: "character", label: "Characters", count: count("character"), disabled: !count("character") },
            { value: "place", label: "Places", count: count("place"), disabled: !count("place") },
            { value: "prop", label: "Objects", count: count("prop"), disabled: !count("prop") },
            { value: "import", label: "Imported", count: count("import"), disabled: !count("import") },
          ]}
        />
      ) : null}
      <div
        ref={fitRef}
        className={cx(s.grid, shown.every((c) => c.kind === "place") && s.alone)}
        style={cols ? { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, maxWidth: cols * MAX_TILE + (cols - 1) * GAP } : undefined}
      >
        {shown.map((c) => (
          <Tile key={c.id} item={c} />
        ))}
        {adding ? <NewTile /> : null}
      </div>
    </section>
  );
}
