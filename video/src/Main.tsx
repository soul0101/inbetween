import React from "react";
import { AbsoluteFill, Sequence } from "remotion";
import { C } from "./theme";
import { f, PARTS, PartId } from "./timing";
import { Part1Pain } from "./parts/Part1Pain";
import { Part2Nexus, Part2Product } from "./parts/Part2Nexus";
import { Part2Build } from "./parts/Part2Build";
import { Part3Walkthrough } from "./parts/Part3Walkthrough";
import { Part4Feature } from "./parts/Part4Feature";
import { Grain } from "./components/Grain";
import { Subtitles } from "./components/Subtitles";
import { ContentFrame, PresenterLayer, useLayout } from "./components/Presenter";

/** Captions live outside the content card so the presenter layout can place them (frame is part-relative). */
const PlacedSubtitles: React.FC<{ part: PartId }> = ({ part }) => {
  const L = useLayout(f(PARTS[part].start));
  return <Subtitles part={part} place={L.sub} />;
};

const PART_VIEWS: [PartId, string, React.FC<{ subtitles?: boolean }>][] = [
  ["pain", "01 Pain", Part1Pain],
  ["product", "02a Product", Part2Product],
  ["build", "02b Build with Nexus", Part2Build],
  ["nexus", "02c Jobs into Nexus", Part2Nexus],
  ["walkthrough", "03 Walkthrough", Part3Walkthrough],
  ["feature", "04 Feature", Part4Feature],
];

/**
 * The film: the parts play inside the CONTENT layer (scaled into a card by the presenter layout), the presenter's
 * takes play above it, then the captions, then the grain. `standIn` forces the grey stand-in even where a take exists.
 */
export const Main: React.FC<{ subtitles: boolean; standIn?: boolean; show?: boolean }> = ({ subtitles, standIn = false, show = false }) => (
  <AbsoluteFill style={{ background: C.bg }}>
    <ContentFrame show={show}>
      {PART_VIEWS.map(([id, name, Part]) => (
        <Sequence key={id} from={f(PARTS[id].start)} durationInFrames={f(PARTS[id].dur)} name={name}>
          <Part subtitles={false} />
        </Sequence>
      ))}
    </ContentFrame>
    {show ? null : <PresenterLayer standIn={standIn} />}
    {subtitles && !show
      ? PART_VIEWS.map(([id]) => (
          <Sequence key={`s-${id}`} from={f(PARTS[id].start)} durationInFrames={f(PARTS[id].dur)} name={`Captions ${id}`} layout="none">
            <PlacedSubtitles part={id} />
          </Sequence>
        ))
      : null}
    <Grain />
  </AbsoluteFill>
);

/**
 * "Show" cut, for the live presentation: the presenter speaks live over these silent files, so there is no presenter
 * layer, no voice, no captions, and the content is always full frame. One composition per file (src/Root.tsx):
 * intro = pain..nexus, walkthrough (the fallback for the live app run), outro = feature + end card.
 */
export const SHOW_FILES = {
  intro: { from: PARTS.pain.start, to: PARTS.walkthrough.start, parts: ["pain", "product", "build", "nexus"] as PartId[] },
  walkthrough: { from: PARTS.walkthrough.start, to: PARTS.feature.start, parts: ["walkthrough"] as PartId[] },
  outro: { from: PARTS.feature.start, to: PARTS.feature.start + PARTS.feature.dur, parts: ["feature"] as PartId[] },
};
export type ShowFile = keyof typeof SHOW_FILES;
export const Show: React.FC<{ file: ShowFile }> = ({ file }) => (
  <Sequence from={-f(SHOW_FILES[file].from)} layout="none">
    <Main subtitles={false} show />
  </Sequence>
);
