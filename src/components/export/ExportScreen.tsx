"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Panel, Segmented, ui } from "@/components/ui";
import { IconBigPlay } from "@/components/ui/icons";
import { ScenePicture } from "@/components/scenes/SceneArt";
import { useStudioKeys } from "@/components/useStudioKeys";
import CreditsTable, { Savings } from "@/components/credits/CreditsTable";
import { useStudio } from "@/studio/store";
import { locate } from "@/studio/export/schedule";
import { canEncodeVideoHere, useExport } from "@/studio/export/state";
import { stillTime } from "@/studio/url";
import s from "./export.module.css";

/** The whole film, scene after scene, with the credits from measured receipts. */
export default function ExportScreen() {
  const hydrated = useStudio((x) => x.hydrated);
  const project = useStudio((x) => x.project);
  const film = useMemo(() => project.scenes.filter((x) => x.status === "ready"), [project.scenes]);
  const total = film.reduce((a, x) => a + x.duration, 0);
  const [t, setT] = useState(() => stillTime() ?? 0);
  const [playing, setPlaying] = useState(false);
  const format = useExport((x) => x.format);
  const setFormat = useExport((x) => x.setFormat);
  const busy = useExport((x) => x.job.status === "running");
  const video = canEncodeVideoHere();

  // A render in progress belongs to this screen: leaving it stops the render.
  useEffect(() => () => useExport.getState().cancel(), []);

  useEffect(() => {
    if (!playing || total <= 0) return;
    const origin = performance.now();
    const start = t >= total - 0.02 ? 0 : t;
    let raf = 0;
    const tick = () => {
      const next = start + (performance.now() - origin) / 1000;
      if (next >= total) {
        setT(total);
        setPlaying(false);
        return;
      }
      setT(next);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restart only on play/pause
  }, [playing, total]);

  useStudioKeys({ onSpace: () => setPlaying((p) => !p) });

  if (!hydrated) return null;
  if (!film.length) {
    return (
      <div className={s.empty}>
        No animated scenes yet
        <Link href="/scenes" className={ui.ghost}>
          Go to Scenes
        </Link>
      </div>
    );
  }

  // At rest before the start or after the end, show a poster rather than a bare set.
  const atEnd = !playing && t >= total - 1e-3;
  const atStart = !playing && t === 0;
  const { scene: doc, t: at } = atEnd ? { scene: film[film.length - 1], t: 0 } : locate(film, t);

  return (
    <section className={s.screen}>
      <div className={s.left}>
        <button
          type="button"
          className={s.frame}
          aria-label={playing ? "Pause the film" : "Play the film"}
          onClick={() => setPlaying((p) => !p)}
        >
          <ScenePicture doc={doc} cast={project.cast} t={atStart || atEnd ? "poster" : at} live />
          {!playing ? (
            <span className={s.bigplay} aria-hidden="true">
              <IconBigPlay />
            </span>
          ) : null}
          <span className={s.progress} style={{ width: `${(t / Math.max(total, 0.001)) * 100}%` }} aria-hidden="true" />
        </button>
        <Segmented
          label="Format"
          value={!video && format === "video" ? "characters" : format}
          onChange={setFormat}
          options={[
            { value: "video", label: "Video", disabled: busy || !video, title: video ? undefined : "Not available in this browser" },
            { value: "characters", label: "Characters", disabled: busy },
          ]}
        />
      </div>
      <Panel className={s.credits}>
        <h2>Credits</h2>
        {project.receipts.length ? (
          <>
            <CreditsTable receipts={project.receipts} />
            <Savings receipts={project.receipts} />
          </>
        ) : (
          <p className={s.none}>No work recorded</p>
        )}
      </Panel>
    </section>
  );
}
