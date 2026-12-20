"use client";

import Link from "next/link";
import { Fragment, useRef, useState } from "react";
import type { ReactNode } from "react";
import { GhostButton, cx, ui } from "@/components/ui";
import { Status, Thumb, castState } from "@/components/shell/Thumb";
import { scriptOf } from "@/server/project";
import { replaySample } from "@/studio/backend";
import { useStudioLive } from "@/studio/live";
import type { CastItem, PatchOp, SceneDoc, TimeOfDay } from "@/studio/contract";
import { drawingStarted, useStudio } from "@/studio/store";
import s from "./script.module.css";

const PROJECT = { kind: "project" as const, id: "project" };
const TIME_WORDS: Record<TimeOfDay, string> = { morning: "morning", day: "day", golden: "golden hour", dusk: "dusk", night: "night" };
const kindClass = (c: CastItem | undefined) => (!c ? undefined : c.kind === "character" ? s.kc : c.kind === "place" ? s.kp : s.ko);

/** Before a breakdown the script alone; after it, the lines as scenes beside what was found in them. */
export default function ScriptScreen() {
  const hydrated = useStudio((x) => x.hydrated);
  const scenes = useStudio((x) => x.project.scenes);
  const busy = useStudio((x) => !!x.running.breakdown);
  if (!hydrated) return null;
  if (!scenes.length && !busy) return <Editor />;
  return <Broken />;
}

function Editor() {
  const script = useStudio((x) => x.project.script);
  const setScript = useStudio((x) => x.setScript);
  const breakdown = useStudio((x) => x.breakdown);
  const error = useStudio((x) => x.breakdownError);
  const live = useStudioLive();
  const closed = live === false && !replaySample();
  return (
    <section className={s.solo}>
      <div className={s.page}>
        <textarea
          className={s.text}
          aria-label="Script"
          placeholder="Paste a script"
          value={script}
          spellCheck
          autoFocus={!script}
          onChange={(e) => setScript(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && script.trim() && !closed) {
              e.preventDefault();
              void breakdown();
            }
          }}
        />
      </div>
      {error ? (
        <p className={error.samples ? s.note : s.err} role="alert">
          {error.message}
          {error.samples ? (
            <>
              {" "}
              <Link href="/" className={s.toSamples}>
                See the samples
              </Link>
            </>
          ) : null}
        </p>
      ) : closed ? (
        <p className={s.note}>
          The live studio is closed. The sample films still play.{" "}
          <Link href="/" className={s.toSamples}>
            See the samples
          </Link>
        </p>
      ) : !script.trim() ? (
        <p className={s.note}>
          <Link href="/" className={s.toSamples}>
            Try a sample
          </Link>
        </p>
      ) : null}
    </section>
  );
}

function Broken() {
  const project = useStudio((x) => x.project);
  const busy = useStudio((x) => !!x.running.breakdown);
  const error = useStudio((x) => x.breakdownError);
  const breakdown = useStudio((x) => x.breakdown);
  const [hot, setHot] = useState<string | null>(null);
  const waiting = project.script.split("\n").filter((l) => l.trim()).slice(project.scenes.length);
  return (
    <section className={s.screen}>
      <div className={cx(s.card, s.lines)}>
        {project.scenes.map((sc, i) => (
          <Line key={sc.id} scene={sc} n={i + 1} cast={project.cast} hot={hot} onHot={setHot} />
        ))}
        {busy
          ? waiting.map((l, i) => (
              <div key={i} className={cx(s.ln, s.pending)}>
                <span className={s.no}>{project.scenes.length + i + 1}</span>
                <p>{l}</p>
              </div>
            ))
          : null}
        {!busy ? <NextLine /> : null}
      </div>
      <div className={cx(s.card, s.found)}>
        {error && !busy ? (
          <div className={s.center} role="alert">
            {error.message}
            {error.samples ? (
              <Link href="/" className={ui.ghost}>
                See the samples
              </Link>
            ) : error.retryable ? (
              <GhostButton onClick={() => void breakdown()}>Retry</GhostButton>
            ) : null}
          </div>
        ) : (
          <Found cast={project.cast} hot={hot} onHot={setHot} busy={busy} />
        )}
      </div>
    </section>
  );
}

/* ------------------------------ Lines ------------------------------ */

function Marked({ scene, cast, hot, onHot }: { scene: SceneDoc; cast: CastItem[]; hot: string | null; onHot: (id: string | null) => void }) {
  const ms = [...scene.mentions].filter((m) => m.start >= 0 && m.end <= scene.line.length && m.end > m.start).sort((a, b) => a.start - b.start);
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of ms) {
    if (m.start < at) continue;
    const item = cast.find((c) => c.id === m.castId);
    if (!item) continue;
    out.push(<Fragment key={`t${at}`}>{scene.line.slice(at, m.start)}</Fragment>);
    out.push(
      <mark key={`m${m.start}`} className={cx(kindClass(item), hot === item.id && s.hot)} onMouseEnter={() => onHot(item.id)} onMouseLeave={() => onHot(null)}>
        {scene.line.slice(m.start, m.end)}
      </mark>,
    );
    at = m.end;
  }
  out.push(<Fragment key="end">{scene.line.slice(at)}</Fragment>);
  return <>{out}</>;
}

/** Who and what is in a scene: its actors once staged, else what its line names. */
function inScene(scene: SceneDoc, cast: CastItem[]): CastItem[] {
  const ids = scene.actors.length ? scene.actors.flatMap((a) => [a.rig, a.prop].filter(Boolean) as string[]) : scene.mentions.map((m) => m.castId);
  return [...new Set(ids)].map((id) => cast.find((c) => c.id === id)).filter((c): c is CastItem => !!c && c.kind !== "place");
}

function Line({ scene, n, cast, hot, onHot }: { scene: SceneDoc; n: number; cast: CastItem[]; hot: string | null; onHot: (id: string | null) => void }) {
  const editProject = useStudio((x) => x.editProject);
  const [editing, setEditing] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const place = scene.place ? cast.find((c) => c.id === scene.place) : undefined;
  const who = inScene(scene, cast);
  const commit = (v: string) => {
    setEditing(false);
    const line = v.trim();
    if (!line || line === scene.line) return;
    const { project } = useStudio.getState();
    const lines = project.scenes.map((x) => ({ line: x.id === scene.id ? line : x.line }));
    const ops: PatchOp[] = [
      { target: PROJECT, op: "replace", path: `/scenes/${scene.id}/line`, value: line },
      { target: PROJECT, op: "replace", path: "/script", value: scriptOf(lines, project.script) },
    ];
    setErr(editProject(ops));
  };
  return (
    <div className={s.ln}>
      <span className={s.no}>{n}</span>
      <div className={s.body}>
        {editing ? (
          <LineInput initial={scene.line} label={`Line ${n}`} onCommit={commit} onCancel={() => setEditing(false)} />
        ) : (
          <p className={s.say} role="button" tabIndex={0} aria-label={`Edit line ${n}: ${scene.line}`} onClick={() => setEditing(true)} onKeyDown={(e) => e.key === "Enter" && setEditing(true)}>
            <Marked scene={scene} cast={cast} hot={hot} onHot={onHot} />
          </p>
        )}
        {place || who.length ? (
          <div className={s.meta}>
            {place ? (
              <span className={s.pl}>
                {place.name}
                {scene.time ? `, ${TIME_WORDS[scene.time]}` : ""}
              </span>
            ) : null}
            {place && who.length ? <span aria-hidden="true">·</span> : null}
            <span className={s.av}>
              {who.map((c) => (
                <span key={c.id} title={c.name} onMouseEnter={() => onHot(c.id)} onMouseLeave={() => onHot(null)}>
                  <Thumb item={c} className={s.head} />
                </span>
              ))}
            </span>
          </div>
        ) : null}
        {err ? (
          <p className={s.err} role="alert">
            {err}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function LineInput({ initial, label, onCommit, onCancel, placeholder }: { initial: string; label: string; onCommit: (v: string) => void; onCancel: () => void; placeholder?: string }) {
  const [v, setV] = useState(initial);
  const done = useRef(false);
  return (
    <textarea
      className={s.edit}
      aria-label={label}
      placeholder={placeholder}
      autoFocus
      rows={1}
      value={v}
      onChange={(e) => setV(e.target.value.replace(/\n/g, " "))}
      onBlur={() => {
        if (done.current) return;
        done.current = true;
        onCommit(v);
      }}
      onFocus={(e) => e.currentTarget.setSelectionRange(v.length, v.length)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          e.preventDefault();
          if (done.current) return;
          done.current = true;
          onCommit(v);
        }
        if (e.key === "Escape") {
          e.preventDefault();
          done.current = true;
          onCancel();
        }
      }}
    />
  );
}

function NextLine() {
  const editProject = useStudio((x) => x.editProject);
  const [writing, setWriting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const commit = (v: string) => {
    setWriting(false);
    const line = v.trim();
    if (!line) return;
    const { project } = useStudio.getState();
    const last = project.scenes.at(-1);
    const id = `scene-${Date.now().toString(36)}`;
    const ops: PatchOp[] = [
      { target: PROJECT, op: "add", path: "/scenes/-", value: { id, line, set: last?.set, ...(last?.place ? { place: last.place } : {}) } },
      // Replacing the line derives what it names.
      { target: PROJECT, op: "replace", path: `/scenes/${id}/line`, value: line },
      { target: PROJECT, op: "replace", path: "/script", value: scriptOf([...project.scenes, { line }], project.script) },
    ];
    setErr(editProject(ops));
  };
  return writing ? (
    <div className={s.ln}>
      <span className={s.no}>{useStudio.getState().project.scenes.length + 1}</span>
      <div className={s.body}>
        <LineInput initial="" label="Next line" placeholder="Write the next line" onCommit={commit} onCancel={() => setWriting(false)} />
      </div>
    </div>
  ) : (
    <>
      <button type="button" className={s.add} onClick={() => setWriting(true)}>
        Write the next line
      </button>
      {err ? (
        <p className={cx(s.err, s.addErr)} role="alert">
          {err}
        </p>
      ) : null}
    </>
  );
}

/* ------------------------------ Found ------------------------------ */

const GROUPS: { label: string; has: (c: CastItem) => boolean }[] = [
  { label: "Characters", has: (c) => c.kind === "character" },
  { label: "Objects", has: (c) => c.kind === "prop" || c.kind === "import" },
  { label: "Places", has: (c) => c.kind === "place" },
];

function Found({ cast, hot, onHot, busy }: { cast: CastItem[]; hot: string | null; onHot: (id: string | null) => void; busy: boolean }) {
  const started = drawingStarted(cast);
  if (!cast.length && busy) {
    return (
      <div aria-busy="true" aria-label="Breaking down">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={s.it}>
            <span className={s.ghostTh} />
            <span className={s.ghostLines}>
              <i style={{ width: 90 }} />
              <i style={{ width: 160 + ((i * 37) % 80) }} />
            </span>
          </div>
        ))}
      </div>
    );
  }
  const groups = GROUPS.map((g) => ({ ...g, items: cast.filter(g.has) })).filter((g) => g.items.length);
  return (
    <div onMouseLeave={() => onHot(null)}>
      {groups.map((g, gi) => (
        <section key={g.label} aria-label={g.label}>
          {gi ? <div className={s.sep} /> : null}
          <div className={s.hd}>
            <h2>{g.label}</h2>
            <span>{g.items.length}</span>
          </div>
          {g.items.map((c) => (
            <Item key={c.id} item={c} on={hot === c.id} onHot={onHot} started={started} />
          ))}
        </section>
      ))}
    </div>
  );
}

function Item({ item, on, onHot, started }: { item: CastItem; on: boolean; onHot: (id: string | null) => void; started: boolean }) {
  const updateCast = useStudio((x) => x.updateCast);
  const [editing, setEditing] = useState(false);
  const href = `/cast/${encodeURIComponent(item.id)}`;
  return (
    <div className={cx(s.it, on && s.on)} onMouseEnter={() => onHot(item.id)} onFocus={() => onHot(item.id)}>
      <Link href={href} tabIndex={-1} aria-hidden="true" className={s.thLink}>
        <Thumb item={item} className={s.th} />
      </Link>
      <div className={s.itBody}>
        <div className={s.itHead}>
          <Link href={href} className={s.nm}>
            {item.name}
          </Link>
          {item.kind === "character" && (item.count ?? 1) > 1 ? <small>×{item.count}</small> : null}
          <Status kind={castState(item, started)} title={item.status === "failed" ? item.error : undefined} />
        </div>
        {editing ? (
          <DescInput
            initial={item.description ?? ""}
            label={`Describe ${item.name}`}
            onCommit={(v) => {
              setEditing(false);
              if (v !== (item.description ?? "")) updateCast(item.id, { description: v || undefined });
            }}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <p className={cx(s.desc, !item.description && s.descEmpty)} role="button" tabIndex={0} aria-label={`Edit the description of ${item.name}`} onClick={() => setEditing(true)} onKeyDown={(e) => e.key === "Enter" && setEditing(true)}>
            {item.description || (item.kind === "import" ? item.fileName : item.features.join(", ")) || "Describe"}
          </p>
        )}
      </div>
    </div>
  );
}

export function DescInput({ initial, label, onCommit, onCancel, className }: { initial: string; label: string; onCommit: (v: string) => void; onCancel: () => void; className?: string }) {
  const [v, setV] = useState(initial);
  const done = useRef(false);
  return (
    <textarea
      className={cx(s.descEdit, className)}
      aria-label={label}
      autoFocus
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => {
        if (done.current) return;
        done.current = true;
        onCommit(v.trim());
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          if (done.current) return;
          done.current = true;
          onCommit(v.trim());
        }
        if (e.key === "Escape") {
          e.preventDefault();
          done.current = true;
          onCancel();
        }
      }}
    />
  );
}
