"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, GhostButton, cx, ui } from "@/components/ui";
import { IconArrow } from "@/components/ui/icons";
import { ScenePicture } from "@/components/scenes/SceneArt";
import { posterOf, reducedMotion } from "@/components/scenes/player";
import { DEMO_SCRIPT } from "@/studio/contract";
import type { DemoStage } from "@/studio/fixtures";
import { useStudioLive } from "@/studio/live";
import { SAMPLES, sampleProject, type Sample, type SampleId } from "@/studio/samples";
import { useStudio } from "@/studio/store";
import s from "./landing.module.css";

/** The finished film each sample opens as (`loadDemo` stage). */
const STAGE: Record<SampleId, DemoStage> = { oven: "oven", borrow: "borrow", ship: "ship", demo: "noted" };

/** The scene a tile rests on when it does not play: late enough that most of the cast is on stage. */
const STILL = 3;

/** Tile loops play on twos, as cutout animation often does, and at full rate under the pointer or focus. */
const FPS = 12;
const HOT_FPS = 24;

const SOURCE = "https://github.com/soul0101/inbetween";

/** The first page: write a script, or open one of the recorded films. */
export default function Landing() {
  return (
    <div className={s.page}>
      <header className={s.top}>
        <Link href="/" className={s.brand}>
          Inbetween
        </Link>
        <Resume />
      </header>
      <main className={s.main}>
        <section className={s.lead} aria-labelledby="landing-title">
          <h1 id="landing-title" className={s.h1}>
            Paste a script.
            <br />
            Get an animated film.
          </h1>
          <p className={s.how}>
            Fireworks Nexus gives each studio department the model it needs. Code rigs the cast and animates every scene. You direct with written notes, then export an MP4.
          </p>
          <ScriptBox />
          <p className={s.proof}>
            A recent live run made a five-scene film in 13 model calls for $0.14. The same tokens on Claude Opus 5.5 cost $0.70.
          </p>
        </section>
        <section className={s.films} aria-labelledby="films-title">
          <div className={s.filmsHead}>
            <h2 id="films-title">Or open a sample film</h2>
            <p>Recorded from real Nexus runs. No key needed.</p>
          </div>
          <ul className={s.grid}>
            {SAMPLES.map((x, i) => (
              <Tile key={x.id} sample={x} index={i} />
            ))}
          </ul>
        </section>
      </main>
      <footer className={s.foot}>
        Built for the Fireworks Ultra-fast Buildathon
        <span aria-hidden="true">·</span>
        <a href={SOURCE} target="_blank" rel="noreferrer">
          Source
        </a>
      </footer>
    </div>
  );
}

/* ------------------------------ Resume ------------------------------ */

/** A way back into the film the person was making, when there is one. */
function Resume() {
  const hydrated = useStudio((x) => x.hydrated);
  const title = useStudio((x) => x.project.title);
  const scenes = useStudio((x) => x.project.scenes.length);
  const script = useStudio((x) => x.project.script.trim().length > 0);
  if (!hydrated || (!scenes && !script)) return null;
  return (
    <Link href={scenes ? "/scenes" : "/script"} className={s.resume}>
      Back to {title || "your film"}
      <IconArrow />
    </Link>
  );
}

/* ------------------------------ Script ------------------------------ */

function ScriptBox() {
  const router = useRouter();
  const hydrated = useStudio((x) => x.hydrated);
  const live = useStudioLive();
  const [text, setText] = useState("");
  const [nudge, setNudge] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const closed = live === false;

  useEffect(() => {
    router.prefetch("/script");
  }, [router]);

  const make = () => {
    if (!hydrated || closed) return;
    if (!text.trim()) {
      setNudge(true);
      area.current?.focus();
      return;
    }
    const st = useStudio.getState();
    st.setScript(text.trim());
    void st.breakdown();
    router.push("/script");
  };

  return (
    <form
      className={cx(s.box, closed && s.boxClosed)}
      onSubmit={(e) => {
        e.preventDefault();
        make();
      }}
    >
      <label htmlFor="landing-script" className="sr-only">
        Your script
      </label>
      <textarea
        id="landing-script"
        ref={area}
        className={s.text}
        placeholder="Write or paste a short script, one sentence per scene."
        value={text}
        maxLength={4000}
        spellCheck
        aria-describedby="landing-script-state"
        onChange={(e) => {
          setText(e.target.value);
          setNudge(false);
        }}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault();
            make();
          }
        }}
      />
      <div className={s.boxFoot}>
        <p id="landing-script-state" className={s.state} aria-live="polite">
          {closed ? (
            "The live studio is closed right now. The sample films still open and replay."
          ) : text.trim() ? (
            <>
              <kbd>⌘</kbd>
              <kbd>↵</kbd>
            </>
          ) : (
            <>
              {nudge ? "Write a line or two first, or " : null}
              <button type="button" className={s.example} onClick={() => setText(DEMO_SCRIPT)}>
                {nudge ? "use the example" : "Use the example"}
              </button>
            </>
          )}
        </p>
        <Button type="submit" disabled={closed} className={s.make}>
          Make the film
          <IconArrow />
        </Button>
      </div>
    </form>
  );
}

/* ------------------------------ Films ------------------------------ */

function Tile({ sample, index }: { sample: Sample; index: number }) {
  const router = useRouter();
  const hydrated = useStudio((x) => x.hydrated);
  const [leaving, setLeaving] = useState(false);
  const [hot, setHot] = useState(false);
  // The store restores the saved project once per page load; acting before that would be overwritten.
  const open = () => {
    if (!hydrated) return;
    setLeaving(true);
    useStudio.getState().loadDemo(STAGE[sample.id]);
    router.push("/scenes");
  };
  const replay = () => {
    if (!hydrated) return;
    setLeaving(true);
    const st = useStudio.getState();
    st.loadReplay(sample.id);
    void st.breakdown();
    router.push("/script");
  };
  const titleId = `film-${sample.id}`;
  return (
    <li className={cx(s.tile, leaving && s.leaving)} style={{ animationDelay: `${index * 60}ms` }}>
      <div className={s.frame} onPointerEnter={() => setHot(true)} onPointerLeave={() => setHot(false)} onFocus={() => setHot(true)} onBlur={() => setHot(false)}>
        <button type="button" className={s.open} onClick={open} onMouseEnter={() => router.prefetch("/scenes")} onFocus={() => router.prefetch("/scenes")} aria-labelledby={titleId} aria-describedby={`${titleId}-line`}>
          <FilmLoop id={sample.id} hot={hot} />
        </button>
        <div className={s.acts}>
          <span className={cx(ui.btn, s.actOpen)} aria-hidden="true">
            Open
          </span>
          <GhostButton onClick={replay} disabled={!hydrated} className={s.actReplay}>
            Replay the run
          </GhostButton>
        </div>
      </div>
      <div className={s.cap}>
        <h3 id={titleId}>
          <span className="sr-only">Open </span>
          {sample.title}
        </h3>
        <span className={s.meta}>
          {sample.calls} calls · ${sample.cost.toFixed(2)}
        </span>
        <p id={`${titleId}-line`} className={s.line}>
          {sample.firstLine}
        </p>
      </div>
    </li>
  );
}

/**
 * The sample's finished film, muted and looping through its scenes. Plays only while on screen and the
 * tab is visible; rests on one still when the person prefers reduced motion.
 */
function FilmLoop({ id, hot }: { id: SampleId; hot: boolean }) {
  const project = sampleProject(id);
  const scenes = useMemo(() => project.scenes.filter((x) => x.status === "ready"), [project]);
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ i: number; t: number } | null>(null);
  const rate = useRef(FPS);
  useEffect(() => {
    rate.current = hot ? HOT_FPS : FPS;
  }, [hot]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !scenes.length || reducedMotion()) return;
    let raf = 0;
    let visible = false;
    let last = 0;
    // Start where the still rests, so the first frame continues the picture instead of cutting.
    let i = Math.min(STILL, scenes.length - 1);
    let t = posterOf(scenes[i], project.cast);
    const step = (now: number) => {
      raf = requestAnimationFrame(step);
      if (!last) last = now;
      const dt = now - last;
      if (dt < 1000 / rate.current - 1) return;
      last = now;
      t += Math.min(dt, 100) / 1000;
      const dur = scenes[i].duration;
      if (t >= dur) {
        t = 0;
        i = (i + 1) % scenes.length;
      }
      setAt({ i, t });
    };
    const run = () => {
      cancelAnimationFrame(raf);
      last = 0;
      if (visible && !document.hidden) raf = requestAnimationFrame(step);
    };
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      run();
    });
    io.observe(el);
    document.addEventListener("visibilitychange", run);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      document.removeEventListener("visibilitychange", run);
    };
  }, [scenes, project.cast]);

  const still = scenes[Math.min(STILL, scenes.length - 1)];
  const doc = at ? scenes[at.i] : still;
  return (
    <div ref={ref} className={s.film} role="img" aria-label={`${project.title}, a scene from the film`}>
      {doc ? <ScenePicture doc={doc} cast={project.cast} t={at ? at.t : "poster"} noCaption noGrain /> : null}
    </div>
  );
}
