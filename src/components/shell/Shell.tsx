"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import { Button, GhostButton, IconButton, cx, ui } from "@/components/ui";
import { IconCast, IconExport, IconNext, IconPanel, IconPlus, IconScenes, IconScript, IconUpload } from "@/components/ui/icons";
import ExportAction from "@/components/export/ExportAction";
import { DescribeInput, useAddCast } from "@/components/cast/AddCast";
import { DEMO_SCRIPT, type CastItem, type Receipt } from "@/studio/contract";
import { replaySample } from "@/studio/backend";
import { formatCost } from "@/studio/format";
import { useStudioLive } from "@/studio/live";
import { familyOf, receiptCost } from "@/studio/prices";
import { animateProgress, drawProgress, drawingStarted, useStudio } from "@/studio/store";
import CallSheet from "./CallSheet";
import LiveLedger from "./LiveLedger";
import { Status, Thumb, castState } from "./Thumb";
import { useShell } from "./uiStore";
import s from "./shell.module.css";

type Step = "script" | "cast" | "scenes" | "export";

export function stepOf(path: string): Step {
  if (path.startsWith("/cast")) return "cast";
  if (path.startsWith("/scenes")) return "scenes";
  if (path.startsWith("/export")) return "export";
  return "script";
}

/** The cast id in /cast/<id>, if any. */
export const castIdOf = (path: string) => {
  const m = /^\/cast\/([^/]+)/.exec(path);
  return m ? decodeURIComponent(m[1]) : undefined;
};

/* ------------------------------------------------------------------ */

/** Three columns: sidebar, workspace (header and screen), agent. Cmd/Ctrl+J shows or hides the agent. */
export function ShellGrid({ side, head, agent, children }: { side: ReactNode; head: ReactNode; agent: ReactNode; children: ReactNode }) {
  const open = useShell((x) => x.agentOpen);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "j") {
        e.preventDefault();
        useShell.getState().toggleAgent();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return (
    <div className={cx(s.frame, !open && s.closed)}>
      <aside className={s.side}>{side}</aside>
      <div className={s.work}>
        <header className={s.top}>{head}</header>
        <main className={s.screen}>
          {children}
          <LiveLedger />
        </main>
      </div>
      <aside className={s.agent} aria-label="Agent" hidden={!open}>
        {agent}
      </aside>
    </div>
  );
}

/* ------------------------------ Sidebar ------------------------------ */

export function SideFrame() {
  return (
    <Link className={s.brand} href="/">
      Inbetween
    </Link>
  );
}

function useReach() {
  return useStudio(
    useShallow((st) => {
      const p = st.project;
      return {
        hydrated: st.hydrated,
        script: true,
        cast: p.cast.length > 0 || !!st.running.breakdown,
        scenes: p.scenes.length > 0 && p.cast.some((c) => c.status === "ready"),
        export: p.scenes.some((sc) => sc.status === "ready"),
      };
    }),
  );
}

const NAV: { id: Step; label: string; href: string; icon: ReactNode }[] = [
  { id: "script", label: "Script", href: "/script", icon: <IconScript /> },
  { id: "cast", label: "Cast", href: "/cast", icon: <IconCast /> },
  { id: "scenes", label: "Scenes", href: "/scenes", icon: <IconScenes /> },
  { id: "export", label: "Export", href: "/export", icon: <IconExport /> },
];

export function Sidebar() {
  const path = usePathname();
  const step = stepOf(path);
  const reach = useReach();
  const title = useStudio((x) => x.project.title);
  const counts = useStudio(useShallow((x) => ({ cast: x.project.cast.length, scenes: x.project.scenes.length })));
  const setSideSlot = useShell((x) => x.setSideSlot);
  return (
    <>
      <SideFrame />
      <div className={s.proj} title={title}>
        {reach.hydrated ? title || "Untitled" : ""}
      </div>
      <nav className={s.nav} aria-label="Sections">
        {NAV.map((x) => {
          const on = x.id === step;
          const can = reach.hydrated && (reach[x.id] || on);
          const n = x.id === "cast" ? counts.cast : x.id === "scenes" ? counts.scenes : 0;
          const inner = (
            <>
              {x.icon}
              {x.label}
              {n && reach.hydrated ? <span className={s.n}>{n}</span> : null}
            </>
          );
          return can ? (
            <Link key={x.id} href={x.href} className={cx(on && s.on)} aria-current={on ? "page" : undefined}>
              {inner}
            </Link>
          ) : (
            <span key={x.id} aria-disabled="true">
              {inner}
            </span>
          );
        })}
      </nav>
      <div className={s.tree}>
        {step === "cast" && reach.hydrated ? <CastTree current={castIdOf(path)} /> : null}
        {step === "scenes" ? <div ref={setSideSlot} className={s.slot} /> : null}
      </div>
      <Link className={s.samples} href="/">
        Samples
      </Link>
      <Calls />
    </>
  );
}

const GROUPS: { label: string; has: (c: CastItem) => boolean }[] = [
  { label: "Characters", has: (c) => c.kind === "character" },
  { label: "Places", has: (c) => c.kind === "place" },
  { label: "Objects", has: (c) => c.kind === "prop" || c.kind === "import" },
];

function CastTree({ current }: { current?: string }) {
  const cast = useStudio((x) => x.project.cast);
  const busy = useStudio((x) => !!x.running.breakdown);
  const started = drawingStarted(cast);
  return (
    <div className={s.list}>
      {GROUPS.map((g) => {
        const items = cast.filter(g.has);
        if (!items.length) return null;
        return (
          <div key={g.label} role="group" aria-label={g.label}>
            <div className={s.grp}>{g.label}</div>
            {items.map((c) => (
              <Link key={c.id} href={`/cast/${encodeURIComponent(c.id)}`} className={cx(s.row, c.id === current && s.on)} aria-current={c.id === current ? "page" : undefined}>
                <Thumb item={c} />
                <span className={s.t}>{c.name}</span>
                {c.kind === "character" && (c.count ?? 1) > 1 ? <span className={s.x}>×{c.count}</span> : null}
                <Status kind={castState(c, started)} title={c.status === "failed" ? c.error : undefined} />
              </Link>
            ))}
          </div>
        );
      })}
      {!busy ? <AddItem /> : null}
    </div>
  );
}

/** Describe a new item, or drop (or pick) an SVG or Lottie file. */
function AddItem() {
  const add = useAddCast();
  const router = useRouter();
  const importFile = useStudio((x) => x.importFile);
  const [describing, setDescribing] = useState(false);
  const [over, setOver] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    add.setError(null);
    try {
      const id = await importFile(f);
      router.push(`/cast/${encodeURIComponent(id)}`);
    } catch (e) {
      add.setError(e instanceof Error ? e.message : "This file could not be read");
    }
  };
  return (
    <div
      className={cx(s.addRow, over && s.over)}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void onFile(e.dataTransfer.files?.[0]);
      }}
    >
      <input
        ref={pick}
        type="file"
        accept=".svg,image/svg+xml,.json,application/json"
        hidden
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {describing ? (
        <DescribeInput
          onDone={() => setDescribing(false)}
          onSubmit={(v) => {
            const id = add.describe(v);
            router.push(`/cast/${encodeURIComponent(id)}`);
          }}
        />
      ) : (
        <>
          <button type="button" className={s.row} onClick={() => setDescribing(true)}>
            <span className={cx(s.thumb, s.plus)} aria-hidden="true">
              <IconPlus size={11} />
            </span>
            <span className={s.t}>Add, or drop an SVG or Lottie file</span>
          </button>
          <IconButton label="Choose an SVG or Lottie file" className={s.pickFile} onClick={() => pick.current?.click()}>
            <IconUpload />
          </IconButton>
        </>
      )}
      {add.error ? (
        <span className={s.addErr} role="alert">
          {add.error}
        </span>
      ) : null}
    </div>
  );
}

/** Calls, spend, and a bar split by serving model; opens the call sheet. */
function Calls() {
  const receipts = useStudio((x) => x.project.receipts);
  const hydrated = useStudio((x) => x.hydrated);
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const calls = receipts.filter((r) => r.provider !== "code");
  const cost = calls.reduce((a, r) => a + (receiptCost(r) ?? 0), 0);
  const split = bySplit(calls);
  if (!hydrated) return <div className={s.callsSpace} />;
  return (
    <div className={s.callsWrap}>
      <button ref={btn} type="button" className={s.calls} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <b>
          {calls.length} {calls.length === 1 ? "call" : "calls"}
        </b>
        {cost ? <span>{formatCost(cost)}</span> : null}
        {split.length ? (
          <span className={s.bar} aria-hidden="true">
            {split.map((m) => (
              <i key={m.model} style={{ width: `${m.share * 100}%`, background: `var(--f-${familyOf(m.model)})`, opacity: 0.75 }} title={m.model} />
            ))}
          </span>
        ) : null}
      </button>
      {open ? (
        <CallSheet
          anchor={btn}
          onClose={(refocus) => {
            setOpen(false);
            if (refocus) btn.current?.focus();
          }}
        />
      ) : null}
    </div>
  );
}

function bySplit(rs: Receipt[]) {
  const byCost = rs.some((r) => (r.cost ?? 0) > 0);
  const m = new Map<string, number>();
  for (const r of rs) m.set(r.model, (m.get(r.model) ?? 0) + (byCost ? (r.cost ?? 0) : 1));
  const total = [...m.values()].reduce((a, b) => a + b, 0) || 1;
  return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([model, v]) => ({ model, share: v / total }));
}

/* ------------------------------ Header ------------------------------ */

function Wait({ children }: { children: ReactNode }) {
  return (
    <span className={ui.wait} role="status" aria-live="polite">
      {children}
    </span>
  );
}

function Go({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <Button onClick={onClick} disabled={disabled}>
      {label}
      <IconNext />
    </Button>
  );
}

export function Header() {
  const path = usePathname();
  const step = stepOf(path);
  const castId = castIdOf(path);
  const hydrated = useStudio((x) => x.hydrated);
  const item = useStudio((x) => (castId ? x.project.cast.find((c) => c.id === castId) : undefined));
  const sceneNo = useStudio((x) => {
    const i = x.project.scenes.findIndex((sc) => sc.id === x.selection.sceneId);
    return i >= 0 ? i + 1 : x.project.scenes.length ? 1 : 0;
  });
  const agentOpen = useShell((x) => x.agentOpen);
  const toggleAgent = useShell((x) => x.toggleAgent);

  let crumb: ReactNode = null;
  let title: ReactNode = { script: "Script", cast: "Cast", scenes: "Scenes", export: "Export" }[step];
  if (step === "cast" && castId) {
    crumb = <Link href="/cast">Cast /</Link>;
    title = item?.name ?? "";
  } else if (step === "scenes" && sceneNo) {
    crumb = <Link href="/scenes">Scenes /</Link>;
    title = sceneNo;
  }
  return (
    <>
      {crumb ? <span className={s.crumb}>{crumb}</span> : null}
      <h1 className={s.h1}>{hydrated ? title : null}</h1>
      <span className={s.sp} />
      {hydrated ? (
        <>
          <Secondary path={path} />
          <Primary path={path} />
        </>
      ) : null}
      {!agentOpen ? (
        <IconButton label="Show the agent (⌘J)" variant="square" onClick={toggleAgent}>
          <IconPanel />
        </IconButton>
      ) : null}
    </>
  );
}

function Secondary({ path }: { path: string }) {
  const step = stepOf(path);
  const castId = castIdOf(path);
  const st = useStudio(
    useShallow((x) => ({
      script: x.project.script,
      scenes: x.project.scenes,
      cast: x.project.cast,
      selected: x.selection.sceneId,
      running: x.running,
    })),
  );
  const setScript = useStudio((x) => x.setScript);
  const breakdown = useStudio((x) => x.breakdown);
  const retryDraw = useStudio((x) => x.retryDraw);
  const retryAnimate = useStudio((x) => x.retryAnimate);
  if (st.running.breakdown) return null;
  if (step === "script") {
    if (!st.script.trim()) return <GhostButton onClick={() => setScript(DEMO_SCRIPT)}>Use the example</GhostButton>;
    if (st.scenes.length) return <GhostButton onClick={() => void breakdown()}>Break down again</GhostButton>;
    return null;
  }
  if (step === "cast" && castId) {
    const item = st.cast.find((c) => c.id === castId);
    if (!item || item.kind === "import" || item.status === "drawing" || item.status === "proposed") return null;
    return <GhostButton onClick={() => retryDraw(item.id)}>Draw again</GhostButton>;
  }
  if (step === "scenes") {
    const sc = st.scenes.find((x) => x.id === st.selected) ?? st.scenes[0];
    if (!sc || (sc.status !== "ready" && sc.status !== "failed") || st.running[`animate:${sc.id}`]) return null;
    return <GhostButton onClick={() => retryAnimate(sc.id)}>Animate again</GhostButton>;
  }
  return null;
}

/** The next step for the whole film, wherever you are: Break down, Draw cast, Animate, Export; a quiet count while work runs. */
function Primary({ path }: { path: string }) {
  const router = useRouter();
  const st = useStudio(
    useShallow((x) => ({
      script: x.project.script,
      cast: x.project.cast,
      scenes: x.project.scenes,
      running: x.running,
    })),
  );
  const breakdown = useStudio((x) => x.breakdown);
  const drawAll = useStudio((x) => x.drawAll);
  const animateAll = useStudio((x) => x.animateAll);
  const live = useStudioLive();
  const step = stepOf(path);
  const keys = Object.keys(st.running);
  const lines = st.script.split("\n").filter((l) => l.trim()).length;

  if (st.running.breakdown) {
    return (
      <Wait>
        {Math.min(st.scenes.length, lines)} of {lines} lines
      </Wait>
    );
  }
  if (!st.scenes.length) {
    return <Go label="Break down" disabled={!st.script.trim() || (live === false && !replaySample())} onClick={() => void breakdown()} />;
  }
  const drawable = st.cast.filter((c) => c.kind !== "import");
  if (keys.some((k) => k.startsWith("draw:"))) {
    const p = drawProgress(drawable);
    return (
      <Wait>
        {p.done} of {p.total} drawn
      </Wait>
    );
  }
  if (drawable.some((c) => c.status === "proposed" || c.status === "failed")) {
    return (
      <Go
        label="Draw cast"
        onClick={() => {
          drawAll();
          if (step === "script") router.push("/cast");
        }}
      />
    );
  }
  if (keys.some((k) => k.startsWith("animate:"))) {
    const p = animateProgress(st.scenes);
    return (
      <Wait>
        {p.done} of {p.total} animated
      </Wait>
    );
  }
  if (st.scenes.some((x) => x.status === "empty" || x.status === "failed")) {
    return (
      <Go
        label="Animate"
        disabled={!st.cast.some((c) => c.kind === "character" && c.status === "ready")}
        onClick={() => {
          animateAll();
          if (step !== "scenes") router.push("/scenes");
        }}
      />
    );
  }
  if (step === "export") return <ExportAction />;
  return <Go label="Export" onClick={() => router.push("/export")} />;
}
