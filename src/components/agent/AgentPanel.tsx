"use client";

import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { GhostButton, IconButton, Segmented, cx, Dot } from "@/components/ui";
import { IconPanel, IconSend, IconX, Ring } from "@/components/ui/icons";
import { castIdOf, stepOf } from "@/components/shell/Shell";
import { Thumb } from "@/components/shell/Thumb";
import { useShell, type PageScope } from "@/components/shell/uiStore";
import type { Change, Note, Project, Scope } from "@/studio/contract";
import { formatCost, formatMs } from "@/studio/format";
import { ModelName } from "@/components/credits/Model";
import { clipLabel } from "@/studio/timeline";
import { isLocalNote, sameThread, useStudio } from "@/studio/store";
import s from "./agent.module.css";

/** The conversation the open screen is about: the project, one cast item, or one scene (from the screen). */
function useScope(): PageScope | null {
  const path = usePathname();
  const page = useShell((x) => x.page);
  const project = useStudio((x) => x.project);
  const step = stepOf(path);
  const castId = castIdOf(path);
  if (step === "scenes") return page?.scope.kind === "scene" ? page : null;
  if (castId) {
    if (page?.scope.kind === "character" && page.scope.castId === castId) return page;
    const item = project.cast.find((c) => c.id === castId);
    if (!item) return null;
    return { scope: { kind: "character", castId }, title: item.name, chip: item.name };
  }
  const lines = project.scenes.length || project.script.split("\n").filter((l) => l.trim()).length;
  return { scope: { kind: "project" }, title: "Script", sub: lines ? `${lines} ${lines === 1 ? "line" : "lines"}` : undefined, chip: "Script" };
}

/** What a turn was narrowed to, as the person saw it: "Wall · Window", "The Master · writes". */
function narrowLabel(scope: Scope, project: Project): string | undefined {
  if (scope.kind === "project") return undefined;
  if (scope.focus) return scope.focus.label;
  if (scope.kind !== "scene" || !scope.castId) return undefined;
  const parts = [project.cast.find((c) => c.id === scope.castId)?.name ?? scope.castId];
  const clip = scope.clipId ? project.scenes.find((x) => x.id === scope.sceneId)?.clips.find((c) => c.id === scope.clipId) : undefined;
  const label = clip ? clipLabel(clip) : null;
  if (label) parts.push(label);
  return parts.join(" · ");
}

/** A colour the change sets, shown as a swatch. */
function swatchOf(c: Change): string | undefined {
  for (const o of c.ops) if (typeof o.value === "string" && /^#[0-9a-f]{3,8}$/i.test(o.value)) return o.value;
  return undefined;
}

export default function AgentPanel() {
  const here = useScope();
  const project = useStudio((x) => x.project);
  const toggleAgent = useShell((x) => x.toggleAgent);
  const item = here?.scope.kind === "character" ? project.cast.find((c) => c.id === (here.scope as { castId: string }).castId) : undefined;
  const notes = here ? project.notes.filter((n) => sameThread(n.scope, here.scope)) : [];
  // What just changed: the latest turn that changed something.
  const latest = [...project.notes].reverse().find((n) => n.status !== "sending" && n.changes.length);
  const end = useRef<HTMLDivElement>(null);
  const last = notes.at(-1);
  const lastKey = last ? `${last.id}:${last.status}:${last.changes.length}:${last.undone.length}` : "";
  useLayoutEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [lastKey, here?.title]);

  return (
    <>
      <div className={s.ah}>
        {item ? <Thumb item={item} className={s.ahThumb} /> : null}
        <b>{here?.title ?? ""}</b>
        {here?.sub ? <span>{here.sub}</span> : null}
        <IconButton label="Hide the agent (⌘J)" className={s.hide} onClick={toggleAgent}>
          <IconPanel />
        </IconButton>
      </div>
      <div className={s.thread} aria-live="polite">
        <div className={s.turns}>
          {notes.map((n) => (
            <Turn key={n.id} note={n} project={project} fresh={latest?.id === n.id} />
          ))}
          <div ref={end} />
        </div>
      </div>
      {here ? <Composer here={here} empty={notes.length === 0} /> : null}
    </>
  );
}

function Turn({ note, project, fresh }: { note: Note; project: Project; fresh: boolean }) {
  const toggle = useStudio((x) => x.toggleChange);
  const retry = useStudio((x) => x.retryNote);
  const compare = useStudio((x) => x.compare);
  const setCompare = useStudio((x) => x.setCompare);
  const undoError = useStudio((x) => x.undoError);
  const local = isLocalNote(note);
  const label = narrowLabel(note.scope, project);
  const live = note.changes.filter((c) => !note.undone.includes(c.id)).length;
  const why = note.status === "refused" || note.status === "failed" || (note.status === "applied" && note.message) ? note.message : undefined;
  return (
    <div className={s.turn}>
      {!local ? (
        <div className={s.me}>
          {label ? <span className={s.on}>{label}</span> : null}
          {note.text}
        </div>
      ) : null}
      <div className={s.ag}>
        {note.status === "sending" ? (
          <span className={s.working} role="status" aria-label="Working">
            <Ring size={14} />
          </span>
        ) : (
          <>
            {note.reply ? <p>{note.reply}</p> : null}
            {why && (note.status === "failed" || !note.reply) ? (
              <p className={cx(s.why, note.status === "failed" && s.bad)}>
                {why}
                {note.status === "failed" ? (
                  <GhostButton className={s.retry} onClick={() => retry(note.id)}>
                    Retry
                  </GhostButton>
                ) : null}
              </p>
            ) : null}
            {note.changes.length ? (
              <ul className={s.chg}>
                {note.changes.map((c) => {
                  const undone = note.undone.includes(c.id);
                  const sw = swatchOf(c);
                  return (
                    <li key={c.id} className={cx(fresh && !undone && compare === "after" && s.new, undone && s.undone)}>
                      {sw ? <span className={s.sw} style={{ background: sw }} aria-hidden="true" /> : null}
                      <span className={s.sum}>{c.summary}</span>
                      <button type="button" className={s.u} aria-label={`${undone ? "Redo" : "Undo"}: ${c.summary}`} onClick={() => toggle(note.id, c.id)}>
                        {undone ? "Redo" : "Undo"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {fresh && note.changes.length && note.scope.kind === "scene" ? (
              <Segmented
                className={s.compare}
                label="Compare"
                value={compare}
                onChange={setCompare}
                options={[
                  { value: "before", label: "Before", disabled: live === 0 },
                  { value: "after", label: "After" },
                ]}
              />
            ) : null}
            {fresh && undoError ? <p className={cx(s.why, s.bad)}>{undoError}</p> : null}
            {note.served ? (
              <div className={s.rc}>
                <ModelName model={note.served.model} provider={note.served.provider} className={s.m} />
                <span className={s.r}>
                  {formatMs(note.served.ms)}
                  {note.served.cost ? ` · ${formatCost(note.served.cost)}` : ""}
                </span>
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

/** Things worth asking first, for what is open. Picking one fills the composer; nothing is sent until the person sends it. */
function starters(scope: Scope, project: Project, narrowed: boolean): string[] {
  if (scope.kind === "project") {
    if (!project.script.trim()) return ["Write a five-line script about a product launch", "Write a five-line script about a team fixing a bug overnight"];
    if (!project.cast.length) return ["Tighten this to five short lines", "Give it a stronger ending"];
    return ["What is missing from this story?", "Add a character", "Give it a stronger ending"];
  }
  if (scope.kind === "character") {
    const item = project.cast.find((c) => c.id === scope.castId);
    if (item?.kind === "place") return narrowed ? ["Make it bigger", "Move it to the left", "Remove it"] : ["Add a plant by the window", "Make the walls warmer", "What can I change here?"];
    if (item?.kind === "character") return ["Make them older", "Change the jacket to yellow", "What can I change here?"];
    return ["Make it red", "Draw it simpler", "What can I change here?"];
  }
  if (narrowed) return ["Make it bigger", "Move it to the left", "Remove it"];
  return ["Bring them closer together", "Make the ending happier", "Why are they standing there?"];
}

function Composer({ here, empty }: { here: PageScope; empty: boolean }) {
  const project = useStudio((x) => x.project);
  const sendNote = useStudio((x) => x.sendNote);
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  const scope = here.scope;
  const sending = project.notes.some((n) => n.status === "sending" && sameThread(n.scope, scope));
  const item = scope.kind === "character" ? project.cast.find((c) => c.id === scope.castId) : undefined;
  const scene = scope.kind === "scene" ? project.scenes.find((x) => x.id === scope.sceneId) : undefined;
  // A drawing or a staged scene is what the agent changes; before that it can only talk.
  const ready = scope.kind === "project" || (scope.kind === "character" ? item?.status === "ready" : scene?.status === "ready");
  const can = !!text.trim() && !sending && ready;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  const send = () => {
    if (!can) return;
    void sendNote(scope, text);
    setText("");
  };
  return (
    <>
    {empty && ready && !text ? (
      <div className={s.starts}>
        {starters(scope, project, !!here.narrow).map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => {
              setText(q);
              ref.current?.focus();
            }}
          >
            {q}
          </button>
        ))}
      </div>
    ) : null}
    <form
      className={s.comp}
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
      onClick={(e) => e.target === e.currentTarget && ref.current?.focus()}
    >
      <textarea
        ref={ref}
        rows={2}
        aria-label={`Ask about ${here.narrow ?? here.chip}, or say what to change`}
        placeholder="Ask, or say what to change"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
          if (e.key === "Escape") e.currentTarget.blur();
        }}
      />
      <div className={s.ft}>
        <span className={s.chip}>
          {item ? <Dot color={item.color} className={s.chipDot} /> : null}
          {here.chip}
        </span>
        {here.narrow ? (
          <span className={cx(s.chip, s.hot)}>
            {here.narrow}
            {here.clear ? (
              <button type="button" className={s.clear} aria-label={`Widen to ${here.chip}`} onClick={here.clear}>
                <IconX size={9} />
              </button>
            ) : null}
          </span>
        ) : null}
        <button type="submit" className={s.send} aria-label="Send" disabled={!can}>
          <IconSend />
        </button>
      </div>
    </form>
    </>
  );
}
